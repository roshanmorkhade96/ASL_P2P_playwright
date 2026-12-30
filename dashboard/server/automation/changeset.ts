// Which code files belong to a requirement's automation, and where each one stands in review.
// A requirement's change set is every code file (tests/, src/) that:
//   - an agent run linked to the requirement wrote (event hook records), or
//   - is a spec whose test titles name one of the requirement's cases, or
//   - a person applied from an agent proposal of the requirement (Agent Execution Manager).
// Nothing is guessed: the agent, workflow and time come from the hook's records, the case IDs from the file's text,
// the change type and staged state from git, the review state from people's recorded decisions.
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import { changedCodeFiles, CODE_PATH, fileStates, type FileGitState } from '../repo/git-index.ts';
import { classifyPath } from '../repo/changes.ts';

const CASE_IN_TEXT = /\b([A-Z][A-Z0-9]{1,9}-\d{2,})\b/g;

export type ReviewStatus =
  | 'committed' // no difference from HEAD: nothing to review here
  | 'pending'
  | 'approved'
  | 'changes_requested'
  | 'rejected'
  | 'changed_after_approval';

export interface ChangeFile extends FileGitState {
  area: string;
  /** The folder under tests/ (or src/) the file sits in, e.g. "requisitions". */
  feature: string | null;
  caseIds: string[];
  reqIds: string[];
  agent: string | null;
  workflowId: string | null;
  command: string | null;
  writtenAt: string | null;
  review: ReviewStatus;
  lastDecision: { decision: string; by: string; at: string; comment: string | null } | null;
  /** A passing quality run that checked exactly this content. */
  qualityRun: number | null;
}

/** Case IDs that belong to a requirement (every case that ever named it). */
export function requirementCaseIds(db: Db, reqId: string): string[] {
  return (
    db.prepare('SELECT DISTINCT case_id FROM case_version WHERE req_id = ?').all(reqId) as { case_id: string }[]
  ).map((r) => r.case_id);
}

function walk(dir: string, out: string[], root: string) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out, root);
    else out.push(path.relative(root, full).split(path.sep).join('/'));
  }
}

/** Spec files and the case IDs their text names. */
export function specCaseIds(root: string): Map<string, string[]> {
  const files: string[] = [];
  walk(path.join(root, 'tests'), files, root);
  const out = new Map<string, string[]>();
  for (const f of files.filter((x) => x.endsWith('.spec.ts'))) {
    const ids = [...new Set([...fs.readFileSync(path.join(root, f), 'utf8').matchAll(CASE_IN_TEXT)].map((m) => m[1]))];
    out.set(f, ids);
  }
  return out;
}

interface Write {
  path: string;
  workflow_id: string | null;
  observed_at: string;
  agent_name: string | null;
  req_id: string | null;
  command: string | null;
}

/** The latest agent write per code path (from the event hook). */
function agentWrites(db: Db): Map<string, Write> {
  const rows = db
    .prepare(
      `SELECT a.path, a.workflow_id, a.observed_at, e.agent_name, w.req_id, w.command
       FROM artifact a LEFT JOIN agent_execution e ON e.execution_id = a.execution_id
       LEFT JOIN workflow w ON w.workflow_id = a.workflow_id
       ORDER BY a.observed_at`,
    )
    .all() as unknown as Write[];
  const m = new Map<string, Write>();
  for (const r of rows) if (CODE_PATH.test(r.path)) m.set(r.path, r);
  return m;
}

function pathsOfRequirement(db: Db, root: string, reqId: string, specs: Map<string, string[]>): string[] {
  const cases = new Set(requirementCaseIds(db, reqId));
  const written = (
    db
      .prepare(
        'SELECT DISTINCT a.path FROM artifact a JOIN workflow w ON w.workflow_id = a.workflow_id WHERE w.req_id = ?',
      )
      .all(reqId) as { path: string }[]
  )
    .map((r) => r.path)
    .filter((p) => CODE_PATH.test(p));
  const named = [...specs].filter(([, ids]) => ids.some((id) => cases.has(id))).map(([f]) => f);
  // Edits a person approved from a dashboard run's proposals (the dashboard applied them, so no hook recorded them).
  const applied = (
    db
      .prepare(
        "SELECT DISTINCT file_path AS path FROM agent_proposal WHERE req_id = ? AND kind = 'edit' AND status = 'applied'",
      )
      .all(reqId) as { path: string }[]
  )
    .map((r) => r.path)
    .filter((p) => CODE_PATH.test(p));
  return [...new Set([...written, ...named, ...applied])].sort();
}

function reviewOf(db: Db, f: FileGitState) {
  if (f.changeType === 'unchanged') return { review: 'committed' as const, last: null };
  const last = db
    .prepare(
      `SELECT d.decision, d.decided_at, d.comment, u.display_name FROM code_review_decision d JOIN app_user u ON u.user_id = d.user_id
       WHERE d.path = ? AND d.content_hash = ? AND d.decision != 'comment' ORDER BY d.review_id DESC LIMIT 1`,
    )
    .get(f.path, f.contentHash) as
    { decision: string; decided_at: string; comment: string | null; display_name: string } | undefined;
  const lastDecision = last
    ? { decision: last.decision, by: last.display_name, at: last.decided_at, comment: last.comment }
    : null;
  if (last?.decision === 'approve') return { review: 'approved' as const, last: lastDecision };
  if (last?.decision === 'reject') return { review: 'rejected' as const, last: lastDecision };
  if (last?.decision === 'request_changes') return { review: 'changes_requested' as const, last: lastDecision };
  const approvedBefore = db
    .prepare("SELECT 1 FROM code_review_decision WHERE path = ? AND decision = 'approve' LIMIT 1")
    .get(f.path);
  return { review: approvedBefore ? ('changed_after_approval' as const) : ('pending' as const), last: null };
}

export function passingRunFor(db: Db, p: string, hash: string): number | null {
  const r = db
    .prepare(
      `SELECT r.run_id FROM quality_run_file f JOIN quality_run r ON r.run_id = f.run_id
       WHERE f.path = ? AND f.content_hash = ? AND r.status = 'passed' ORDER BY r.run_id DESC LIMIT 1`,
    )
    .get(p, hash) as { run_id: number } | undefined;
  return r?.run_id ?? null;
}

function describe(db: Db, root: string, paths: string[], specs: Map<string, string[]>): ChangeFile[] {
  const writes = agentWrites(db);
  const caseReq = new Map(
    (
      db.prepare('SELECT DISTINCT case_id, req_id FROM case_version').all() as { case_id: string; req_id: string }[]
    ).map((r) => [r.case_id, r.req_id]),
  );
  return fileStates(root, paths).map((f) => {
    const w = writes.get(f.path);
    const caseIds = specs.get(f.path) ?? [];
    const reqIds = [
      ...new Set([
        ...caseIds.map((c) => caseReq.get(c)).filter((x): x is string => !!x),
        ...(w?.req_id ? [w.req_id] : []),
      ]),
    ].sort();
    const { review, last } = reviewOf(db, f);
    const parts = f.path.split('/');
    return {
      ...f,
      area: classifyPath(f.path),
      feature: parts.length > 2 ? parts[parts.length - 2] : null,
      caseIds,
      reqIds,
      agent: w ? (w.agent_name ?? 'main session') : null,
      workflowId: w?.workflow_id ?? null,
      command: w?.command ?? null,
      writtenAt: w?.observed_at ?? null,
      review,
      lastDecision: last,
      qualityRun: f.changeType === 'unchanged' ? null : passingRunFor(db, f.path, f.contentHash),
    };
  });
}

/** The requirement's change set, including files that no longer differ from HEAD ("unchanged"). */
export function requirementChangeSet(db: Db, root: string, reqId: string): ChangeFile[] {
  const specs = specCaseIds(root);
  return describe(db, root, pathsOfRequirement(db, root, reqId, specs), specs);
}

/** Every code file that differs from HEAD now, whoever wrote it. */
export function allCodeChanges(db: Db, root: string): ChangeFile[] {
  return describe(db, root, changedCodeFiles(root), specCaseIds(root));
}

/** Files that need a person's review (they differ from HEAD). */
export const toReview = (files: ChangeFile[]) => files.filter((f) => f.changeType !== 'unchanged');
