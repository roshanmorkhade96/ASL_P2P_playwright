// v2 Phase 1 API: sign-in and Requirement Studio. Reads are open to anyone who can open the dashboard (as in v1);
// every change needs a signed-in user whose role has the permission (server/auth/users.ts PERMISSIONS).
import fs from 'node:fs';
import type { Express, Request, Response } from 'express';
import type { AuthState, PersonRef } from '../../shared/types.ts';
import {
  PERMISSIONS,
  requirePermission as needs,
  ROLE_LABEL,
  SESSION_COOKIE,
  sessionCookie,
  userCount,
  type Permission,
  type SignIn,
} from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, q, qEnum } from '../http.ts';
import {
  addVersion,
  changeState,
  createRequirement,
  editRequirement,
  listRequirements,
  originalFile,
  REQ_ID,
  requirementDetail,
  versionText,
  type StoreDeps,
} from '../requirements/store.ts';
import { approveAnalysis, decideCases, decidePlan, lockScope, unlockScope } from '../lifecycle/reviews.ts';
import { syncRequirement } from '../lifecycle/sync.ts';
import { analysisView, caseVersions, casesView, planVersionText, planView, timeline } from '../lifecycle/views.ts';
import { CASE_ID } from '../repo/cases.ts';

export interface RequirementRouteDeps extends StoreDeps {
  db: Db;
  signIn: SignIn;
  /** Mark the session cookie Secure (dashboard served over HTTPS). */
  secureCookie?: boolean;
}

const reqIdParam = (v: unknown) => {
  const s = typeof v === 'string' ? v.toUpperCase() : '';
  if (!REQ_ID.test(s)) throw new HttpError(400, 'invalid requirement ID');
  return s;
};

const versionParam = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 10_000) throw new HttpError(400, 'invalid version');
  return n;
};

export function requirementRoutes(app: Express, deps: RequirementRouteDeps) {
  const { db, signIn } = deps;
  const requirePermission = (req: Request, p: Permission) => needs(req, p, db);

  // --- sign-in ---------------------------------------------------------------------------------------------------
  app.get('/api/auth/me', (req, res) => {
    const u = req.user ?? null;
    const body: AuthState = {
      accountsExist: userCount(db) > 0,
      user: u && {
        ...u,
        roleLabel: ROLE_LABEL[u.role],
        permissions: (Object.keys(PERMISSIONS) as Permission[]).filter((p) => req.perms?.has(p)),
      },
    };
    res.json(body);
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const { token, user, expiresAt } = signIn.login(body.username, body.password);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: !!deps.secureCookie,
      expires: new Date(expiresAt),
    });
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, new_state, actor_user_id)
       VALUES (?, 'auth.login', ?, 'human', 'dashboard', ?, ?, ?)`,
    ).run(new Date().toISOString(), user.displayName, user.username, user.role, user.userId);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    signIn.logout(sessionCookie(req));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  /** Active Test Leads, for assigning a requirement. Names only. */
  app.get('/api/people', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in first.');
    const role = qEnum(req, 'role', ['test_lead', 'senior_qa', 'tester']);
    const rows = db
      .prepare(
        `SELECT user_id, display_name, role FROM app_user WHERE disabled_at IS NULL ${role ? 'AND role = ?' : ''} ORDER BY display_name`,
      )
      .all(...(role ? [role] : [])) as { user_id: number; display_name: string; role: PersonRef['role'] }[];
    res.json(rows.map((r): PersonRef => ({ userId: r.user_id, displayName: r.display_name, role: r.role })));
  });

  // --- requirements ----------------------------------------------------------------------------------------------
  app.get('/api/requirements', (req, res) => {
    res.json(
      listRequirements(db, { q: q(req, 'q', 200), state: qEnum(req, 'state', ['active', 'paused', 'cancelled']) }),
    );
  });

  app.post(
    '/api/requirements',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'requirement.create');
      res.status(201).json(await createRequirement(deps, user, req.body ?? {}));
    }),
  );

  app.get('/api/requirements/:reqId', (req, res) => {
    const reqId = reqIdParam(req.params.reqId);
    if (exists(reqId) && syncRequirement(db, deps.root, reqId)) deps.notify?.(reqId, 'synced');
    const detail = requirementDetail(db, reqId);
    if (!detail) throw new HttpError(404, 'requirement not found');
    res.json(detail);
  });

  app.post(
    '/api/requirements/:reqId/versions',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'requirement.version');
      res.status(201).json(await addVersion(deps, user, reqIdParam(req.params.reqId), req.body ?? {}));
    }),
  );

  app.post('/api/requirements/:reqId/details', (req, res) => {
    const user = requirePermission(req, 'requirement.edit');
    res.json(editRequirement(deps, user, reqIdParam(req.params.reqId), req.body ?? {}));
  });

  app.post('/api/requirements/:reqId/state', (req, res) => {
    const user = requirePermission(req, 'requirement.state');
    res.json(changeState(deps, user, reqIdParam(req.params.reqId), req.body ?? {}));
  });

  app.get('/api/requirements/:reqId/versions/:version', (req, res) => {
    const t = versionText(db, reqIdParam(req.params.reqId), versionParam(req.params.version));
    if (!t) throw new HttpError(404, 'version not found');
    res.json(t);
  });

  /** The original upload, as a download only (never rendered by the dashboard origin). */
  app.get('/api/requirements/:reqId/versions/:version/original', (req, res) => {
    const reqId = reqIdParam(req.params.reqId);
    const f = originalFile(db, deps.root, reqId, versionParam(req.params.version));
    if (!f) throw new HttpError(404, 'original document not found');
    res.setHeader('Content-Type', f.mediaType);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.attachment(f.name);
    fs.createReadStream(f.file).pipe(res);
  });

  // --- v2 Phase 2: analysis, plan, cases, timeline ----------------------------------------------------------------
  const exists = (reqId: string) => !!db.prepare('SELECT 1 FROM requirement WHERE req_id = ?').get(reqId);
  /** A known requirement ID from the path, brought up to date with its files and agent runs. */
  const synced = (v: unknown) => {
    const reqId = reqIdParam(v);
    if (!exists(reqId)) throw new HttpError(404, 'requirement not found');
    if (syncRequirement(db, deps.root, reqId)) deps.notify?.(reqId, 'synced');
    return reqId;
  };
  const after = (reqId: string, kind: string) => {
    syncRequirement(db, deps.root, reqId);
    deps.notify?.(reqId, kind);
  };

  app.get('/api/requirements/:reqId/analysis', (req, res) => {
    res.json(analysisView(db, deps.root, synced(req.params.reqId)));
  });

  app.post('/api/requirements/:reqId/analysis', (req, res) => {
    const user = requirePermission(req, 'analysis.approve');
    const reqId = synced(req.params.reqId);
    approveAnalysis(db, deps.root, user, reqId, req.body ?? {});
    after(reqId, 'analysis-approved');
    res.json(analysisView(db, deps.root, reqId));
  });

  app.get('/api/requirements/:reqId/plan', (req, res) => {
    res.json(planView(db, deps.root, synced(req.params.reqId)));
  });

  app.get('/api/requirements/:reqId/plan/versions/:version', (req, res) => {
    const v = planVersionText(db, reqIdParam(req.params.reqId), versionParam(req.params.version));
    if (!v) throw new HttpError(404, 'plan version not found');
    res.json(v);
  });

  app.post('/api/requirements/:reqId/plan/decision', (req, res) => {
    const body = (req.body ?? {}) as { decision?: unknown };
    const user = requirePermission(req, body.decision === 'comment' ? 'review.comment' : 'plan.decide');
    const reqId = synced(req.params.reqId);
    decidePlan(db, deps.root, user, reqId, req.body ?? {});
    after(reqId, 'plan-decision');
    res.json(planView(db, deps.root, reqId));
  });

  app.get('/api/requirements/:reqId/cases', (req, res) => {
    res.json(casesView(db, deps.root, synced(req.params.reqId)));
  });

  app.get('/api/requirements/:reqId/cases/:caseId/versions', (req, res) => {
    const caseId = String(req.params.caseId);
    if (!CASE_ID.test(caseId)) throw new HttpError(400, 'invalid case ID');
    res.json(caseVersions(db, reqIdParam(req.params.reqId), caseId));
  });

  app.post('/api/requirements/:reqId/cases/decision', (req, res) => {
    const body = (req.body ?? {}) as { decision?: unknown };
    const user = requirePermission(req, body.decision === 'comment' ? 'review.comment' : 'case.decide');
    const reqId = synced(req.params.reqId);
    decideCases(db, deps.root, user, reqId, req.body ?? {});
    after(reqId, 'case-decision');
    res.json(casesView(db, deps.root, reqId));
  });

  app.post('/api/requirements/:reqId/shared-data-policy', (req, res) => {
    const user = requirePermission(req, 'case.decide');
    const body = (req.body ?? {}) as { policy?: unknown };
    const policy = body.policy;
    if (policy !== 'allow' && policy !== 'deny' && policy !== null)
      throw new HttpError(400, "policy must be 'allow', 'deny' or null");
    const reqId = synced(req.params.reqId);
    const at = new Date().toISOString();
    db.prepare(
      `UPDATE requirement SET shared_data_policy = ?, shared_data_policy_at = ?, shared_data_policy_by = ?, updated_at = ? WHERE req_id = ?`,
    ).run(policy, policy ? at : null, policy ? user.userId : null, at, reqId);
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
       VALUES (?, 'shared-data.policy', ?, 'human', 'dashboard', ?, ?, NULL, ?, NULL, ?, NULL)`,
    ).run(at, user.displayName, reqId, reqId, policy ?? 'unset', user.userId);
    after(reqId, 'shared-data-policy');
    res.json({ policy, policyAt: policy ? at : null, policyBy: policy ? user.displayName : null });
  });

  app.post('/api/requirements/:reqId/cases/lock-scope', (req, res) => {
    const user = requirePermission(req, 'case.decide');
    const reqId = synced(req.params.reqId);
    lockScope(db, deps.root, user, reqId);
    after(reqId, 'scope-lock');
    res.json(casesView(db, deps.root, reqId));
  });

  app.post('/api/requirements/:reqId/cases/unlock-scope', (req, res) => {
    const user = requirePermission(req, 'case.decide');
    const reqId = synced(req.params.reqId);
    unlockScope(db, deps.root, user, reqId);
    after(reqId, 'scope-iterate');
    res.json(casesView(db, deps.root, reqId));
  });

  app.get('/api/requirements/:reqId/timeline', (req, res) => {
    res.json(timeline(db, deps.root, synced(req.params.reqId)));
  });
}
