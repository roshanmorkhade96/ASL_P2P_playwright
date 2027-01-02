// Brings a requirement's lifecycle up to date with what really happened: the agent runs the event hook recorded for
// its REQ-ID, the plan file, and the case files that name it. Every distinct plan or case content is kept as a version.
// Stages move only by these rules; nothing is estimated or invented:
//   planning          running while a /plan-requirement <REQ-ID> run is running; completed when a plan file exists
//                     that nobody has decided on yet and no run is still going; failed when the last run failed
//   plan_approval     waiting for the Test Lead once planning completed
//   case_generation   running while a /write-cases <REQ-ID> run is running; completed when cases name the
//                     requirement and no run is still going; blocked while the approved plan differs from the file
//                     after an approved change to the plan (cases_stale_since), it also needs a /write-cases run
//                     started after that change, or case versions first seen after it
//   case_approval     waiting until every case is approved (unchanged since) or rejected, with at least one approved
//   automation        running while an /automate-requirement <REQ-ID> run is running; completed when tests name
//                     approved cases and either such a run finished or every approved case already has a test;
//                     waiting for approval while a dashboard run's automation plan or proposals wait for a person
//                     (or the approved plan waits for its build step)
//   code_review       waiting until every code file of the requirement that differs from HEAD is approved (its
//                     current content) and staged; completed at once when they are all committed
//   quality           completed when a passing quality run checked exactly the reviewed content
//   manual_validation completed when every case of the open manual sample has a result (or none was required)
//   reconciliation    completed when no manual failure or mismatch is left without an authorized exception
//   release           waiting for approval once reconciled; completed / failed by a Test Lead's recorded decision
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- plain JS module from the framework, typed by its JSDoc only
import { loadCatalog } from '../../../scripts/case-catalog.mjs';
import type { Db } from '../db/index.ts';
import {
  caseContent,
  caseField,
  caseHash,
  findCaseBlock,
  parsePlan,
  planContent,
  planRel,
  readIfExists,
  repoFile,
} from './files.ts';
import { requirementChangeSet, specCaseIds, toReview } from '../automation/changeset.ts';
import { headOf, isAncestor, workingHash } from '../repo/git-index.ts';
import { requirementManualState } from '../manual/manual.ts';
import { proposalSummary } from '../agent-runs/proposal-state.ts';
import {
  advanceStage,
  canMove,
  noteStage,
  reworkFrom,
  stagesOf,
  type StageKey,
  type StageRow,
  type StageStatus,
} from './stages.ts';

interface CatalogEntry {
  id: string;
  title: string;
  status: string | null;
  requirement: string | null;
  file: string;
}

export interface CaseOfRequirement {
  id: string;
  title: string;
  status: string | null;
  priority: string | null;
  criticality: string | null;
  automatedIn: string | null;
  file: string;
  version: number;
  hash: string;
  /** Hash approved by the last "approve" decision, if any. */
  approvedHash: string | null;
  changedAfterApproval: boolean;
  lastDecision: { decision: string; at: string; by: string; comment: string | null } | null;
}

export interface LinkedRun {
  workflowId: string;
  command: string;
  status: string;
  statusReason: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export const commandFor: Partial<Record<StageKey, string>> = {
  planning: '/plan-requirement',
  case_generation: '/write-cases',
  automation: '/automate-requirement',
};

/**
 * The agent runs recorded for a requirement. A workflow comes from the event hook; when the dashboard started it
 * (agent_run, linked by session), the run's observed process outcome decides how it ended, because a stopped or
 * crashed process sends no end event. A dashboard run whose events have not arrived yet is listed as running.
 */
export function linkedRuns(db: Db, reqId: string, command?: string): (LinkedRun & { agentRunId: string | null })[] {
  const rows = db
    .prepare(
      `SELECT w.workflow_id, w.command, w.status, w.status_reason, w.started_at, w.ended_at,
         ar.agent_run_id, ar.status AS ar_status, ar.error AS ar_error, ar.ended_at AS ar_ended, ar.phase AS ar_phase
       FROM workflow w LEFT JOIN agent_run ar ON ar.session_id = w.session_id AND ar.req_id = w.req_id
       WHERE w.req_id = ? ${command ? 'AND w.command = ?' : ''}
       UNION ALL
       SELECT 'agent-run:' || ar.agent_run_id, ar.command, 'running', NULL, ar.started_at, NULL,
         ar.agent_run_id, ar.status, ar.error, ar.ended_at, ar.phase
       FROM agent_run ar
       WHERE ar.req_id = ? ${command ? 'AND ar.command = ?' : ''}
         AND NOT EXISTS (SELECT 1 FROM workflow w WHERE w.session_id = ar.session_id AND w.req_id = ar.req_id)
       ORDER BY 5 DESC`,
    )
    .all(...(command ? [reqId, command, reqId, command] : [reqId, reqId])) as {
    workflow_id: string;
    command: string;
    status: string;
    status_reason: string | null;
    started_at: string | null;
    ended_at: string | null;
    agent_run_id: string | null;
    ar_status: string | null;
    ar_error: string | null;
    ar_ended: string | null;
    ar_phase: string | null;
  }[];
  return rows.map((r) => {
    let status = r.status;
    let reason = r.status_reason;
    let endedAt = r.ended_at;
    if (r.ar_status === 'running') status = 'running';
    else if (r.ar_status === 'completed' && r.ar_phase === 'plan') {
      // Step 1 of a dashboard /automate-requirement: it wrote an automation plan, no code. Not a finished automation.
      status = 'planned';
      reason = 'Wrote an automation plan for review';
      endedAt ??= r.ar_ended;
    } else if (r.ar_status === 'completed') {
      if (RUNNING.has(status) || status === 'waiting_user') status = 'ended';
      endedAt ??= r.ar_ended;
    } else if (r.ar_status === 'interrupted') {
      // The process outcome is unknown; trust the session's own end event if it came, otherwise it failed.
      if (status !== 'ended') {
        status = 'failed';
        reason = r.ar_error;
        endedAt ??= r.ar_ended;
      }
    } else if (r.ar_status) {
      // needs_human, failed or cancelled: the stage did not get what it needed from this run.
      status = 'failed';
      reason =
        r.ar_status === 'needs_human'
          ? 'The run stopped where it needs a person (see Agent runs)'
          : r.ar_status === 'cancelled'
            ? 'Stopped from the dashboard'
            : (r.ar_error ?? 'The run failed');
      endedAt ??= r.ar_ended;
    }
    return {
      workflowId: r.workflow_id,
      command: r.command,
      status,
      statusReason: reason,
      startedAt: r.started_at,
      endedAt,
      agentRunId: r.agent_run_id,
    };
  });
}

const RUNNING = new Set(['running', 'waiting_approval']);

/**
 * True when `run` started before the current version of `artifact` was first recorded, so it cannot be the reason
 * the stage is still waiting: it is the run that produced that artifact. These agent runs end `needs_human` when
 * they stop at their gate for a person, which linkedRuns() reports as "failed" — so without this check a change
 * request that sends a stage back to pending is immediately re-failed by the very run whose output is under review.
 * A missing start time counts as preceding: never fail a stage on a run we cannot place in time.
 */
function runPrecedesArtifact(firstSeenAt: string | null, run: { startedAt: string | null } | undefined): boolean {
  if (!run) return false;
  if (!firstSeenAt) return false; // nothing written yet: the failure is real
  return !run.startedAt || run.startedAt < firstSeenAt;
}

/** When the given plan version was first recorded, or null. */
function planFirstSeen(db: Db, reqId: string, version: number | undefined): string | null {
  if (version === undefined) return null;
  const row = db
    .prepare('SELECT first_seen_at FROM plan_version WHERE req_id = ? AND version = ?')
    .get(reqId, version) as { first_seen_at: string } | undefined;
  return row?.first_seen_at ?? null;
}

function catalogFor(root: string, reqId: string): CatalogEntry[] {
  if (!fs.existsSync(path.join(root, 'test-cases'))) return [];
  const { byId } = (loadCatalog as (r: string) => { byId: Map<string, CatalogEntry> })(root);
  return [...byId.values()].filter((c) => c.requirement?.trim() === reqId);
}

const toRel = (root: string, file: string) =>
  (path.isAbsolute(file) ? path.relative(root, file) : file).replace(/\\/g, '/');

/** Record the plan file's content as a version if it is new; returns the current version (or null: no file). */
export function ingestPlan(db: Db, root: string, reqId: string, at: string) {
  const rel = planRel(reqId);
  const text = readIfExists(repoFile(root, rel));
  if (text === null) return null;
  const parsed = parsePlan(text);
  let row = db
    .prepare('SELECT version FROM plan_version WHERE req_id = ? AND content_hash = ?')
    .get(reqId, parsed.hash) as { version: number } | undefined;
  if (!row) {
    const v =
      ((db.prepare('SELECT MAX(version) AS v FROM plan_version WHERE req_id = ?').get(reqId) as { v: number | null })
        .v ?? 0) + 1;
    db.prepare(
      'INSERT INTO plan_version (req_id, version, content_hash, content, file_path, first_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(reqId, v, parsed.hash, planContent(text), rel, at);
    row = { version: v };
  }
  return { version: row.version, hash: parsed.hash, parsed, text, rel };
}

/** Record each case's content as a version if it is new; returns the requirement's cases with their review state. */
export function ingestCases(db: Db, root: string, reqId: string, at: string): CaseOfRequirement[] {
  const out: CaseOfRequirement[] = [];
  for (const c of catalogFor(root, reqId)) {
    const rel = toRel(root, c.file);
    let text: string | null;
    try {
      text = readIfExists(repoFile(root, rel));
    } catch {
      continue;
    }
    const block = text === null ? null : findCaseBlock(text, c.id);
    if (!block) continue;
    const hash = caseHash(block.lines);
    let row = db.prepare('SELECT version FROM case_version WHERE case_id = ? AND content_hash = ?').get(c.id, hash) as
      { version: number } | undefined;
    if (!row) {
      const v =
        ((db.prepare('SELECT MAX(version) AS v FROM case_version WHERE case_id = ?').get(c.id) as { v: number | null })
          .v ?? 0) + 1;
      db.prepare(
        'INSERT INTO case_version (case_id, version, req_id, content_hash, content, file_path, first_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(c.id, v, reqId, hash, caseContent(block.lines), rel, at);
      row = { version: v };
    }
    const last = db
      .prepare(
        `SELECT d.decision, d.decided_at, d.comment, u.display_name FROM review_decision d JOIN app_user u ON u.user_id = d.user_id
         WHERE d.artifact_kind = 'case' AND d.artifact_id = ? AND d.decision != 'comment' ORDER BY d.decision_id DESC LIMIT 1`,
      )
      .get(c.id) as { decision: string; decided_at: string; comment: string | null; display_name: string } | undefined;
    const approved = db
      .prepare(
        `SELECT content_hash FROM review_decision WHERE artifact_kind = 'case' AND artifact_id = ? AND decision = 'approve'
         ORDER BY decision_id DESC LIMIT 1`,
      )
      .get(c.id) as { content_hash: string } | undefined;
    const status = caseField(block.lines, 'Status');
    const approvedNow = status === 'Approved' || status === 'Automated';
    out.push({
      id: c.id,
      title: c.title,
      status,
      priority: caseField(block.lines, 'Priority'),
      criticality: caseField(block.lines, 'Criticality'),
      automatedIn: caseField(block.lines, 'Automated in'),
      file: rel,
      version: row.version,
      hash,
      approvedHash: approved?.content_hash ?? null,
      changedAfterApproval: approvedNow && !!approved && approved.content_hash !== hash,
      lastDecision: last
        ? { decision: last.decision, at: last.decided_at, by: last.display_name, comment: last.comment }
        : null,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

/** The hash the Test Lead approved for the plan, if any. */
export function approvedPlanHash(db: Db, reqId: string): string | null {
  const r = db
    .prepare(
      `SELECT content_hash FROM review_decision WHERE artifact_kind = 'plan' AND artifact_id = ? AND decision = 'approve'
       ORDER BY decision_id DESC LIMIT 1`,
    )
    .get(reqId) as { content_hash: string } | undefined;
  return r?.content_hash ?? null;
}

/** A case counts as settled when it is rejected (Deprecated) or approved with its approved content unchanged. */
export const caseSettled = (c: CaseOfRequirement) =>
  c.status === 'Deprecated' ||
  ((c.status === 'Approved' || c.status === 'Automated') && !c.changedAfterApproval && !!c.approvedHash);

/** True when a Test Lead has locked the scope for this requirement (ok to proceed with partial approval). */
export function scopeLocked(db: Db, reqId: string): boolean {
  const r = db.prepare('SELECT scope_locked_at FROM requirement WHERE req_id = ?').get(reqId) as
    { scope_locked_at: string | null } | undefined;
  return !!r?.scope_locked_at;
}

/**
 * Approved cases whose latest approve decision is newer than the latest plan approval, filtered to cases
 * that are still Approved (not yet Automated). The plan is "stale for the new cases" in this situation:
 * even if the plan file mentions those scenario IDs, the planner's commitment to automate was made before
 * those cases existed as approved. The generator will refuse to write specs that weren't in the plan at the
 * time of plan approval (Gate 2), so Start on /automate-requirement is blocked and the user is sent to
 * replan. Cases already marked `Automated` are excluded — they went through the pipeline successfully.
 */
export function casesApprovedAfterPlan(db: Db, root: string, reqId: string): string[] {
  const planApproval = db
    .prepare(
      `SELECT decided_at FROM review_decision
       WHERE req_id = ? AND artifact_kind = 'plan' AND decision = 'approve'
       ORDER BY decision_id DESC LIMIT 1`,
    )
    .get(reqId) as { decided_at: string } | undefined;
  if (!planApproval) return [];
  const rows = db
    .prepare(
      `SELECT d.artifact_id FROM review_decision d
       WHERE d.req_id = ? AND d.artifact_kind = 'case' AND d.decision = 'approve'
         AND d.decided_at > ?
         AND d.decision_id = (
           SELECT MAX(x.decision_id) FROM review_decision x
           WHERE x.req_id = d.req_id AND x.artifact_kind = 'case'
             AND x.artifact_id = d.artifact_id AND x.decision <> 'comment'
         )
       ORDER BY d.artifact_id`,
    )
    .all(reqId, planApproval.decided_at) as { artifact_id: string }[];
  const candidates = new Set(rows.map((r) => r.artifact_id));
  if (!candidates.size) return [];
  // Keep only cases whose on-disk status is Approved (not Automated / Deprecated / Draft).
  const cases = ingestCases(db, root, reqId, new Date().toISOString());
  return cases
    .filter((c) => candidates.has(c.id) && c.status === 'Approved')
    .map((c) => c.id)
    .sort();
}

/** Scope lock details (when and by whom), or null. */
export function scopeLockInfo(db: Db, reqId: string): { lockedAt: string; lockedBy: string | null } | null {
  const r = db
    .prepare(
      `SELECT r.scope_locked_at, u.display_name FROM requirement r
       LEFT JOIN app_user u ON u.user_id = r.scope_locked_by WHERE r.req_id = ?`,
    )
    .get(reqId) as { scope_locked_at: string | null; display_name: string | null } | undefined;
  return r?.scope_locked_at ? { lockedAt: r.scope_locked_at, lockedBy: r.display_name } : null;
}

/**
 * Apply the rules above. Returns true when anything changed (so the caller can push a live update).
 * Stage moves are skipped (not forced) when the requirement is paused or cancelled.
 */
export function syncRequirement(db: Db, root: string, reqId: string, now = new Date()): boolean {
  const at = now.toISOString();
  const before = JSON.stringify(stagesOf(db, reqId).map((s) => [s.stage_key, s.status, s.note]));
  const versionsBefore = countVersions(db, reqId);
  const req = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(reqId) as { state: string } | undefined;
  if (!req) return false;

  db.exec('BEGIN IMMEDIATE');
  try {
    const plan = ingestPlan(db, root, reqId, at);
    const cases = ingestCases(db, root, reqId, at);
    if (req.state === 'active') applyRules(db, root, reqId, plan, cases, at);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const after = JSON.stringify(stagesOf(db, reqId).map((s) => [s.stage_key, s.status, s.note]));
  return before !== after || versionsBefore !== countVersions(db, reqId);
}

const countVersions = (db: Db, reqId: string) =>
  (
    db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM plan_version WHERE req_id = ?) + (SELECT COUNT(*) FROM case_version WHERE req_id = ?) AS n',
      )
      .get(reqId, reqId) as { n: number }
  ).n;

function applyRules(
  db: Db,
  root: string,
  reqId: string,
  plan: ReturnType<typeof ingestPlan>,
  cases: CaseOfRequirement[],
  at: string,
) {
  const stage = (key: StageKey): StageRow => stagesOf(db, reqId).find((s) => s.stage_key === key)!;
  const move = (key: StageKey, to: StageStatus, note?: string) => {
    if (stage(key).status === to) {
      if (note !== undefined && stage(key).note !== note) noteStage(db, reqId, key, note, at);
      return;
    }
    // A failed or blocked stage that is now done passes through running, as it really did.
    const from = stage(key).status;
    if (!canMove(from, to) && canMove(from, 'running') && canMove('running', to))
      advanceStage(db, reqId, key, 'running', { at });
    advanceStage(db, reqId, key, to, { note, at });
  };
  const done = (key: StageKey) => ['completed', 'skipped'].includes(stage(key).status);

  // --- planning ---
  if (done('analysis') && !done('planning')) {
    const runs = linkedRuns(db, reqId, '/plan-requirement');
    const running = runs.some((r) => RUNNING.has(r.status));
    const decidedOnCurrent =
      plan &&
      db
        .prepare(
          `SELECT 1 FROM review_decision WHERE artifact_kind = 'plan' AND artifact_id = ? AND artifact_version = ? AND decision != 'comment'`,
        )
        .get(reqId, plan.version);
    if (plan && !decidedOnCurrent && !running) {
      move('planning', 'completed', `Plan version ${plan.version} written (${plan.rel})`);
      move('plan_approval', 'waiting_approval', `Review plan version ${plan.version}`);
    } else if (running) move('planning', 'running', 'The planner is running');
    else {
      // The last run only says something about this stage if it started after the plan now on disk was written.
      const stale = runPrecedesArtifact(planFirstSeen(db, reqId, plan?.version), runs[0]);
      if (runs[0]?.status === 'failed' && !stale)
        move('planning', 'failed', runs[0].statusReason ?? 'The last /plan-requirement run failed');
      else if (stale && stage('planning').status === 'failed')
        // Sent back by a change request, then failed by the run that wrote the plan under review. Undo that.
        move('planning', 'pending', `Waiting for a new plan version: run /plan-requirement ${reqId} again`);
    }
  }

  // --- the approved plan must stay as approved ---
  if (done('plan_approval') && plan) {
    const approved = approvedPlanHash(db, reqId);
    const cg = stage('case_generation');
    if (approved && plan.hash !== approved && !done('case_generation')) {
      if (cg.status !== 'blocked')
        move(
          'case_generation',
          'blocked',
          'The plan file changed after it was approved: restore it, or send the plan back for review',
        );
    } else if (cg.status === 'blocked' && approved && plan.hash === approved) {
      move('case_generation', 'pending', `Run /write-cases ${reqId} in Claude Code`);
    }
  }

  // --- case generation ---
  if (done('plan_approval') && !done('case_generation') && stage('case_generation').status !== 'blocked') {
    const runs = linkedRuns(db, reqId, '/write-cases');
    const running = runs.some((r) => RUNNING.has(r.status));
    const stale = (
      db.prepare('SELECT cases_stale_since AS s FROM requirement WHERE req_id = ?').get(reqId) as { s: string | null }
    ).s;
    const fresh =
      !stale ||
      runs.some((r) => !RUNNING.has(r.status) && r.status !== 'failed' && (r.startedAt ?? '') > stale) ||
      !!db.prepare('SELECT 1 FROM case_version WHERE req_id = ? AND first_seen_at > ? LIMIT 1').get(reqId, stale);
    if (cases.length && !running && !fresh) {
      noteStage(
        db,
        reqId,
        'case_generation',
        `The plan changed after these cases were written: run /write-cases ${reqId} again`,
        at,
      );
    } else if (cases.length && !running) {
      if (stale) db.prepare('UPDATE requirement SET cases_stale_since = NULL WHERE req_id = ?').run(reqId);
      move('case_generation', 'completed', `${cases.length} case(s) name ${reqId}`);
      move('case_approval', 'waiting_approval', `Review ${cases.length} case(s)`);
    } else if (running) move('case_generation', 'running', 'The case writer is running');
    else if (runs[0]?.status === 'failed')
      move('case_generation', 'failed', runs[0].statusReason ?? 'The last /write-cases run failed');
  }

  // --- an approved case changed afterwards (a direct file edit): say so; a change request reopens the review ---
  if (done('case_approval')) {
    const changed = cases.filter((c) => c.changedAfterApproval).length;
    const note = stage('case_approval').note ?? '';
    const marker = ' — changed after approval: ';
    const base = note.split(marker)[0];
    const want = changed ? `${base}${marker}${changed} case(s); raise a change request` : base;
    if (want !== note) noteStage(db, reqId, 'case_approval', want, at);
  }

  // --- case approval ---
  if (done('case_generation') && !done('case_approval') && cases.length) {
    const settled = cases.filter(caseSettled);
    const approved = settled.filter((c) => c.status !== 'Deprecated');
    const rejected = settled.length - approved.length;
    const deferred = cases.length - settled.length;
    const changed = cases.filter((c) => c.changedAfterApproval).length;
    const locked = scopeLocked(db, reqId);
    if ((settled.length === cases.length || locked) && approved.length > 0) {
      const note = locked
        ? `${approved.length} approved (scope locked)${rejected ? `, ${rejected} rejected` : ''}${deferred ? `, ${deferred} deferred as Draft` : ''}`
        : `${approved.length} approved, ${rejected} rejected`;
      move('case_approval', 'completed', note);
      noteStage(db, reqId, 'automation', `Run /automate-requirement ${reqId} in Claude Code`, at);
    } else {
      move(
        'case_approval',
        'waiting_approval',
        `${deferred} of ${cases.length} case(s) to review${changed ? `; ${changed} changed after approval` : ''}`,
      );
    }
  }

  // --- automation: the generator writes tests for the approved cases ---
  if (done('case_approval') && !done('automation')) {
    const approvedIds = cases.filter((c) => caseSettled(c) && c.status !== 'Deprecated').map((c) => c.id);
    const named = new Set([...specCaseIds(root).values()].flat());
    const covered = approvedIds.filter((id) => named.has(id));
    const runs = linkedRuns(db, reqId, '/automate-requirement');
    const running = runs.some((r) => RUNNING.has(r.status));
    // 'planned': step 1 of a dashboard run wrote an automation plan; it is not a finished automation.
    const finished = runs.some((r) => !RUNNING.has(r.status) && r.status !== 'failed' && r.status !== 'planned');
    // Review notes still open: the file's last decision is reject / request changes, its content is unchanged since,
    // and no generator or healer run finished after the decision.
    const lastFix = [...runs, ...linkedRuns(db, reqId, '/heal-tests')]
      .filter((r) => !RUNNING.has(r.status) && r.status !== 'failed' && r.status !== 'planned' && r.endedAt)
      .reduce((m, r) => (r.endedAt! > m ? r.endedAt! : m), '');
    const openNotes = (
      db
        .prepare(
          `SELECT d.path, d.content_hash, d.decided_at FROM code_review_decision d
           WHERE d.req_id = ? AND d.decision IN ('reject', 'request_changes')
             AND d.review_id = (SELECT MAX(x.review_id) FROM code_review_decision x
                                WHERE x.req_id = d.req_id AND x.path = d.path AND x.decision <> 'comment')`,
        )
        .all(reqId) as { path: string; content_hash: string; decided_at: string }[]
    ).filter((n) => n.decided_at > lastFix && workingHash(root, n.path) === n.content_hash);
    // A case that changed (a new version) after the last generator or healer run: its tests may not match it yet.
    // Only once the generator has run for this requirement; tests written by hand are judged by coverage alone.
    const lastVersion = db.prepare('SELECT MAX(first_seen_at) AS at FROM case_version WHERE case_id = ?');
    const staleCases =
      lastFix && finished
        ? covered.filter((id) => ((lastVersion.get(id) as { at: string | null }).at ?? '') > lastFix)
        : [];
    // Proposals of a dashboard run: the automation plan (Gate 2) and the fixes / case statuses wait for a person.
    const props = proposalSummary(db, reqId);
    const planBy = props.plan?.decidedBy ? ` by ${props.plan.decidedBy}` : '';
    if (running) move('automation', 'running', 'The generator is running');
    else if (props.plan?.status === 'pending')
      move('automation', 'waiting_approval', 'The automation plan waits for review (Automation tab)');
    // A build run that ended as needs_human never marks plan.built, so plan.ready stays true. If every approved case
    // already has a spec and no generator proposals are pending, the build is de-facto done — complete the stage.
    else if (
      props.plan?.ready &&
      approvedIds.length > 0 &&
      covered.length === approvedIds.length &&
      !props.pending.generator
    )
      move('automation', 'completed', `${covered.length} of ${approvedIds.length} approved case(s) have a test`);
    else if (props.plan?.ready)
      move(
        'automation',
        'waiting_approval',
        `Automation plan approved${planBy}: start step 2 (build) on the Automation tab`,
      );
    else if (props.pending.generator)
      move(
        'automation',
        'waiting_approval',
        `${props.pending.generator} proposal(s) from the generator wait for a decision (Automation tab)`,
      );
    else if (
      runs[0]?.status === 'planned' &&
      (props.plan?.status === 'rejected' || props.plan?.status === 'changes_requested')
    )
      move(
        'automation',
        'failed',
        `The automation plan was ${props.plan.status === 'rejected' ? 'rejected' : 'sent back'}${planBy}: start the generator again`,
      );
    else if (staleCases.length)
      noteStage(
        db,
        reqId,
        'automation',
        `${staleCases.join(', ')} changed after the last run: run /automate-requirement ${reqId} to update the tests`,
        at,
      );
    else if (openNotes.length)
      noteStage(
        db,
        reqId,
        'automation',
        `Code review notes on ${openNotes.length} file(s): run /automate-requirement ${reqId} to apply them`,
        at,
      );
    else if (covered.length && (finished || covered.length === approvedIds.length)) {
      move('automation', 'completed', `${covered.length} of ${approvedIds.length} approved case(s) have a test`);
    } else if (runs[0]?.status === 'failed')
      move('automation', 'failed', runs[0].statusReason ?? 'The last /automate-requirement run failed');
    else if (runs.length && !covered.length)
      noteStage(db, reqId, 'automation', `The generator ran, but no test names an approved case of ${reqId} yet`, at);
  }

  // A reviewed file changed again (or was unstaged) before the build started: its review no longer holds.
  if (done('code_review') && stage('build').status === 'pending') {
    const reopened = toReview(requirementChangeSet(db, root, reqId)).filter(
      (f) => f.review !== 'approved' || !f.staged,
    );
    if (reopened.length)
      reworkFrom(
        db,
        reqId,
        'code_review',
        'quality',
        `${reopened.length} file(s) changed after approval: review them again`,
        at,
      );
  }

  // --- code review: every changed code file approved (exact content) and staged ---
  if (done('automation') && !done('code_review')) {
    const files = toReview(requirementChangeSet(db, root, reqId));
    const open = files.filter((f) => f.review !== 'approved' || !f.staged);
    if (!open.length)
      move(
        'code_review',
        'completed',
        files.length
          ? `${files.length} file(s) approved and staged`
          : 'No uncommitted code changes: the files are committed',
      );
    else move('code_review', 'waiting_approval', `${open.length} of ${files.length} file(s) to review`);
  }

  // --- quality: a passing run checked exactly the reviewed content ---
  if (done('code_review') && !done('quality')) {
    const files = toReview(requirementChangeSet(db, root, reqId));
    const unreviewed = files.filter((f) => f.review !== 'approved');
    const since = stage('code_review').completed_at ?? '';
    const runs = files.map((f) => f.qualityRun);
    const anyAfter = db
      .prepare(
        "SELECT run_id FROM quality_run WHERE status = 'passed' AND started_at >= ? ORDER BY run_id DESC LIMIT 1",
      )
      .get(since) as { run_id: number } | undefined;
    if (unreviewed.length)
      noteStage(db, reqId, 'quality', `${unreviewed.length} file(s) changed after review: review them again`, at);
    else if (files.length && runs.every((r) => r !== null))
      move('quality', 'completed', `Quality run #${Math.max(...(runs as number[]))} passed on the reviewed content`);
    else if (!files.length && anyAfter) move('quality', 'completed', `Quality run #${anyAfter.run_id} passed`);
    else noteStage(db, reqId, 'quality', 'Run the quality checks (Code Changes & Review)', at);
  }

  // --- build: the reviewed code is committed (by a person; the dashboard never commits) ---
  if (done('quality') && !done('build')) {
    const open = toReview(requirementChangeSet(db, root, reqId));
    const head = headOf(root);
    if (open.length)
      noteStage(
        db,
        reqId,
        'build',
        `Commit the ${open.length} reviewed file(s) (git commit; the dashboard never commits). The build is the commit that contains them.`,
        at,
      );
    else if (head.sha) {
      db.prepare('UPDATE requirement SET build_commit = ?, build_branch = ? WHERE req_id = ?').run(
        head.sha,
        head.branch,
        reqId,
      );
      move(
        'build',
        'completed',
        `Reviewed code is in commit ${head.sha.slice(0, 7)}${head.branch ? ` on ${head.branch}` : ''}`,
      );
    }
  }

  // --- CI execution: a GitHub Actions run on a build that contains that commit ran the requirement's tests ---
  if (done('build') && !done('ci_execution')) {
    const buildCommit = (
      db.prepare('SELECT build_commit FROM requirement WHERE req_id = ?').get(reqId) as { build_commit: string | null }
    ).build_commit;
    const ids = cases.filter((c) => c.status === 'Automated' || c.status === 'Approved').map((c) => c.id);
    const ancestry = new Map<string, boolean>();
    const ciRuns = buildCommit
      ? (
          db
            .prepare(
              `SELECT r.run_id, r.commit_sha, r.started_at FROM test_run r
               WHERE r.source = 'github-actions' AND r.commit_sha IS NOT NULL ORDER BY r.started_at DESC LIMIT 200`,
            )
            .all() as { run_id: string; commit_sha: string; started_at: string | null }[]
        ).filter((r) => {
          // One git check per distinct commit (many runs share one).
          if (!ancestry.has(r.commit_sha))
            ancestry.set(r.commit_sha, isAncestor(root, buildCommit, r.commit_sha) === true);
          return ancestry.get(r.commit_sha)!;
        })
      : [];
    // The latest CI result per case and browser, on builds containing the commit.
    const latest = new Map<string, string>();
    for (const r of ciRuns)
      for (const t of db
        .prepare(
          `SELECT case_id, project, status FROM test_result WHERE run_id = ? AND case_id IN (${ids.map(() => '?').join(',') || "''"})`,
        )
        .all(r.run_id, ...ids) as { case_id: string; project: string; status: string }[]) {
        const key = `${t.case_id}|${t.project}`;
        if (!latest.has(key)) latest.set(key, t.status);
      }
    const ran = new Set([...latest.keys()].map((k) => k.split('|')[0]));
    const missing = ids.filter((id) => !ran.has(id));
    const failed = [
      ...new Set([...latest].filter(([, s]) => s === 'failed' || s === 'broken').map(([k]) => k.split('|')[0])),
    ];
    if (!ids.length) noteStage(db, reqId, 'ci_execution', 'No approved or automated case to execute', at);
    else if (!ciRuns.length)
      noteStage(
        db,
        reqId,
        'ci_execution',
        `Waiting for a CI run on a build that contains ${buildCommit?.slice(0, 7) ?? 'the build commit'} (import it from Test Execution Center; pull first if the commit is not in this clone)`,
        at,
      );
    else if (missing.length)
      noteStage(
        db,
        reqId,
        'ci_execution',
        `CI has not run ${missing.length} case(s) yet: ${missing.slice(0, 6).join(', ')}`,
        at,
      );
    else if (failed.length)
      move(
        'ci_execution',
        'failed',
        `${failed.length} case(s) failed in CI: ${failed.slice(0, 6).join(', ')}. Run /heal-tests ${reqId}`,
      );
    else
      move('ci_execution', 'completed', `Every case of ${reqId} passed in CI (${ciRuns.length} run(s) on the build)`);
  }

  // --- Manual validation: the sample's checks all have a result (Phase 6) ---
  const manual = done('ci_execution') ? requirementManualState(db, reqId) : null;
  if (done('ci_execution') && !done('manual_validation')) {
    if (!manual)
      noteStage(
        db,
        reqId,
        'manual_validation',
        'CI passed: calculate the manual-validation sample (Manual Validation)',
        at,
      );
    else if (!manual.tasks.length)
      move(
        'manual_validation',
        'completed',
        `No eligible critical-flow case: 0 of ${manual.sample.eligible_count} required (sample ${manual.sample.sample_id})`,
      );
    else {
      const p = manual.progress;
      const waiting = p.open + p.blocked;
      if (!waiting)
        move(
          'manual_validation',
          'completed',
          `${p.selected} manual result(s) recorded (sample ${manual.sample.sample_id})`,
        );
      else if (manual.sample.locked_at)
        move(
          'manual_validation',
          'running',
          `${p.selected - waiting} of ${p.selected} manual result(s)${p.blocked ? `; ${p.blocked} blocked` : ''}${p.overdue ? `; ${p.overdue} overdue` : ''}`,
        );
      else {
        const assigned = manual.tasks.filter((t) => t.assignee).length;
        noteStage(db, reqId, 'manual_validation', `${assigned} of ${p.selected} manual check(s) assigned`, at);
      }
    }
  }

  // --- Reconciliation: manual and automation results agree, or a failure is covered by an authorized exception ---
  if (done('manual_validation') && !done('reconciliation') && manual) {
    const bad = manual.tasks.filter((t) => (t.status === 'failed' || t.status === 'mismatch') && !t.exception);
    const waiting = manual.tasks.filter(
      (t) => ['pending', 'assigned', 'in_progress', 'blocked'].includes(t.status) && !t.exception,
    );
    const excepted = manual.tasks.filter((t) => t.exception).length;
    if (bad.length)
      move(
        'reconciliation',
        'failed',
        bad
          .slice(0, 6)
          .map((t) => `${t.caseId} ${t.status === 'mismatch' ? 'mismatch' : 'failed by hand'}`)
          .join('; '),
      );
    else if (waiting.length)
      noteStage(
        db,
        reqId,
        'reconciliation',
        `Waiting for a retest of ${waiting
          .map((t) => t.caseId)
          .slice(0, 6)
          .join(', ')}`,
        at,
      );
    else
      move(
        'reconciliation',
        'completed',
        `Manual and automation results agree for ${manual.tasks.length} case(s)${excepted ? `; ${excepted} authorized exception(s)` : ''}`,
      );
  } else if (done('manual_validation') && !done('reconciliation') && !manual)
    noteStage(db, reqId, 'reconciliation', 'The manual sample was superseded: calculate a new one', at);

  // --- Final release approval: a recorded decision by a Test Lead (Phase 8); never inferred from results ---
  if (done('reconciliation') && !done('release')) {
    const d = db
      .prepare(
        `SELECT d.decision, d.reason, d.build_ref, u.display_name FROM release_decision d JOIN app_user u ON u.user_id = d.decided_by
         WHERE d.scope_kind = 'requirement' AND d.scope_id = ? ORDER BY d.decision_id DESC LIMIT 1`,
      )
      .get(reqId) as
      { decision: string; reason: string | null; build_ref: string | null; display_name: string } | undefined;
    const on = d?.build_ref ? ` on ${d.build_ref.slice(0, 7)}` : '';
    if (d?.decision === 'approved') move('release', 'completed', `Release approved by ${d.display_name}${on}`);
    else if (d?.decision === 'rejected')
      move('release', 'failed', `Release rejected by ${d.display_name}${on}: ${d.reason ?? ''}`.trim());
    else move('release', 'waiting_approval', 'Ready: waiting for the final release approval (Test Lead)');
  }
}

/** Sync every active requirement; returns the IDs that changed. */
export function syncAll(db: Db, root: string): string[] {
  const ids = (
    db.prepare("SELECT req_id FROM requirement WHERE state != 'cancelled'").all() as { req_id: string }[]
  ).map((r) => r.req_id);
  return ids.filter((id) => {
    try {
      return syncRequirement(db, root, id);
    } catch (err) {
      console.error(`[dashboard] lifecycle sync ${id}: ${(err as Error).message.split('\n')[0]}`);
      return false;
    }
  });
}
