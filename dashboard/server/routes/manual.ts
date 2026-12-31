// v2 Phase 6 API: manual validation. Reads are open (the automation result of an unsubmitted check is hidden from
// anyone who cannot assign); every change needs a signed-in person with the permission — there is no "open while no
// account exists" mode here, because each result must name the person who recorded it.
import fs from 'node:fs';
import type { Express, Request } from 'express';
import type { ManualOverview, ManualScopeKind, ManualScopeView } from '../../shared/types.ts';
import { requirePermission, userCount } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, q } from '../http.ts';
import { syncAll, syncRequirement } from '../lifecycle/sync.ts';
import {
  addEvidence,
  assignees,
  assignTask,
  authorizeException,
  cannotSample,
  combineReadiness,
  createSample,
  currentPolicy,
  evidenceFile,
  manualSide,
  policyView,
  preview,
  previousSamples,
  requirementBlockers,
  resolveTask,
  setPolicy,
  startTask,
  submitResult,
  taskDetail,
  tasksOf,
  type Viewer,
} from '../manual/manual.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { REQ_ID } from '../requirements/store.ts';
import { SUITE_ID, suiteDetail, TECHNICAL_NOTE } from '../suites/suites.ts';

export interface ManualRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<LoadedCases>;
  /** Cases affected by uncommitted and branch changes (change impact), or null with a note when unavailable. */
  changedCases: () => Promise<{ cases: Set<string> | null; note: string | null }>;
  notify?: (kind: string, reqId?: string) => void;
}

const viewerOf = (req: Request): Viewer & { perms: Set<string> } => ({
  user: req.user ?? null,
  canAssign: !!req.perms?.has('manual.assign'),
  perms: (req.perms as Set<string> | undefined) ?? new Set<string>(),
});

const taskIdOf = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'invalid task ID');
  return n;
};

export function manualRoutes(app: Express, deps: ManualRouteDeps) {
  const { db, root } = deps;

  const scopeOf = (kindV: unknown, idV: unknown): { kind: ManualScopeKind; id: string } => {
    if (kindV !== 'requirement' && kindV !== 'suite') throw new HttpError(400, 'kind must be requirement or suite');
    const id = typeof idV === 'string' ? (kindV === 'requirement' ? idV.toUpperCase() : idV) : '';
    if (kindV === 'requirement' && !REQ_ID.test(id)) throw new HttpError(400, 'invalid requirement ID');
    if (kindV === 'suite' && !SUITE_ID.test(id)) throw new HttpError(400, 'invalid suite ID');
    return { kind: kindV, id };
  };

  const titleOf = (loaded: LoadedCases, kind: ManualScopeKind, id: string) => {
    if (kind === 'requirement') {
      const r = db.prepare('SELECT title FROM requirement WHERE req_id = ?').get(id) as { title: string } | undefined;
      return r ? `${id} — ${r.title}` : id;
    }
    return loaded.inventory.cases.find((c) => c.feature === id)?.featureTitle ?? id;
  };

  const readiness = (loaded: LoadedCases, kind: ManualScopeKind, id: string, viewer: Viewer) => {
    const m = manualSide(db, loaded, kind, id, viewer);
    if (kind === 'requirement')
      return {
        m,
        r: combineReadiness([...requirementBlockers(db, id), ...m.blockers], m.exceptions, [TECHNICAL_NOTE]),
      };
    // A suite: the same release status as the Suite Control Center (approvals, code review, automation, manual).
    return { m, r: suiteDetail(db, root, loaded, id, viewer).releaseReadiness };
  };

  const after = (kind: string, reqId?: string) => {
    if (reqId) syncRequirement(db, root, reqId);
    deps.notify?.(kind, reqId);
  };
  const reqOfTask = (taskId: number) => {
    const r = db
      .prepare(
        `SELECT s.scope_kind, s.scope_id FROM manual_task t JOIN manual_sample s ON s.sample_id = t.sample_id WHERE t.task_id = ?`,
      )
      .get(taskId) as { scope_kind: string; scope_id: string } | undefined;
    return r?.scope_kind === 'requirement' ? r.scope_id : undefined;
  };

  // --- policy ---
  app.get('/api/manual/policy', (_req, res) => {
    res.json(policyView(db));
  });
  app.post('/api/manual/policy', (req, res) => {
    const user = requirePermission(req, 'manual.policy', db);
    const p = setPolicy(db, user, (req.body ?? {}) as Record<string, unknown>);
    deps.notify?.('manual-policy');
    res.json(p);
  });

  // --- overview: scopes with a sample, my tasks, open tasks ---
  app.get(
    '/api/manual',
    asyncRoute(async (req, res) => {
      for (const id of syncAll(db, root)) deps.notify?.('synced', id);
      const loaded = await deps.cases();
      const viewer = viewerOf(req);
      const scopes = (
        db
          .prepare(
            `SELECT DISTINCT scope_kind, scope_id FROM manual_sample WHERE status = 'open' ORDER BY scope_kind, scope_id`,
          )
          .all() as { scope_kind: ManualScopeKind; scope_id: string }[]
      ).map((s) => {
        const { m, r } = readiness(loaded, s.scope_kind, s.scope_id, viewer);
        return { ...m.summary, title: titleOf(loaded, s.scope_kind, s.scope_id), readiness: r };
      });
      const body: ManualOverview = {
        policy: currentPolicy(db),
        scopes,
        myTasks: viewer.user
          ? tasksOf(db, "s.status = 'open' AND t.assignee_user_id = ?", [viewer.user.userId], viewer)
          : [],
        openTasks: tasksOf(db, "s.status = 'open'", [], viewer),
        signedIn: !!viewer.user,
      };
      res.json(body);
    }),
  );

  // --- one scope ---
  app.get(
    '/api/manual/scope',
    asyncRoute(async (req, res) => {
      const { kind, id } = scopeOf(q(req, 'kind', 20), q(req, 'id', 200));
      if (kind === 'requirement') {
        if (!db.prepare('SELECT 1 FROM requirement WHERE req_id = ?').get(id))
          throw new HttpError(404, 'requirement not found');
        if (syncRequirement(db, root, id)) deps.notify?.('synced', id);
      }
      const loaded = await deps.cases();
      if (kind === 'suite' && !loaded.inventory.cases.some((c) => c.feature === id))
        throw new HttpError(404, 'suite not found');
      const viewer = viewerOf(req);
      const policy = currentPolicy(db);
      const { m, r } = readiness(loaded, kind, id, viewer);
      const body: ManualScopeView = {
        scopeKind: kind,
        scopeId: id,
        title: titleOf(loaded, kind, id),
        policy,
        preview: preview(
          db,
          loaded,
          kind,
          id,
          policy,
          policy.includeChanged ? await deps.changedCases() : { cases: null, note: null },
        ),
        sample: m.sample,
        previousSamples: previousSamples(db, kind, id, viewer),
        readiness: r,
        populationChanged: m.summary.populationChanged,
        cannotSample: cannotSample(db, loaded, kind, id),
        assignees: assignees(db),
        can: {
          sample: viewer.perms.has('manual.assign'),
          assign: viewer.perms.has('manual.assign'),
          resolve: viewer.perms.has('manual.resolve'),
          except: viewer.perms.has('release.exception'),
        },
      };
      res.json(body);
    }),
  );

  app.post(
    '/api/manual/samples',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'manual.assign', db);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const { kind, id } = scopeOf(b.scopeKind, b.scopeId);
      if (kind === 'requirement') syncRequirement(db, root, id);
      const loaded = await deps.cases();
      const changed = currentPolicy(db).includeChanged ? await deps.changedCases() : { cases: null, note: null };
      const sample = createSample(db, loaded, user, kind, id, b, changed);
      after('manual-sample', kind === 'requirement' ? id : undefined);
      res.json(sample);
    }),
  );

  // --- tasks ---
  app.get(
    '/api/manual/tasks/:taskId',
    asyncRoute(async (req, res) => {
      res.json(taskDetail(db, await deps.cases(), taskIdOf(req.params.taskId), viewerOf(req)));
    }),
  );

  app.post('/api/manual/tasks/:taskId/assign', (req, res) => {
    const user = requirePermission(req, 'manual.assign', db);
    const id = taskIdOf(req.params.taskId);
    const t = assignTask(db, user, id, (req.body ?? {}) as Record<string, unknown>);
    after('manual-assigned', reqOfTask(id));
    res.json(t);
  });

  app.post('/api/manual/tasks/:taskId/start', (req, res) => {
    const user = requirePermission(req, 'manual.execute', db);
    const id = taskIdOf(req.params.taskId);
    const t = startTask(db, user, id, viewerOf(req));
    after('manual-started', reqOfTask(id));
    res.json(t);
  });

  app.post(
    '/api/manual/tasks/:taskId/results',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'manual.execute', db);
      const id = taskIdOf(req.params.taskId);
      const t = submitResult(
        db,
        await deps.cases(),
        user,
        id,
        (req.body ?? {}) as Record<string, unknown>,
        viewerOf(req),
      );
      after('manual-result', reqOfTask(id));
      res.json(t);
    }),
  );

  app.post('/api/manual/tasks/:taskId/evidence', (req, res) => {
    const user = requirePermission(req, 'manual.execute', db);
    const id = taskIdOf(req.params.taskId);
    const e = addEvidence(db, root, user, id, (req.body ?? {}) as Record<string, unknown>);
    deps.notify?.('manual-evidence');
    res.json({ evidenceId: e.evidenceId });
  });

  app.post('/api/manual/tasks/:taskId/resolve', (req, res) => {
    const user = requirePermission(req, 'manual.resolve', db);
    const id = taskIdOf(req.params.taskId);
    const t = resolveTask(db, user, id, (req.body ?? {}) as Record<string, unknown>);
    after('manual-resolved', reqOfTask(id));
    res.json(t);
  });

  app.post('/api/manual/tasks/:taskId/exception', (req, res) => {
    const user = requirePermission(req, 'release.exception', db);
    const id = taskIdOf(req.params.taskId);
    const t = authorizeException(db, user, id, (req.body ?? {}) as Record<string, unknown>);
    after('release-exception', reqOfTask(id));
    res.json(t);
  });

  /** Evidence as a download only; once accounts exist, only signed-in people may fetch it. */
  app.get('/api/manual/evidence/:evidenceId', (req, res) => {
    if (userCount(db) > 0 && !req.user) throw new HttpError(401, 'Sign in first.');
    const n = Number(req.params.evidenceId);
    if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'invalid evidence ID');
    const f = evidenceFile(db, root, n);
    if (!f) throw new HttpError(404, 'evidence not found');
    res.setHeader('Content-Type', f.mediaType);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.attachment(f.name);
    fs.createReadStream(f.file).pipe(res);
  });
}
