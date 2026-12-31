// People's decisions on a requirement's analysis, test plan and test cases. Each decision:
//   - needs the right role (checked by the route) and the right stage (checked here),
//   - names the version the person looked at (content hash); if the file changed since, it is refused (409),
//   - is stored append-only in review_decision and audit_event, in one transaction with the stage move,
//   - writes only Status / Approved lines and the plan's "## Review history" into the repository files.
// If writing a file fails, the transaction is rolled back and files already written are restored.
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import {
  appendReview,
  approvedField,
  caseField,
  caseHash,
  findCaseBlock,
  planRel,
  readIfExists,
  repoFile,
  setCaseFields,
  setPlanFields,
  snapshotRel,
  snapshotText,
  writeAtomic,
} from './files.ts';
import { advanceStage, noteStage, reworkFrom, stagesOf, type StageKey } from './stages.ts';
import { ingestCases, ingestPlan } from './sync.ts';

export type Decision = 'approve' | 'reject' | 'request_changes' | 'comment';
const DECISIONS: readonly Decision[] = ['approve', 'reject', 'request_changes', 'comment'];
const LABEL: Record<Decision, string> = {
  approve: 'approved',
  reject: 'rejected',
  request_changes: 'requested changes on',
  comment: 'commented on',
};

export function text(v: unknown, what: string, max: number, required: boolean): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (required) throw new HttpError(400, `${what} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new HttpError(400, `${what} must be text`);
  if (v.length > max) throw new HttpError(400, `${what} must be at most ${max} characters`);
  return v.trim();
}

function decisionOf(v: unknown): Decision {
  if (typeof v !== 'string' || !(DECISIONS as readonly string[]).includes(v))
    throw new HttpError(400, `decision must be one of ${DECISIONS.join(', ')}`);
  return v as Decision;
}

export function activeRequirement(db: Db, reqId: string) {
  const r = db.prepare('SELECT * FROM requirement WHERE req_id = ?').get(reqId) as
    | {
        state: string;
        title: string;
        feature: string | null;
        jira_key: string | null;
        app_url: string | null;
        current_version: number;
      }
    | undefined;
  if (!r) throw new HttpError(404, `requirement ${reqId} not found`);
  if (r.state !== 'active') throw new HttpError(409, `${reqId} is ${r.state}`);
  return r;
}

export const stageStatus = (db: Db, reqId: string, key: StageKey) =>
  stagesOf(db, reqId).find((s) => s.stage_key === key)!.status;

export function record(
  db: Db,
  user: SessionUser,
  d: {
    reqId: string;
    kind: 'analysis' | 'plan' | 'case';
    id: string;
    version: number;
    hash: string | null;
    decision: Decision;
    comment: string | null;
    at: string;
    prev?: string | null;
    next?: string | null;
  },
) {
  db.prepare(
    `INSERT INTO review_decision (req_id, artifact_kind, artifact_id, artifact_version, content_hash, decision, comment, user_id, decided_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(d.reqId, d.kind, d.id, d.version, d.hash, d.decision, d.comment, user.userId, d.at);
  db.prepare(
    `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
     VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    d.at,
    `${d.kind}.${d.decision}`,
    user.displayName,
    d.reqId,
    d.id,
    d.prev ?? null,
    d.next ?? null,
    `version ${d.version}${d.hash ? `, sha256 ${d.hash.slice(0, 12)}` : ''}`,
    user.userId,
    d.comment,
  );
}

/** Run DB work and file writes together: files are written after the DB work and restored if anything fails. */
export function commit(db: Db, work: () => { file: string; text: string }[]) {
  const written: { file: string; old: string | null }[] = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const w of work()) {
      written.push({ file: w.file, old: readIfExists(w.file) });
      writeAtomic(w.file, w.text);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    for (const w of written.reverse()) {
      try {
        if (w.old !== null) writeAtomic(w.file, w.old);
      } catch {
        // best effort; the original error is what matters
      }
    }
    throw err;
  }
}

// --- analysis ------------------------------------------------------------------------------------------------------------
/** Approve the analysis: writes requirements/<REQ-ID>.md with the reviewed text and clarifications; planning is next. */
export function approveAnalysis(
  db: Db,
  root: string,
  user: SessionUser,
  reqId: string,
  body: { version?: unknown; clarifications?: unknown },
) {
  const r = activeRequirement(db, reqId);
  const clarifications = text(body.clarifications, 'clarifications', 20_000, false);
  if (body.version !== r.current_version)
    throw new HttpError(
      409,
      `You reviewed version ${String(body.version)}, but the current version is ${r.current_version}. Reload and review it.`,
    );
  const st = stageStatus(db, reqId, 'analysis');
  if (st === 'completed') throw new HttpError(409, 'The analysis is already approved.');
  const v = db
    .prepare('SELECT * FROM requirement_version WHERE req_id = ? AND version = ?')
    .get(reqId, r.current_version) as {
    sha256: string;
    doc_name: string;
    source_kind: string;
    text: string;
  };
  const at = new Date();
  const iso = at.toISOString();
  commit(db, () => {
    record(db, user, {
      reqId,
      kind: 'analysis',
      id: reqId,
      version: r.current_version,
      hash: v.sha256,
      decision: 'approve',
      comment: clarifications,
      at: iso,
      next: snapshotRel(reqId),
    });
    advanceStage(db, reqId, 'analysis', 'completed', {
      owner: user.displayName,
      note: `Version ${r.current_version} approved for planning`,
      at: iso,
    });
    noteStage(db, reqId, 'planning', `Run /plan-requirement ${reqId} in Claude Code`, iso);
    return [
      {
        file: repoFile(root, snapshotRel(reqId)),
        text: snapshotText({
          reqId,
          title: r.title,
          version: r.current_version,
          sha: v.sha256,
          docName: v.doc_name,
          sourceKind: v.source_kind,
          feature: r.feature,
          jiraKey: r.jira_key,
          appUrl: r.app_url,
          approver: user.displayName,
          at,
          text: v.text,
          clarifications,
        }),
      },
    ];
  });
}

// --- plan ----------------------------------------------------------------------------------------------------------------
const PLAN_STATUS: Record<Exclude<Decision, 'comment'>, string> = {
  approve: 'Approved',
  reject: 'Rejected',
  request_changes: 'Changes requested',
};

export function decidePlan(
  db: Db,
  root: string,
  user: SessionUser,
  reqId: string,
  body: { decision?: unknown; comment?: unknown; contentHash?: unknown },
) {
  activeRequirement(db, reqId);
  const decision = decisionOf(body.decision);
  const comment = text(body.comment, 'comment', 4000, decision !== 'approve');
  const at = new Date();
  const iso = at.toISOString();
  const file = repoFile(root, planRel(reqId));
  commit(db, () => {
    const plan = ingestPlan(db, root, reqId, iso);
    if (!plan) throw new HttpError(404, `${planRel(reqId)} does not exist yet`);
    if (body.contentHash !== plan.hash)
      throw new HttpError(409, 'The plan file changed after you opened it. Reload and review the current version.');
    const entry = `${iso.slice(0, 10)} — ${user.displayName} ${LABEL[decision]} plan version ${plan.version}${comment ? `: ${comment}` : ''}`;
    if (decision === 'comment') {
      record(db, user, {
        reqId,
        kind: 'plan',
        id: reqId,
        version: plan.version,
        hash: plan.hash,
        decision,
        comment,
        at: iso,
      });
      return [{ file, text: appendReview(plan.text, entry) }];
    }
    if (stageStatus(db, reqId, 'plan_approval') !== 'waiting_approval')
      throw new HttpError(409, 'The plan is not waiting for approval.');
    record(db, user, {
      reqId,
      kind: 'plan',
      id: reqId,
      version: plan.version,
      hash: plan.hash,
      decision,
      comment,
      at: iso,
      prev: plan.parsed.status,
      next: PLAN_STATUS[decision],
    });
    if (decision === 'approve') {
      advanceStage(db, reqId, 'plan_approval', 'completed', {
        owner: user.displayName,
        note: `Version ${plan.version} approved and locked`,
        at: iso,
      });
      noteStage(db, reqId, 'case_generation', `Run /write-cases ${reqId} in Claude Code`, iso);
    } else {
      reworkFrom(
        db,
        reqId,
        'planning',
        'plan_approval',
        `${decision === 'reject' ? 'Rejected' : 'Changes requested'}: run /plan-requirement ${reqId} again`,
        iso,
      );
    }
    const updated = setPlanFields(
      plan.text,
      PLAN_STATUS[decision],
      decision === 'approve' ? approvedField(user.displayName, at) : null,
    );
    return [{ file, text: appendReview(updated, entry) }];
  });
}

// --- cases ---------------------------------------------------------------------------------------------------------------
/**
 * Decide on one or more cases at once (bulk review). `cases` maps case ID → the content hash the reviewer saw.
 * approve → Status: Approved + Approved: <name>, <date>; reject → Status: Deprecated (a person retires it);
 * request_changes and comment leave the case as it is and add the note to the plan's review history, where
 * /write-cases reads it.
 */
export function decideCases(
  db: Db,
  root: string,
  user: SessionUser,
  reqId: string,
  body: { decision?: unknown; comment?: unknown; cases?: unknown },
) {
  activeRequirement(db, reqId);
  const decision = decisionOf(body.decision);
  const comment = text(body.comment, 'comment', 4000, decision !== 'approve');
  const wanted = body.cases;
  if (!wanted || typeof wanted !== 'object' || Array.isArray(wanted))
    throw new HttpError(400, 'cases must map case IDs to content hashes');
  const entries = Object.entries(wanted as Record<string, unknown>);
  if (!entries.length || entries.length > 200) throw new HttpError(400, 'choose 1-200 cases');
  const at = new Date();
  const iso = at.toISOString();

  commit(db, () => {
    if (decision !== 'comment' && stageStatus(db, reqId, 'case_approval') !== 'waiting_approval')
      throw new HttpError(409, 'The cases are not waiting for approval.');
    const known = new Map(ingestCases(db, root, reqId, iso).map((c) => [c.id, c]));
    const files = new Map<string, string>();
    const notes: string[] = [];
    for (const [id, hash] of entries) {
      const c = known.get(id);
      if (!c) throw new HttpError(404, `case ${id} does not name ${reqId}`);
      if (hash !== c.hash)
        throw new HttpError(409, `Case ${id} changed after you opened it. Reload and review it again.`);
      if (decision === 'approve' && !['Draft', 'Needs-update', 'Approved'].includes(c.status ?? ''))
        throw new HttpError(
          409,
          `Case ${id} is ${c.status ?? 'without a status'}; only Draft or Needs-update cases can be approved.`,
        );
      if (decision === 'approve' && c.status === 'Approved' && !c.changedAfterApproval && c.approvedHash)
        throw new HttpError(409, `Case ${id} is already approved.`);
      if (decision === 'reject' && c.status === 'Automated')
        throw new HttpError(409, `Case ${id} is automated; retiring it also needs its test removed (Phase 4).`);
      // A case that already has its test ("Automated in") goes back to Automated when it is approved again.
      const automatedIn = c.automatedIn && c.automatedIn !== '—' && c.automatedIn !== '-';
      const next =
        decision === 'approve'
          ? automatedIn
            ? 'Automated'
            : 'Approved'
          : decision === 'reject'
            ? 'Deprecated'
            : c.status;
      record(db, user, {
        reqId,
        kind: 'case',
        id,
        version: c.version,
        hash: c.hash,
        decision,
        comment,
        at: iso,
        prev: c.status,
        next,
      });
      if (decision === 'approve' || decision === 'reject') {
        const fileAbs = repoFile(root, c.file);
        const current = files.get(fileAbs) ?? readIfExists(fileAbs);
        if (current === null) throw new HttpError(409, `${c.file} is gone`);
        const block = findCaseBlock(current, id);
        if (!block || caseHash(block.lines) !== c.hash || caseField(block.lines, 'Status') !== c.status)
          throw new HttpError(409, `Case ${id} changed on disk. Reload and review it again.`);
        files.set(
          fileAbs,
          setCaseFields(current, id, next!, decision === 'approve' ? approvedField(user.displayName, at) : null),
        );
      }
      if (decision === 'request_changes' || decision === 'comment' || decision === 'reject')
        notes.push(
          `${iso.slice(0, 10)} — ${user.displayName} ${LABEL[decision]} case ${id} (version ${c.version})${comment ? `: ${comment}` : ''}`,
        );
    }
    const writes = [...files.entries()].map(([file, t]) => ({ file, text: t }));
    if (notes.length) {
      const planFile = repoFile(root, planRel(reqId));
      const planText = readIfExists(planFile);
      if (planText !== null) writes.push({ file: planFile, text: notes.reduce(appendReview, planText) });
    }
    return writes;
  });
}

/**
 * Lock the current Approved set as the scope for automation. Lets case_approval complete and
 * /automate-requirement start even while some cases are still Draft (they stay Draft, deferred
 * to a future cycle). Requires at least one case already Approved on its current content. Append-only:
 * once locked, scope cannot be changed from the dashboard; a new scope needs a new requirement cycle.
 */
export function lockScope(db: Db, root: string, user: SessionUser, reqId: string) {
  activeRequirement(db, reqId);
  const st = stageStatus(db, reqId, 'case_approval');
  if (st !== 'waiting_approval')
    throw new HttpError(409, `Scope can be locked only while test cases are waiting for review (stage is ${st}).`);
  const already = db.prepare('SELECT scope_locked_at FROM requirement WHERE req_id = ?').get(reqId) as {
    scope_locked_at: string | null;
  };
  if (already.scope_locked_at) throw new HttpError(409, 'The scope is already locked for this requirement.');
  const at = new Date().toISOString();
  const cases = ingestCases(db, root, reqId, at);
  const approved = cases.filter(
    (c) => (c.status === 'Approved' || c.status === 'Automated') && !c.changedAfterApproval && !!c.approvedHash,
  );
  if (!approved.length) throw new HttpError(409, 'Approve at least one case before locking the scope.');
  const deferred = cases.filter(
    (c) => c.status !== 'Approved' && c.status !== 'Automated' && c.status !== 'Deprecated',
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE requirement SET scope_locked_at = ?, scope_locked_by = ?, updated_at = ? WHERE req_id = ?').run(
      at,
      user.userId,
      at,
      reqId,
    );
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
       VALUES (?, 'scope.lock', ?, 'human', 'dashboard', ?, ?, NULL, NULL, ?, ?, NULL)`,
    ).run(
      at,
      user.displayName,
      reqId,
      reqId,
      `${approved.length} approved, ${deferred.length} deferred as Draft`,
      user.userId,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { lockedAt: at, lockedBy: user.displayName, approved: approved.length, deferred: deferred.length };
}

/** Stages that re-open when a Test Lead starts a new iteration of a locked-scope requirement. */
const ITERATE_RESET: StageKey[] = [
  'automation',
  'code_review',
  'quality',
  'build',
  'ci_execution',
  'manual_validation',
  'reconciliation',
  'release',
];

/**
 * Start a new iteration: clear the scope lock and reopen case_approval through release, so the Test Lead can
 * approve more Draft cases and send a second batch through automation. Requires that there are Draft cases
 * left (nothing to iterate on otherwise) and that no agent run is in flight for the requirement. The earlier
 * cycle's review decisions, release decision and audit events are preserved; a scope.iterate audit event is
 * appended.
 */
export function unlockScope(db: Db, root: string, user: SessionUser, reqId: string) {
  activeRequirement(db, reqId);
  const row = db.prepare('SELECT scope_locked_at FROM requirement WHERE req_id = ?').get(reqId) as {
    scope_locked_at: string | null;
  };
  const caseApprovalStatus = stageStatus(db, reqId, 'case_approval');
  if (caseApprovalStatus !== 'completed')
    throw new HttpError(
      409,
      `Scope can only be iterated once case approval has completed (stage is ${caseApprovalStatus}).`,
    );
  const running = stagesOf(db, reqId).find((s) => s.status === 'running');
  if (running) throw new HttpError(409, `Wait for "${running.stage_key}" to finish before starting a new iteration.`);
  const at = new Date().toISOString();
  const cases = ingestCases(db, root, reqId, at);
  const drafts = cases.filter((c) => c.status !== 'Approved' && c.status !== 'Automated' && c.status !== 'Deprecated');
  if (!drafts.length)
    throw new HttpError(
      409,
      'No Draft cases left to approve. A new iteration needs cases that are not yet approved or retired.',
    );
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'UPDATE requirement SET scope_locked_at = NULL, scope_locked_by = NULL, updated_at = ? WHERE req_id = ?',
    ).run(at, reqId);
    db.prepare(
      `UPDATE lifecycle_stage SET status = 'waiting_approval', completed_at = NULL,
         note = 'Iterate: approve more cases for the next automation batch', updated_at = ?
       WHERE req_id = ? AND stage_key = 'case_approval'`,
    ).run(at, reqId);
    const placeholders = ITERATE_RESET.map(() => '?').join(',');
    db.prepare(
      `UPDATE lifecycle_stage SET status = 'pending', completed_at = NULL, note = NULL, updated_at = ?
       WHERE req_id = ? AND stage_key IN (${placeholders})`,
    ).run(at, reqId, ...ITERATE_RESET);
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
       VALUES (?, 'scope.iterate', ?, 'human', 'dashboard', ?, ?, ?, 'iterating', ?, ?, NULL)`,
    ).run(
      at,
      user.displayName,
      reqId,
      reqId,
      row.scope_locked_at ? 'locked' : 'unlocked',
      `${drafts.length} Draft case(s) available for the next batch`,
      user.userId,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { drafts: drafts.length };
}

/** All decisions for a requirement, newest first, with the person's name. */
export function decisionsOf(db: Db, reqId: string, kind?: 'analysis' | 'plan' | 'case') {
  return (
    db
      .prepare(
        `SELECT d.*, u.display_name, u.role FROM review_decision d JOIN app_user u ON u.user_id = d.user_id
         WHERE d.req_id = ? ${kind ? 'AND d.artifact_kind = ?' : ''} ORDER BY d.decision_id DESC`,
      )
      .all(...(kind ? [reqId, kind] : [reqId])) as {
      decision_id: number;
      artifact_kind: string;
      artifact_id: string;
      artifact_version: number;
      content_hash: string | null;
      decision: Decision;
      comment: string | null;
      decided_at: string;
      display_name: string;
      role: string;
    }[]
  ).map((d) => ({
    decisionId: d.decision_id,
    kind: d.artifact_kind as 'analysis' | 'plan' | 'case',
    artifactId: d.artifact_id,
    version: d.artifact_version,
    contentHash: d.content_hash,
    decision: d.decision,
    comment: d.comment,
    at: d.decided_at,
    by: d.display_name,
    byRole: d.role,
  }));
}
