// A person's review of code files. Each decision names the exact content the reviewer saw (sha256 per file):
//   approve          the content must have passed a quality run; it is then staged with git, exactly as reviewed
//                    (the git index is the "last approved" state). Nothing is committed.
//   reject           recorded; the file is left as it is (nothing is reverted or deleted by the dashboard)
//   request_changes  recorded; the note goes into the plan's review history, where /automate-requirement and
//                    /heal-tests read it, and the requirement's automation goes back to the agent
//   comment          recorded only
// Decisions are append-only. If staging fails, nothing is recorded.
import fs from 'node:fs';
import path from 'node:path';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { appendReview, planRel, readIfExists, repoFile, writeAtomic } from '../lifecycle/files.ts';
import { text } from '../lifecycle/reviews.ts';
import { reworkFrom, stagesOf } from '../lifecycle/stages.ts';
import { REQ_ID } from '../requirements/store.ts';
import { codePath, fileStates, sha256, stageReviewed } from '../repo/git-index.ts';
import { passingRunFor } from './changeset.ts';

export type CodeDecision = 'approve' | 'reject' | 'request_changes' | 'comment';
const DECISIONS: readonly CodeDecision[] = ['approve', 'reject', 'request_changes', 'comment'];
const LABEL: Record<CodeDecision, string> = {
  approve: 'approved',
  reject: 'rejected',
  request_changes: 'requested changes on',
  comment: 'commented on',
};

export function decideFiles(
  db: Db,
  root: string,
  user: SessionUser,
  body: { decision?: unknown; comment?: unknown; files?: unknown; reqId?: unknown },
): { staged: string[] } {
  const decision = body.decision as CodeDecision;
  if (!DECISIONS.includes(decision)) throw new HttpError(400, `decision must be one of ${DECISIONS.join(', ')}`);
  const comment = text(body.comment, 'comment', 4000, decision !== 'approve');
  const reqId = typeof body.reqId === 'string' && body.reqId ? body.reqId.toUpperCase() : null;
  if (reqId && !REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
  if (reqId) {
    const r = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(reqId) as { state: string } | undefined;
    if (!r) throw new HttpError(404, 'requirement not found');
    if (r.state !== 'active') throw new HttpError(409, `${reqId} is ${r.state}`);
  }
  if (!body.files || typeof body.files !== 'object' || Array.isArray(body.files))
    throw new HttpError(400, 'files must map paths to content hashes');
  const wanted = Object.entries(body.files as Record<string, unknown>).map(([p, h]) => [codePath(p), h] as const);
  if (!wanted.length || wanted.length > 100) throw new HttpError(400, 'choose 1-100 files');

  const states = new Map(
    fileStates(
      root,
      wanted.map(([p]) => p),
    ).map((s) => [s.path, s]),
  );
  const at = new Date().toISOString();
  const plan: {
    path: string;
    hash: string;
    changeType: 'added' | 'modified' | 'deleted';
    headBlob: string | null;
    run: number | null;
    content: Buffer | null;
  }[] = [];
  for (const [p, hash] of wanted) {
    const s = states.get(p)!;
    if (s.changeType === 'unchanged')
      throw new HttpError(409, `${p} does not differ from the last commit; there is nothing to review.`);
    if (hash !== s.contentHash)
      throw new HttpError(409, `${p} changed after you opened it. Reload and review it again.`);
    const content = s.contentHash === 'deleted' ? null : fs.readFileSync(path.join(root, p));
    if (content && sha256(content) !== hash)
      throw new HttpError(409, `${p} changed after you opened it. Reload and review it again.`);
    const run = passingRunFor(db, p, s.contentHash);
    if (decision === 'approve' && run === null)
      throw new HttpError(
        409,
        `${p}: this content has not passed the quality checks. Run them (Code Changes & Review → Run quality checks) and review again.`,
      );
    plan.push({ path: p, hash: s.contentHash, changeType: s.changeType, headBlob: s.headBlob, run, content });
  }

  // Stage first (each file exactly as reviewed); if any staging fails, nothing is recorded.
  const staged: string[] = [];
  if (decision === 'approve')
    for (const f of plan) {
      stageReviewed(root, f.path, f.content);
      staged.push(f.path);
    }

  const planFile = reqId ? repoFile(root, planRel(reqId)) : null;
  const oldPlan = planFile ? readIfExists(planFile) : null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const ins = db.prepare(
      `INSERT INTO code_review_decision (req_id, path, change_type, content_hash, head_blob, decision, comment, quality_run, user_id, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const audit = db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, new_state, detail, actor_user_id, reason)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?)`,
    );
    for (const f of plan) {
      ins.run(
        reqId,
        f.path,
        f.changeType,
        f.hash,
        f.headBlob,
        decision,
        comment,
        decision === 'approve' ? f.run : null,
        user.userId,
        at,
      );
      audit.run(
        at,
        `code.${decision}`,
        user.displayName,
        reqId,
        f.path,
        decision === 'approve' ? 'staged' : null,
        `${f.changeType}, sha256 ${f.hash.slice(0, 12)}${f.run ? `, quality run #${f.run}` : ''}`,
        user.userId,
        comment,
      );
    }
    if (reqId && (decision === 'reject' || decision === 'request_changes')) {
      const stages = stagesOf(db, reqId);
      const st = (k: string) => stages.find((s) => s.stage_key === k)!.status;
      if (st('automation') === 'completed' && st('code_review') !== 'completed')
        reworkFrom(
          db,
          reqId,
          'automation',
          'code_review',
          `Code review ${LABEL[decision]} ${plan.length} file(s): run /automate-requirement ${reqId} again`,
          at,
        );
    }
    if (planFile && oldPlan !== null && (decision === 'reject' || decision === 'request_changes')) {
      const day = at.slice(0, 10);
      const notes = plan.map(
        (f) => `${day} — ${user.displayName} ${LABEL[decision]} code ${f.path}${comment ? `: ${comment}` : ''}`,
      );
      writeAtomic(planFile, notes.reduce(appendReview, oldPlan));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    if (planFile && oldPlan !== null) {
      try {
        writeAtomic(planFile, oldPlan);
      } catch {
        // best effort
      }
    }
    throw err;
  }
  return { staged };
}

/** Every review of one file, newest first, with the person's name. */
export function fileReviews(db: Db, p: string) {
  return (
    db
      .prepare(
        `SELECT d.*, u.display_name, u.role FROM code_review_decision d JOIN app_user u ON u.user_id = d.user_id
         WHERE d.path = ? ORDER BY d.review_id DESC`,
      )
      .all(p) as {
      review_id: number;
      req_id: string | null;
      change_type: string;
      content_hash: string;
      decision: CodeDecision;
      comment: string | null;
      quality_run: number | null;
      decided_at: string;
      display_name: string;
      role: string;
    }[]
  ).map((d) => ({
    reviewId: d.review_id,
    reqId: d.req_id,
    changeType: d.change_type,
    contentHash: d.content_hash,
    decision: d.decision,
    comment: d.comment,
    qualityRun: d.quality_run,
    at: d.decided_at,
    by: d.display_name,
    byRole: d.role,
  }));
}
