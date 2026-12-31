// Pending Push view and PR creation: reads which code-review-approved files are ready to ship, and opens a
// pull request through the `gh` CLI for the signed-in Test Lead. Nothing here commits or pushes; the user is
// responsible for pushing the branch first.
import type { Express, Request } from 'express';
import { requirePermission as needs, type Permission } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { createRemoteBranch, pendingPushView, remoteBranches } from '../pr/pending.ts';
import { GhError, realGh, type GhRunner } from '../pr/github.ts';

export interface PullRequestRouteDeps {
  db: Db;
  root: string;
  /** Pluggable gh runner so tests can swap in a fake. */
  gh?: GhRunner;
}

const REQ_ID = /^REQ-\d{4}-\d{3,6}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,120}$/;

export function pullRequestRoutes(app: Express, deps: PullRequestRouteDeps) {
  const { db, root } = deps;
  const gh = deps.gh ?? realGh;
  const requirePermission = (req: Request, p: Permission) => needs(req, p, db);

  app.get('/api/pull-requests/pending', (_req, res) => {
    res.json(pendingPushView(db, root, gh.status()));
  });

  app.post('/api/pull-requests/branches', (req, res) => {
    const user = requirePermission(req, 'pr.create');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const base = typeof body.base === 'string' && body.base.trim() ? body.base.trim() : 'main';
    if (!BRANCH.test(name)) throw new HttpError(400, 'name is required (letters, digits, . _ / -; 1-120 chars)');
    createRemoteBranch(root, name, base);
    const at = new Date().toISOString();
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
       VALUES (?, 'branch.create', ?, 'human', 'dashboard', NULL, ?, NULL, 'created', ?, ?, NULL)`,
    ).run(at, user.displayName, name, `base: ${base}`, user.userId);
    res.status(201).json({ name, base, branches: remoteBranches(root) });
  });

  app.post('/api/pull-requests', (req, res) => {
    const user = requirePermission(req, 'pr.create');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reqId = typeof body.reqId === 'string' ? body.reqId.toUpperCase() : '';
    if (!REQ_ID.test(reqId)) throw new HttpError(400, 'reqId is required (REQ-YYYY-NNN)');
    const targetBranch = typeof body.targetBranch === 'string' ? body.targetBranch.trim() : '';
    if (!BRANCH.test(targetBranch)) throw new HttpError(400, 'targetBranch is required');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 180) throw new HttpError(400, 'title is required (1-180 chars)');
    const description = typeof body.body === 'string' && body.body.length <= 10_000 ? body.body : '';
    const draft = body.draft === true;

    const view = pendingPushView(db, root, gh.status());
    const item = view.items.find((x) => x.reqId === reqId);
    if (!item) throw new HttpError(404, `No pending approved changes for ${reqId}`);
    if (!item.sourceBranch) throw new HttpError(409, 'HEAD is detached; check out a branch first');
    if (item.sourceBranch === targetBranch) throw new HttpError(400, 'source and target branches are the same');
    if (!view.ghStatus.ok) throw new HttpError(503, view.ghStatus.message);
    if (item.existingPr && item.existingPr.status === 'open')
      throw new HttpError(409, `A pull request from ${item.sourceBranch} already exists: ${item.existingPr.url}`);

    let created: { prNumber: number | null; url: string };
    try {
      created = gh.createPr({
        cwd: root,
        base: targetBranch,
        head: item.sourceBranch,
        title,
        body: description,
        draft,
      });
    } catch (err) {
      if (err instanceof GhError) throw new HttpError(err.status, err.message);
      throw err;
    }

    const at = new Date().toISOString();
    db.prepare(
      `INSERT INTO opened_pr (req_id, source_branch, target_branch, head_sha, pr_number, pr_url, title, body, files_json, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      reqId,
      item.sourceBranch,
      targetBranch,
      item.headSha,
      created.prNumber,
      created.url,
      title,
      description,
      JSON.stringify(item.files.map((f) => f.path)),
      draft ? 'draft' : 'open',
      user.userId,
      at,
      at,
    );
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
       VALUES (?, 'pr.create', ?, 'human', 'dashboard', ?, ?, NULL, 'open', ?, ?, NULL)`,
    ).run(
      at,
      user.displayName,
      reqId,
      reqId,
      `${item.sourceBranch} -> ${targetBranch} (PR #${created.prNumber ?? '?'})`,
      user.userId,
    );

    res.status(201).json({
      prNumber: created.prNumber,
      url: created.url,
      targetBranch,
      sourceBranch: item.sourceBranch,
      status: draft ? 'draft' : 'open',
    });
  });
}
