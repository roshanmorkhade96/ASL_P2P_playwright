// Reads what is waiting for a push: requirements whose code-review-approved files are on this machine but not
// yet shipped to the target branch through a dashboard-opened pull request. Nothing here mutates anything.
import type { Db } from '../db/index.ts';
import { allCodeChanges, toReview, type ChangeFile } from '../automation/changeset.ts';
import { git, headOf } from '../repo/git-index.ts';

export interface PendingPushFile {
  path: string;
  changeType: 'added' | 'modified' | 'deleted' | 'unchanged';
  approvedBy: string | null;
  approvedAt: string | null;
  comment: string | null;
}

export interface PendingPushItem {
  reqId: string;
  title: string;
  sourceBranch: string | null;
  headSha: string | null;
  files: PendingPushFile[];
  /** A PR already opened for this requirement on the current source branch, if any. */
  existingPr: { prNumber: number | null; url: string | null; status: string; targetBranch: string } | null;
}

export interface PendingPushView {
  /** Current working branch; null when HEAD is detached. */
  sourceBranch: string | null;
  headSha: string | null;
  /** Remote branches available as PR targets. Empty when no 'origin' remote is configured. */
  targetBranches: string[];
  /** Default target to preselect in the UI. */
  defaultTarget: string | null;
  items: PendingPushItem[];
  /** Null when `gh` is installed and authenticated; error message when not (so the UI can show how to fix it). */
  ghStatus: { ok: boolean; message: string };
}

/**
 * Files in this requirement's change set that are approved on their current content (the reviewer approved the
 * hash that is on disk now). Deleted files are included when the deletion itself was approved.
 */
function approvedOnCurrent(db: Db, reqId: string, files: ChangeFile[]): PendingPushFile[] {
  const out: PendingPushFile[] = [];
  const stmt = db.prepare(
    `SELECT d.decision, d.decided_at, d.comment, u.display_name FROM code_review_decision d
     JOIN app_user u ON u.user_id = d.user_id
     WHERE d.req_id = ? AND d.path = ? AND d.content_hash = ?
       AND d.review_id = (
         SELECT MAX(x.review_id) FROM code_review_decision x
         WHERE x.req_id = d.req_id AND x.path = d.path AND x.decision <> 'comment'
       )`,
  );
  for (const f of files) {
    const row = stmt.get(reqId, f.path, f.contentHash) as
      { decision: string; decided_at: string; comment: string | null; display_name: string } | undefined;
    if (row?.decision === 'approve') {
      out.push({
        path: f.path,
        changeType: f.changeType,
        approvedBy: row.display_name,
        approvedAt: row.decided_at,
        comment: row.comment,
      });
    }
  }
  return out;
}

/** Remote branches from `git branch -r`, minus HEAD aliases. Empty when `origin` is not configured. */
export function remoteBranches(root: string): string[] {
  try {
    const out = git(root, ['branch', '-r', '--format=%(refname:short)']);
    return out
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s && !s.includes('/HEAD'))
      .map((s) => s.replace(/^origin\//, ''))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** Resolve the default PR target: prefer `master`, then `main`, then the first remote branch. */
function pickDefaultTarget(branches: string[], current: string | null): string | null {
  const choices = branches.filter((b) => b !== current);
  for (const name of ['master', 'main']) {
    if (choices.includes(name)) return name;
  }
  return choices[0] ?? null;
}

/** Latest PR recorded for this requirement on the given source branch (any status). */
function existingPrFor(
  db: Db,
  reqId: string,
  sourceBranch: string,
): { prNumber: number | null; url: string | null; status: string; targetBranch: string } | null {
  const row = db
    .prepare(
      `SELECT pr_number, pr_url, status, target_branch FROM opened_pr
       WHERE req_id = ? AND source_branch = ? ORDER BY opened_pr_id DESC LIMIT 1`,
    )
    .get(reqId, sourceBranch) as
    { pr_number: number | null; pr_url: string | null; status: string; target_branch: string } | undefined;
  if (!row) return null;
  return {
    prNumber: row.pr_number,
    url: row.pr_url,
    status: row.status,
    targetBranch: row.target_branch,
  };
}

export function pendingPushView(db: Db, root: string, ghStatus: { ok: boolean; message: string }): PendingPushView {
  const { sha: headSha, branch: sourceBranch } = headOf(root);
  const targetBranches = remoteBranches(root);
  const defaultTarget = pickDefaultTarget(targetBranches, sourceBranch);

  // Group all approved-on-current files by requirement. A file may link to several requirements, in which case
  // it appears under each. The caller decides which PR it ends up in.
  const allChanges = toReview(allCodeChanges(db, root));
  const perReq = new Map<string, ChangeFile[]>();
  for (const f of allChanges) {
    for (const reqId of f.reqIds) {
      const list = perReq.get(reqId) ?? [];
      list.push(f);
      perReq.set(reqId, list);
    }
  }

  const items: PendingPushItem[] = [];
  for (const [reqId, files] of perReq) {
    const approved = approvedOnCurrent(db, reqId, files);
    if (!approved.length) continue;
    const title =
      (db.prepare('SELECT title FROM requirement WHERE req_id = ?').get(reqId) as { title: string } | undefined)
        ?.title ?? reqId;
    items.push({
      reqId,
      title,
      sourceBranch,
      headSha,
      files: approved,
      existingPr: sourceBranch ? existingPrFor(db, reqId, sourceBranch) : null,
    });
  }
  items.sort((a, b) => a.reqId.localeCompare(b.reqId));
  return { sourceBranch, headSha, targetBranches, defaultTarget, items, ghStatus };
}
