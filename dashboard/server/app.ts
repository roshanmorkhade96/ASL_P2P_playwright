import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Overview, TestCaseDetail, TestCaseSummary } from '../shared/types.ts';
import { isLoopback, type DashboardConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { checkIntegration, listIntegrations, redact, type IntegrationContext } from './integrations.ts';
import { caseMetrics } from './metrics/cases.ts';
import { CASE_ID, loadCases, type LoadedCases } from './repo/cases.ts';
import { lastCommitPerFile, recentCommits, repoState, type RepoState } from './repo/git.ts';
import type { TestLister } from './repo/test-list.ts';
import { hostGuard, resolveReadable, securityHeaders, tokenGuard, writeGuard } from './security.ts';
import type { EventCollector } from './agents/collector.ts';
import { agentMetrics, collectorStatus } from './agents/queries.ts';
import { agentRoutes } from './routes/agents.ts';
import { asyncRoute, HttpError, q } from './http.ts';
import type { RunIngestor } from './runs/ingest.ts';
import { byProject, listRuns, runDetail } from './runs/queries.ts';
import { TestRunner, type RunnerDeps } from './runs/runner.ts';
import { runRoutes } from './routes/runs.ts';
import { changeRoutes } from './routes/changes.ts';
import { insightRoutes } from './routes/insights.ts';

export interface AppDeps {
  config: DashboardConfig;
  db: Db;
  migration: string | null;
  lister: Pick<TestLister, 'get' | 'lastError'>;
  /** Agent event collector (reads .dashboard/events). */
  collector: EventCollector;
  /** Snapshots allure-results/ into run history. */
  ingestor: RunIngestor;
  /** Tests only: replace the Playwright command and spawn. */
  runnerCommand?: RunnerDeps['command'];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  /** Built web app to serve; omitted in tests and in dev (Vite serves it). */
  webDist?: string | null;
}

export function createApp(deps: AppDeps) {
  const { config, db } = deps;
  const env = deps.env ?? process.env;
  const root = config.repoRoot;
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(securityHeaders);
  app.use(hostGuard(config.host));
  app.use(tokenGuard(config.token));
  app.use(express.json({ limit: '64kb' }));
  app.use(writeGuard);

  const audit = (action: string, subject: string | null, newState: string | null, detail: string | null) =>
    db
      .prepare(
        `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, new_state, detail)
         VALUES (?, ?, 'dashboard-user', 'human', 'dashboard', ?, ?, ?)`,
      )
      .run(new Date().toISOString(), action, subject, newState, detail);

  const collectorStatusNow = () =>
    collectorStatus(db, root, deps.collector.spoolDir, deps.collector.lastIngestAt, deps.collector.lastError);

  async function testsAndCases(): Promise<LoadedCases> {
    let tests: { list: Awaited<ReturnType<TestLister['get']>>['tests']; listedAt: string } | null = null;
    let error: string | null = null;
    try {
      const t = await deps.lister.get();
      tests = { list: t.tests, listedAt: t.listedAt };
    } catch (err) {
      error = redact((err as Error).message.split('\n')[0].slice(0, 300), env);
    }
    return loadCases(root, tests, error);
  }

  async function integrationContext(repo: RepoState): Promise<IntegrationContext> {
    let version: string | null = null;
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(root, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8'),
      ) as { version: string };
      version = pkg.version;
    } catch {
      version = null;
    }
    let projects: string[] | null = null;
    let error: string | null = null;
    try {
      projects = (await deps.lister.get()).projects;
    } catch (err) {
      error = redact((err as Error).message.split('\n')[0].slice(0, 200), env);
    }
    return {
      root,
      db,
      env,
      repo,
      playwright: { version, projects, error },
      migration: deps.migration,
      collector: collectorStatusNow(),
      fetch: deps.fetchImpl ?? fetch,
    };
  }

  const runner = new TestRunner({
    db,
    root,
    ingestor: deps.ingestor,
    env,
    enabled: isLoopback(config.host) && env.DASHBOARD_RUNS !== 'off',
    disabledReason: !isLoopback(config.host)
      ? 'Running tests is only possible when the dashboard listens on this machine (DASHBOARD_HOST is not a loopback address).'
      : env.DASHBOARD_RUNS === 'off'
        ? 'Turned off with DASHBOARD_RUNS=off.'
        : null,
    git: async () => {
      const r = await repoState(root);
      return { branch: r.branch, headSha: r.headSha };
    },
    audit,
    command: deps.runnerCommand,
  });
  /** Live "runs" events: a run was recorded, or a dashboard run changed state. */
  const runEvents = new EventEmitter<{ runs: [{ kind: string; at: string; id: string }] }>();
  deps.ingestor.on('update', (u) => runEvents.emit('runs', { kind: 'run-recorded', at: u.at, id: u.runId }));
  runner.on('update', (u) =>
    runEvents.emit('runs', { kind: `dashboard-run-${u.status}`, at: u.at, id: u.dashboardRunId }),
  );

  agentRoutes(app, { db, root, collector: deps.collector, collectorStatus: collectorStatusNow, runEvents });
  runRoutes(app, {
    db,
    root,
    runner,
    reportsPort: config.reportsPort,
    casesAndTests: async () => {
      const loaded = await testsAndCases();
      let tests: Awaited<ReturnType<TestLister['get']>> | null = null;
      try {
        tests = await deps.lister.get();
      } catch {
        tests = null;
      }
      return {
        cases: loaded.inventory.cases,
        tests: tests?.tests ?? [],
        projects: tests?.projects ?? [],
        error: loaded.inventory.testsError,
      };
    },
  });

  changeRoutes(app, {
    db,
    root,
    env,
    fetch: deps.fetchImpl ?? fetch,
    audit,
    cases: async () => {
      const loaded = await testsAndCases();
      let tests: Awaited<ReturnType<TestLister['get']>>['tests'] | null = null;
      try {
        tests = (await deps.lister.get()).tests;
      } catch {
        tests = null;
      }
      return {
        cases: loaded.inventory.cases,
        tests,
        testsError: loaded.inventory.testsError,
        orphanTests: loaded.inventory.orphanTests,
      };
    },
  });

  insightRoutes(app, {
    db,
    root,
    cases: async () => (await testsAndCases()).inventory.cases,
    hookInstalled: () => collectorStatusNow().hookInstalled,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, schema: deps.migration, time: new Date().toISOString() });
  });

  app.get(
    '/api/overview',
    asyncRoute(async (_req, res) => {
      const [repo, loaded] = await Promise.all([repoState(root), testsAndCases()]);
      const inv = loaded.inventory;
      const commits = repo.available ? await recentCommits(root, 8, repo.remoteUrl).catch(() => []) : [];
      const latest = listRuns(db, { limit: 1 })[0] ?? null;
      const allureDir = path.join(root, 'allure-results');
      const rawResults = fs.existsSync(allureDir)
        ? fs.readdirSync(allureDir).filter((f) => f.endsWith('-result.json')).length
        : 0;
      const body: Overview = {
        generatedAt: new Date().toISOString(),
        repo: {
          branch: repo.branch,
          headSha: repo.headSha,
          dirtyFiles: repo.dirty.length,
          remoteUrl: repo.remoteUrl,
        },
        cases: caseMetrics(inv.cases, inv.testsError === null),
        caseProblems: inv.problems,
        pendingCaseChanges: repo.dirty.filter((f) => f.startsWith('test-cases/')),
        latestRun: latest
          ? {
              ...latest,
              byProject: byProject(db, latest.runId),
              failedResults: (runDetail(db, latest.runId)?.results ?? []).filter(
                (r) => r.status === 'failed' || r.status === 'broken',
              ),
            }
          : null,
        runsRecorded: (db.prepare('SELECT COUNT(*) AS n FROM test_run').get() as { n: number }).n,
        rawResultFiles: rawResults,
        agents: agentMetrics(db),
        agentCollector: collectorStatusNow(),
        integrations: listIntegrations(await integrationContext(repo)),
        recentCommits: commits,
      };
      res.json(body);
    }),
  );

  app.get(
    '/api/test-cases',
    asyncRoute(async (req, res) => {
      const filters = {
        q: q(req, 'q')?.toLowerCase(),
        status: q(req, 'status'),
        priority: q(req, 'priority'),
        feature: q(req, 'feature', 200),
        requirement: q(req, 'requirement'),
        automation: q(req, 'automation'),
      };
      const { inventory } = await testsAndCases();
      const match = (c: TestCaseSummary) =>
        (!filters.q || c.id.toLowerCase().includes(filters.q) || c.title.toLowerCase().includes(filters.q)) &&
        (!filters.status || (c.status ?? 'Unknown') === filters.status) &&
        (!filters.priority || (c.priority ?? '(none)') === filters.priority) &&
        (!filters.feature || c.feature === filters.feature) &&
        (!filters.requirement || (c.requirement ?? '(none)') === filters.requirement) &&
        (!filters.automation || c.automationState === filters.automation);
      res.json({ ...inventory, total: inventory.cases.length, cases: inventory.cases.filter(match) });
    }),
  );

  app.get(
    '/api/test-cases/:caseId',
    asyncRoute(async (req, res) => {
      const id = String(req.params.caseId);
      if (!CASE_ID.test(id)) throw new HttpError(400, 'invalid case ID');
      const [loaded, repo] = await Promise.all([testsAndCases(), repoState(root)]);
      const base = loaded.details.get(id);
      if (!base) throw new HttpError(404, `case ${id} not found`);
      const commits = repo.available
        ? await lastCommitPerFile(root, 'test-cases', repo.remoteUrl).catch(() => new Map())
        : new Map();
      const branch = repo.branch && repo.branch !== 'HEAD' ? repo.branch : repo.headSha;
      const detail: TestCaseDetail = {
        ...base,
        fileLastCommit: commits.get(base.file) ?? null,
        fileUncommitted: repo.dirty.includes(base.file),
        sourceUrl: repo.remoteUrl && branch ? `${repo.remoteUrl}/blob/${branch}/${base.file}#L${base.line}` : null,
      };
      res.json(detail);
    }),
  );

  app.get(
    '/api/integrations',
    asyncRoute(async (_req, res) => {
      res.json(listIntegrations(await integrationContext(await repoState(root))));
    }),
  );

  app.post(
    '/api/integrations/:id/check',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!/^[a-z-]{2,40}$/.test(id)) throw new HttpError(400, 'invalid integration id');
      const ctx = await integrationContext(await repoState(root));
      const result = await checkIntegration(ctx, id);
      if (!result) throw new HttpError(404, `no connection check for "${id}"`);
      audit('integration.check', id, result.ok ? 'ok' : 'error', result.message);
      res.json({ ...result, integration: listIntegrations(ctx).find((i) => i.id === id) });
    }),
  );

  app.get(
    '/api/repo/commits',
    asyncRoute(async (req, res) => {
      const limit = Number(q(req, 'limit') ?? 30);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, 'limit must be 1-200');
      const repo = await repoState(root);
      if (!repo.available) throw new HttpError(503, `git is not available: ${repo.error}`);
      res.json({ branch: repo.branch, commits: await recentCommits(root, limit, repo.remoteUrl) });
    }),
  );

  app.get(
    '/api/repo/file',
    asyncRoute(async (req, res) => {
      const r = resolveReadable(root, req.query.path);
      if ('error' in r) throw new HttpError(r.status, r.error);
      res.json({ path: r.rel, content: fs.readFileSync(r.file, 'utf8') });
    }),
  );

  app.get('/api/audit', (req, res) => {
    const limit = Number(q(req, 'limit') ?? 100);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new HttpError(400, 'limit must be 1-500');
    res.json(db.prepare('SELECT * FROM audit_event ORDER BY audit_id DESC LIMIT ?').all(limit));
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  if (deps.webDist && fs.existsSync(path.join(deps.webDist, 'index.html'))) {
    app.use(express.static(deps.webDist, { index: 'index.html', maxAge: '1h' }));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    const message = redact(err instanceof Error ? err.message.split('\n')[0] : String(err), env);
    console.error(`[dashboard] ${message}`);
    res.status(500).json({ error: 'Internal error', detail: message.slice(0, 300) });
  });

  return app;
}
