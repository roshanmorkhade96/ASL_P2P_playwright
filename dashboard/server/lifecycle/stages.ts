// The lifecycle every requirement goes through, in order. Phase 1 records the upload; later phases move the other
// stages, always through advanceStage(), which refuses to skip ahead.
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';

export const STAGES = [
  { key: 'upload', label: 'Requirement upload', ownerKind: 'human', owner: 'Test Lead' },
  { key: 'analysis', label: 'Requirement analysis', ownerKind: 'human', owner: 'Test Lead' },
  { key: 'planning', label: 'Planner execution', ownerKind: 'agent', owner: 'playwright-test-planner' },
  { key: 'plan_approval', label: 'Test plan approval', ownerKind: 'human', owner: 'Test Lead' },
  { key: 'case_generation', label: 'Test case generation', ownerKind: 'agent', owner: 'test-case-writer' },
  { key: 'case_approval', label: 'Test case approval', ownerKind: 'human', owner: 'Test Lead' },
  { key: 'automation', label: 'Automation generation', ownerKind: 'agent', owner: 'playwright-test-generator' },
  { key: 'code_review', label: 'Code review', ownerKind: 'human', owner: 'Test Lead' },
  { key: 'quality', label: 'Quality validation', ownerKind: 'system', owner: 'system' },
  { key: 'build', label: 'Build creation', ownerKind: 'system', owner: 'system' },
  { key: 'ci_execution', label: 'CI execution', ownerKind: 'system', owner: 'system' },
  { key: 'manual_validation', label: 'Manual validation', ownerKind: 'human', owner: 'Tester' },
  { key: 'reconciliation', label: 'Result reconciliation', ownerKind: 'system', owner: 'system' },
  { key: 'release', label: 'Final release approval', ownerKind: 'human', owner: 'Test Lead' },
] as const;

export type StageKey = (typeof STAGES)[number]['key'];
export const STAGE_STATUSES = [
  'pending',
  'running',
  'waiting_approval',
  'completed',
  'failed',
  'blocked',
  'skipped',
] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

/** Allowed moves. A finished stage (completed / skipped) never moves again; a change means a new requirement version. */
const NEXT: Record<StageStatus, readonly StageStatus[]> = {
  pending: ['running', 'waiting_approval', 'completed', 'skipped', 'blocked'],
  running: ['waiting_approval', 'completed', 'failed', 'blocked'],
  waiting_approval: ['running', 'completed', 'failed', 'blocked'],
  failed: ['running', 'pending'],
  blocked: ['running', 'pending', 'waiting_approval'],
  completed: [],
  skipped: [],
};

export const canMove = (from: StageStatus, to: StageStatus) => NEXT[from].includes(to);
const DONE: readonly StageStatus[] = ['completed', 'skipped'];

export interface StageRow {
  stage_key: StageKey;
  ordinal: number;
  status: StageStatus;
  owner_kind: string;
  owner: string | null;
  started_at: string | null;
  completed_at: string | null;
  note: string | null;
  updated_at: string;
}

/** Create all 14 stages for a new requirement; the upload stage is completed by the uploader. */
export function createStages(db: Db, reqId: string, uploader: string, at: string): void {
  const insert = db.prepare(
    `INSERT INTO lifecycle_stage (req_id, stage_key, ordinal, status, owner_kind, owner, started_at, completed_at, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  STAGES.forEach((s, i) => {
    const first = i === 0;
    insert.run(
      reqId,
      s.key,
      i + 1,
      first ? 'completed' : 'pending',
      s.ownerKind,
      first ? uploader : s.owner,
      first ? at : null,
      first ? at : null,
      first ? 'Version 1 uploaded' : null,
      at,
    );
  });
}

export function stagesOf(db: Db, reqId: string): StageRow[] {
  return db
    .prepare('SELECT * FROM lifecycle_stage WHERE req_id = ? ORDER BY ordinal')
    .all(reqId) as unknown as StageRow[];
}

/** The first stage that is not finished: where the requirement is now. */
export function currentStage(stages: StageRow[]): StageRow | null {
  return stages.find((s) => !DONE.includes(s.status)) ?? null;
}

/**
 * Move one stage. Refused (409) when the move is not allowed, when an earlier stage is not finished, or when the
 * requirement is paused or cancelled. Returns the previous status for the audit record.
 */
export function advanceStage(
  db: Db,
  reqId: string,
  key: StageKey,
  to: StageStatus,
  opts: { owner?: string; note?: string; at?: string } = {},
): { from: StageStatus } {
  const state = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(reqId) as
    { state: string } | undefined;
  if (!state) throw new HttpError(404, `requirement ${reqId} not found`);
  if (state.state !== 'active') throw new HttpError(409, `${reqId} is ${state.state}; resume it first`);
  const stages = stagesOf(db, reqId);
  const stage = stages.find((s) => s.stage_key === key);
  if (!stage) throw new HttpError(404, `stage ${key} not found`);
  const blocking = stages.find((s) => s.ordinal < stage.ordinal && !DONE.includes(s.status));
  if (blocking && to !== 'pending' && to !== 'blocked')
    throw new HttpError(409, `"${labelOf(blocking.stage_key)}" must be finished first`);
  if (!canMove(stage.status, to))
    throw new HttpError(409, `stage "${labelOf(key)}" cannot go from ${stage.status} to ${to}`);
  const at = opts.at ?? new Date().toISOString();
  db.prepare(
    `UPDATE lifecycle_stage SET status = ?, owner = COALESCE(?, owner), note = COALESCE(?, note),
       started_at = COALESCE(started_at, CASE WHEN ? IN ('running', 'waiting_approval', 'completed') THEN ? END),
       completed_at = CASE WHEN ? IN ('completed', 'skipped') THEN ? ELSE NULL END,
       updated_at = ?
     WHERE req_id = ? AND stage_key = ?`,
  ).run(to, opts.owner ?? null, opts.note ?? null, to, at, to, at, at, reqId, key);
  return { from: stage.status };
}

export const labelOf = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key;

/**
 * Send work back: `from` and every later stage return to pending (times cleared), with a note on `from`. Used only by
 * a person's "Reject" or "Request changes" decision, which is audited by the caller. Refused when a stage after
 * `until` has already started (later work would be silently undone).
 */
export function reworkFrom(
  db: Db,
  reqId: string,
  from: StageKey,
  until: StageKey,
  note: string,
  at = new Date().toISOString(),
) {
  const stages = stagesOf(db, reqId);
  const f = stages.find((s) => s.stage_key === from);
  const u = stages.find((s) => s.stage_key === until);
  if (!f || !u) throw new HttpError(404, 'stage not found');
  const later = stages.find((s) => s.ordinal > u.ordinal && s.status !== 'pending');
  if (later) throw new HttpError(409, `"${labelOf(later.stage_key)}" has started; it cannot be sent back`);
  db.prepare(
    `UPDATE lifecycle_stage SET status = 'pending', started_at = NULL, completed_at = NULL,
       note = CASE WHEN stage_key = ? THEN ? ELSE NULL END, updated_at = ?
     WHERE req_id = ? AND ordinal >= ? AND ordinal <= ?`,
  ).run(from, note, at, reqId, f.ordinal, u.ordinal);
}

/** Set a stage's note without moving it (e.g. what to run next). */
export function noteStage(db: Db, reqId: string, key: StageKey, note: string | null, at = new Date().toISOString()) {
  db.prepare('UPDATE lifecycle_stage SET note = ?, updated_at = ? WHERE req_id = ? AND stage_key = ?').run(
    note,
    at,
    reqId,
    key,
  );
}
