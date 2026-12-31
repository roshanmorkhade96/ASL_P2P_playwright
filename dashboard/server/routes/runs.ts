import fs from 'node:fs';
import path from 'node:path';
import type { Express, Response } from 'express';
import type { LinkedTest, RunDetail, TestCaseSummary } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, pathId, q, qDate, qEnum, qInt } from '../http.ts';
import { CASE_ID } from '../repo/cases.ts';
import { analytics, artifactOf, artifactUrl, caseHistory, listRuns, resultDetail, runDetail } from '../runs/queries.ts';
import { reportFiles } from '../runs/reports.ts';
import { appUrlFor } from '../requirements/store.ts';
import { planRun, runnableCases, type StartRequest, type TestRunner } from '../runs/runner.ts';
import { assignBuilds, codeState } from '../builds/builds.ts';
import { assertExecutable, SUITE_ID } from '../suites/suites.ts';
import { runRuntime } from '../builds/intel.ts';

export interface RunRouteDeps {
  db: Db;
  root: string;
  runner: TestRunner;
  /** Where the reports server listens (server/reports-app.ts); undefined = reports are not served. */
  reportsPort?: number;
  /** Cases and the Playwright test list, as the rest of the dashboard sees them. */
  casesAndTests: () => Promise<{
    cases: TestCaseSummary[];
    tests: LinkedTest[];
    projects: string[];
    error: string | null;
  }>;
}

const TRIGGERS = ['local', 'dashboard', 'agent', 'ci'] as const;
const RESULT_STATUSES = ['passed', 'failed', 'broken', 'skipped', 'unknown', 'flaky'] as const;
/** Artifact files the dashboard serves, by extension. Anything else is refused. */
const ARTIFACT_TYPES: Record<string, { type: string; download: boolean }> = {
  '.png': { type: 'image/png', download: false },
  '.jpg': { type: 'image/jpeg', download: false },
  '.jpeg': { type: 'image/jpeg', download: false },
  '.webm': { type: 'video/webm', download: false },
  '.zip': { type: 'application/zip', download: true },
  '.md': { type: 'text/plain; charset=utf-8', download: false },
  '.txt': { type: 'text/plain; charset=utf-8', download: false },
};
const ARTIFACT_ROOTS = ['allure-results/', 'test-results/'];

export function runRoutes(app: Express, deps: RunRouteDeps) {
  const { db, root } = deps;
  const runIdParam = (v: unknown) => pathId(v, 'run ID');

  app.get('/api/test-runs', (req, res) => {
    try {
      assignBuilds(db, root); // runs imported from CI since the last read
    } catch {
      // not a git repository: builds keep what they have
    }
    res.json(
      listRuns(db, {
        trigger: qEnum(req, 'trigger', TRIGGERS) as (typeof TRIGGERS)[number] | undefined,
        from: qDate(req, 'from'),
        to: qDate(req, 'to', true),
        limit: qInt(req, 'limit', 100, 1, 500),
      }),
    );
  });

  app.get('/api/test-runs/:runId', (req, res) => {
    const runId = runIdParam(req.params.runId);
    const detail = runDetail(db, runId, {
      status: qEnum(req, 'status', RESULT_STATUSES),
      project: q(req, 'project', 60),
      q: q(req, 'q', 200),
    });
    if (!detail) throw new HttpError(404, 'run not found');
    const reports = reportFiles(root, listRuns(db, { limit: 500 }))
      .filter((f) => f.runId === runId)
      .map((f, i) => ({
        artifactId: -1 - i,
        kind: f.kind,
        name: f.name,
        location: f.location,
        available: f.available,
        url: f.url,
        sizeBytes: f.sizeBytes,
      }));
    const body: RunDetail = { ...detail, reports, runtime: runRuntime(db, runId) };
    res.json(body);
  });

  app.get('/api/test-runs/:runId/results/:resultId', (req, res) => {
    const runId = runIdParam(req.params.runId);
    const resultId = Number(req.params.resultId);
    if (!Number.isInteger(resultId) || resultId < 1) throw new HttpError(400, 'invalid result ID');
    const d = resultDetail(db, root, runId, resultId);
    if (!d) throw new HttpError(404, 'result not found');
    res.json(d);
  });

  app.get('/api/test-runs/:runId/artifacts/:artifactId', (req, res: Response) => {
    const runId = runIdParam(req.params.runId);
    const artifactId = Number(req.params.artifactId);
    if (!Number.isInteger(artifactId) || artifactId < 1) throw new HttpError(400, 'invalid artifact ID');
    const row = db
      .prepare('SELECT * FROM report_artifact WHERE report_artifact_id = ? AND run_id = ?')
      .get(artifactId, runId) as Record<string, unknown> | undefined;
    if (!row) throw new HttpError(404, 'artifact not found');
    const info = artifactOf(root, row, artifactUrl(runId, artifactId));
    const rel = path.posix.normalize(info.location);
    const type = ARTIFACT_TYPES[path.extname(rel).toLowerCase()];
    if (!ARTIFACT_ROOTS.some((r) => rel.startsWith(r)) || rel.includes('..') || !type)
      throw new HttpError(403, 'this artifact type is not served');
    const full = path.join(root, rel);
    let real: string;
    try {
      real = fs.realpathSync(full);
    } catch {
      throw new HttpError(410, 'the file is gone: the next test run removed it');
    }
    if (!ARTIFACT_ROOTS.some((r) => real.startsWith(path.join(root, r))))
      throw new HttpError(403, 'outside the result folders');
    res.setHeader('Content-Type', type.type);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
    if (type.download)
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(rel).replace(/"/g, '')}"`);
    fs.createReadStream(real).pipe(res);
  });

  app.get('/api/test-cases/:caseId/history', (req, res) => {
    const id = String(req.params.caseId);
    if (!CASE_ID.test(id)) throw new HttpError(400, 'invalid case ID');
    res.json(caseHistory(db, id, qInt(req, 'limit', 30, 1, 200)));
  });

  app.get('/api/reports', (_req, res) => {
    res.json(reportFiles(root, listRuns(db, { limit: 500 })));
  });

  app.get('/api/analytics/runs', (req, res) => {
    res.json(analytics(db, qInt(req, 'runs', 30, 1, 200)));
  });

  // --- run control -------------------------------------------------------------------------------------------------
  app.get(
    '/api/runner',
    asyncRoute(async (_req, res) => {
      const ct = await deps.casesAndTests();
      res.json({ ...deps.runner.state(), projects: ct.projects, testListError: ct.error });
    }),
  );

  app.get(
    '/api/runner/cases',
    asyncRoute(async (_req, res) => {
      const ct = await deps.casesAndTests();
      if (ct.error) throw new HttpError(503, `the test list is unavailable: ${ct.error}`);
      res.json(runnableCases(ct.cases));
    }),
  );

  app.post(
    '/api/runner/plan',
    asyncRoute(async (req, res) => {
      const ct = await deps.casesAndTests();
      if (ct.error) throw new HttpError(503, `the test list is unavailable: ${ct.error}`);
      const plan = planRun(req.body, ct.cases, ct.projects, ct.tests, (id) => appUrlFor(db, id));
      // v2 Phase 5: unreviewed code does not run once accounts exist; before that, say so in the preview.
      const gate = assertExecutable(db, root);
      if (gate.unreviewed.length)
        plan.warnings.unshift(
          `${gate.unreviewed.length} code file(s) under tests/ or src/ are not reviewed yet (Code Changes & Review). They run as they are.`,
        );
      res.json(plan);
    }),
  );

  app.post(
    '/api/runner/start',
    asyncRoute(async (req, res) => {
      const ct = await deps.casesAndTests();
      if (ct.error) throw new HttpError(503, `the test list is unavailable: ${ct.error}`);
      const plan = planRun(req.body, ct.cases, ct.projects, ct.tests, (id) => appUrlFor(db, id));
      assertExecutable(db, root);
      const suite = (req.body as { suiteId?: unknown }).suiteId;
      const suiteId = typeof suite === 'string' && SUITE_ID.test(suite) ? suite : null;
      const state = codeState(root);
      const info = await deps.runner.start(req.body as StartRequest, plan);
      // Who asked, and the code the run executes (its build), recorded with the run.
      db.prepare(
        `UPDATE dashboard_run SET requested_by_user_id = ?, code_state = ?, code_fingerprint = ?, changed_files_json = ?, suite_id = ?
         WHERE dashboard_run_id = ?`,
      ).run(
        req.user?.userId ?? null,
        state.state,
        state.fingerprint,
        state.files.length ? JSON.stringify(state.files) : null,
        suiteId,
        info.dashboardRunId,
      );
      res.status(202).json(info);
    }),
  );

  app.post('/api/runner/cancel', (_req, res) => {
    res.json(deps.runner.cancel());
  });

  // --- generated HTML reports: served by the reports server on its own port (a different origin) ---------------------
  // Links keep their /reports/... form; this sends the browser to the same host name on the reports port, so the
  // dashboard cookie (when DASHBOARD_TOKEN is set) still applies.
  app.get(/^\/reports\/(playwright|allure)(\/.*)?$/, (req, res) => {
    if (!deps.reportsPort) return res.status(404).json({ error: 'reports are not served' });
    const hostName = (req.headers.host ?? '127.0.0.1').replace(/:\d+$/, '');
    // Host was checked by hostGuard (this machine or DASHBOARD_HOST) and the path matched above: no open redirect.
    res.redirect(302, `http://${hostName}:${deps.reportsPort}${req.originalUrl}`);
  });
}
