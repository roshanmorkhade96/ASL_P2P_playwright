// v2 Phase 8: final release approval. Technical readiness (approvals, automation, manual validation, reconciliation)
// is computed from records; the release decision is a separate act by a person with `release.approve` (Test Lead),
// recorded append-only with the readiness, blockers and exceptions it was taken on. An approval is accepted only while
// the server itself computes READY FOR RELEASE, and it holds for the build it was given on: a newer build, or readiness
// that is no longer READY, makes it outdated (shown, never silently carried over). A green CI run alone is never an
// approval.
import type {
  ManualScopeKind,
  ReleaseApprovalInfo,
  ReleaseApprovalState,
  ReleaseDecisionInfo,
  ReleaseReadiness,
  ReleaseStatus,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';
import type { SessionUser } from '../auth/users.ts';
import { combineReadiness, manualSide, requirementBlockers } from '../manual/manual.ts';
import { REQ_ID } from '../requirements/store.ts';
import { suiteReadiness, TECHNICAL_NOTE } from '../suites/suites.ts';

export const APPROVAL_LABEL: Record<ReleaseApprovalState, string> = {
  not_ready: 'NOT READY FOR RELEASE APPROVAL',
  pending: 'RELEASE APPROVAL PENDING',
  approved: 'RELEASE APPROVED',
  rejected: 'RELEASE REJECTED',
  outdated: 'RELEASE APPROVAL OUTDATED',
};

interface DecisionRow {
  decision_id: number;
  scope_kind: ManualScopeKind;
  scope_id: string;
  decision: 'approved' | 'rejected';
  build_ref: string | null;
  build_no: number | null;
  readiness_status: string;
  readiness_label: string;
  blockers_json: string;
  exceptions_json: string;
  reason: string | null;
  decided_by_name: string;
  decided_at: string;
}

const fromRow = (r: DecisionRow): ReleaseDecisionInfo => {
  let blockers: ReleaseDecisionInfo['blockers'] = [];
  let exceptionCount = 0;
  try {
    blockers = JSON.parse(r.blockers_json) as ReleaseDecisionInfo['blockers'];
    exceptionCount = (JSON.parse(r.exceptions_json) as unknown[]).length;
  } catch {
    /* stored by this module: always JSON */
  }
  return {
    decisionId: r.decision_id,
    scopeKind: r.scope_kind,
    scopeId: r.scope_id,
    decision: r.decision,
    buildRef: r.build_ref,
    buildNo: r.build_no,
    readinessStatus: r.readiness_status as ReleaseStatus,
    readinessLabel: r.readiness_label,
    blockers,
    exceptionCount,
    reason: r.reason,
    decidedBy: r.decided_by_name,
    decidedAt: r.decided_at,
  };
};

export function decisionsOf(db: Db, kind: ManualScopeKind, id: string): ReleaseDecisionInfo[] {
  return (
    db
      .prepare(
        `SELECT d.*, u.display_name AS decided_by_name FROM release_decision d JOIN app_user u ON u.user_id = d.decided_by
         WHERE d.scope_kind = ? AND d.scope_id = ? ORDER BY d.decision_id DESC`,
      )
      .all(kind, id) as unknown as DecisionRow[]
  ).map(fromRow);
}

/** The latest decision per scope, for lists (one query). */
export function latestDecisions(db: Db): Map<string, ReleaseDecisionInfo> {
  const rows = db
    .prepare(
      `SELECT d.*, u.display_name AS decided_by_name FROM release_decision d JOIN app_user u ON u.user_id = d.decided_by
       WHERE d.decision_id IN (SELECT MAX(decision_id) FROM release_decision GROUP BY scope_kind, scope_id)`,
    )
    .all() as unknown as DecisionRow[];
  return new Map(rows.map((r) => [`${r.scope_kind}:${r.scope_id}`, fromRow(r)]));
}

type Build = { ref: string; no: number | null } | null;

function requirementRow(db: Db, reqId: string) {
  if (!REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
  const r = db.prepare('SELECT req_id, state, build_commit FROM requirement WHERE req_id = ?').get(reqId) as
    { req_id: string; state: string; build_commit: string | null } | undefined;
  if (!r) throw new HttpError(404, `requirement ${reqId} not found`);
  return r;
}

const stageStatus = (db: Db, reqId: string, key: string) =>
  (
    db.prepare('SELECT status FROM lifecycle_stage WHERE req_id = ? AND stage_key = ?').get(reqId, key) as
      { status: string } | undefined
  )?.status ?? null;

/** Technical readiness and the build a decision would apply to. */
export function scopeReadiness(
  db: Db,
  root: string,
  loaded: LoadedCases,
  kind: ManualScopeKind,
  id: string,
): { readiness: ReleaseReadiness; build: Build } {
  if (kind === 'suite') {
    const { readiness, summary } = suiteReadiness(db, root, loaded, id);
    const e = summary.lastExecution;
    return { readiness, build: e?.buildId ? { ref: e.buildId, no: e.buildNo } : null };
  }
  const req = requirementRow(db, id);
  const m = manualSide(db, loaded, 'requirement', id, { user: null, canAssign: true });
  const blockers = [...requirementBlockers(db, id), ...m.blockers];
  if (stageStatus(db, id, 'reconciliation') !== 'completed')
    blockers.push({
      status: stageStatus(db, id, 'reconciliation') === 'failed' ? 'blocked_mismatch' : 'blocked_manual_pending',
      detail: 'Result reconciliation has not completed.',
    });
  const readiness = combineReadiness(blockers, m.exceptions, [TECHNICAL_NOTE]);
  const no = req.build_commit
    ? ((
        db.prepare(`SELECT build_no FROM build WHERE build_id = ?`).get(req.build_commit) as
          { build_no: number } | undefined
      )?.build_no ?? null)
    : null;
  return { readiness, build: req.build_commit ? { ref: req.build_commit, no } : null };
}

const buildName = (b: { ref: string | null; no: number | null } | null) =>
  !b?.ref ? 'no build' : b.no ? `build #${b.no} (${b.ref.slice(0, 7)})` : `build ${b.ref.slice(0, 7)}`;

/** The approval state from the latest decision, the current build and the current readiness. */
export function approvalState(
  latest: ReleaseDecisionInfo | null,
  readiness: ReleaseReadiness,
  build: Build,
): { state: ReleaseApprovalState; detail: string } {
  const ready = readiness.status === 'ready';
  const sameBuild = !!latest && (latest.buildRef ?? null) === (build?.ref ?? null);
  if (latest?.decision === 'approved') {
    if (sameBuild && ready)
      return {
        state: 'approved',
        detail: `Approved by ${latest.decidedBy} on ${buildName({ ref: latest.buildRef, no: latest.buildNo })}.`,
      };
    return {
      state: 'outdated',
      detail: !sameBuild
        ? `Approved by ${latest.decidedBy} on ${buildName({ ref: latest.buildRef, no: latest.buildNo })}; the latest execution is on ${buildName(build)}. A new approval is needed.`
        : `Approved by ${latest.decidedBy}, but the readiness is now ${readiness.label}.`,
    };
  }
  if (latest?.decision === 'rejected' && sameBuild)
    return { state: 'rejected', detail: `Rejected by ${latest.decidedBy}: ${latest.reason ?? ''}`.trim() };
  if (ready) return { state: 'pending', detail: 'Technically ready: waiting for the final release approval.' };
  return { state: 'not_ready', detail: `Release approval is possible once the status is READY FOR RELEASE.` };
}

export function releaseInfo(
  db: Db,
  root: string,
  loaded: LoadedCases,
  kind: ManualScopeKind,
  id: string,
  user: SessionUser | null,
  canDecide: boolean,
): ReleaseApprovalInfo {
  const { readiness, build } = scopeReadiness(db, root, loaded, kind, id);
  const history = decisionsOf(db, kind, id);
  const { state, detail } = approvalState(history[0] ?? null, readiness, build);
  const finalised = kind === 'requirement' && stageStatus(db, id, 'release') === 'completed';
  const cancelled = kind === 'requirement' && requirementRow(db, id).state === 'cancelled';
  const locked = finalised
    ? 'The release stage of this requirement is complete; a change needs a new requirement version.'
    : cancelled
      ? 'The requirement is cancelled.'
      : !user
        ? 'Sign in as a Test Lead to record the release decision.'
        : !canDecide
          ? 'Only a Test Lead records the final release decision (release.approve).'
          : null;
  return {
    scopeKind: kind,
    scopeId: id,
    state,
    label: APPROVAL_LABEL[state],
    detail,
    readiness,
    build: build ? { ref: build.ref, no: build.no } : null,
    current: history[0] ?? null,
    history,
    can: {
      approve: !locked && readiness.status === 'ready' && state !== 'approved',
      reject: !locked && state !== 'rejected',
    },
    lockedReason: locked,
  };
}

const text = (v: unknown, name: string, max: number) => {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw new HttpError(400, `${name} must be text`);
  const t = v.trim();
  if (t.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return t;
};

/** Record a decision. The server recomputes readiness; an approval of anything not READY is refused. */
export function decide(
  db: Db,
  root: string,
  loaded: LoadedCases,
  user: SessionUser,
  kind: ManualScopeKind,
  id: string,
  body: Record<string, unknown>,
  now = new Date(),
): ReleaseApprovalInfo {
  const decision = body.decision;
  if (decision !== 'approve' && decision !== 'reject') throw new HttpError(400, 'decision must be approve or reject');
  const reason = text(body.reason, 'reason', 2000);
  if (decision === 'reject' && reason.length < 10)
    throw new HttpError(400, 'Give a reason of at least 10 characters for a rejection.');
  if (decision === 'approve' && body.confirm !== true)
    throw new HttpError(400, 'Confirm the release approval explicitly (confirm: true).');

  const info = releaseInfo(db, root, loaded, kind, id, user, true);
  if (info.lockedReason) throw new HttpError(409, info.lockedReason);
  if (decision === 'approve') {
    if (info.readiness.status !== 'ready')
      throw new HttpError(
        409,
        `Not ready for release: ${info.readiness.label}. ${info.readiness.blockers
          .slice(0, 3)
          .map((b) => b.detail)
          .join(' ')}`.trim(),
      );
    if (info.state === 'approved') throw new HttpError(409, 'Already approved for this build.');
  } else if (info.state === 'rejected') throw new HttpError(409, 'Already rejected for this build.');

  const at = now.toISOString();
  const stored = decision === 'approve' ? 'approved' : 'rejected';
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO release_decision (scope_kind, scope_id, decision, build_ref, build_no, readiness_status, readiness_label,
         blockers_json, exceptions_json, reason, decided_by, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      kind,
      id,
      stored,
      info.build?.ref ?? null,
      info.build?.no ?? null,
      info.readiness.status,
      info.readiness.label,
      JSON.stringify(info.readiness.blockers),
      JSON.stringify(info.readiness.exceptions),
      reason || null,
      user.userId,
      at,
    );
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state, actor_user_id, reason, detail)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?)`,
    ).run(
      at,
      `release.${stored}`,
      user.displayName,
      `${kind}:${id}`,
      info.state,
      stored,
      user.userId,
      reason || null,
      `${info.readiness.label} on ${buildName(info.build)}${info.readiness.exceptions.length ? `; ${info.readiness.exceptions.length} authorized exception(s)` : ''}`,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return releaseInfo(db, root, loaded, kind, id, user, true);
}
