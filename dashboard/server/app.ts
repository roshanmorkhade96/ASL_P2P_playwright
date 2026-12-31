import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Overview, TestCaseDetail, TestCaseSummary } from '../shared/types.ts';
import { isLoopback, type DashboardConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { checkIntegration, integrationRow, listIntegrations, redact, type IntegrationContext } from './integrations.ts';
import { caseMetrics } from './metrics/cases.ts';
import { CASE_ID, loadCases, type LoadedCases } from './repo/cases.ts';
import { lastCommitPerFile, recentCommits, repoHead, repoState, sharedRepoState, type RepoState } from './repo/git.ts';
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
import { requirementRoutes } from './routes/requirements.ts';
import { pullRequestRoutes } from './routes/pull_requests.ts';
import { attachUser, currentUser, guardAction, SignIn } from './auth/users.ts';
import { governanceRoutes } from './routes/governance.ts';
import { fetchIssueText, jiraConfigured } from './external/jira.ts';
import { syncAll } from './lifecycle/sync.ts';
import { automationRoutes } from './routes/automation.ts';
import { suiteRoutes } from './routes/suites.ts';
import { manualRoutes } from './routes/manual.ts';
import { releaseRoutes } from './routes/release.ts';
import { intelRoutes } from './routes/intel.ts';
import { impactReport } from './impact/report.ts';
import { assignBuilds } from './builds/builds.ts';
import { QualityRunner, type QualityDeps } from './automation/quality.ts';
import { intelligenceRoutes } from './routes/intelligence.ts';
import { defaultSenders, scanNotifications, type NotificationSenders } from './notifications/notifications.ts';
import { AgentRunManager, type AgentManagerDeps } from './agent-runs/manager.ts';
import { agentRunRoutes } from './routes/agent-runs.ts';
import { ciAutoSyncMinutes } from './ci/auto-sync.ts';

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
  /** Tests only: replace the Claude Code CLI the agent runs use. */
  agentCommand?: AgentManagerDeps['command'];
  /** Tests only: replace the commands the quality checks run. */
  qualityExec?: QualityDeps['exec'];
  /** Tests only: replace the gh CLI runner that opens pull requests. */
  gh?: import('./pr/github.ts').GhRunner;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  /** Notification channel senders; default: from SMTP_* and TEAMS_WEBHOOK_URL. Tests pass fakes. */
  notificationSenders?: NotificationSenders;
  /** Scan for notifications on live events and every few minutes (the server does; tests call scans directly). */
  notificationScan?: boolean;
  /** Refresh GitHub and import CI results at start and every hour (the server does unless DASHBOARD_CI_SYNC=off; tests don't). */
  ciAutoSync?: boolean;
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
  // Requirement uploads carry the document (up to 10 MB, base64); every other request stays small.
  app.use('/api/requirements', express.json({ limit: '15mb' }));
  // Manual-validation evidence (up to 10 MB, base64).
  app.use(/^\/api\/manual\/tasks\/\d+\/evidence$/, express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use(writeGuard);
  const signIn = new SignIn(db);
  app.use(attachUser(signIn, db));

  // v1 actions: once accounts exist they need a signed-in person with the permission (server/auth/permissions.ts).
  app.post('/api/runner/start', guardAction(db, 'runs.start'));
  app.post('/api/runner/cancel', guardAction(db, 'runs.start'));
  app.post('/api/ci/import', guardAction(db, 'ci.import'));
  app.post(['/api/github/sync', '/api/jira/sync', '/api/integrations/:id/check'], guardAction(db, 'integrations.sync'));

  /** v1 audit records: the signed-in person when there is one, otherwise "dashboard-user" as before accounts existed. */
  const audit = (action: string, subject: string | null, newState: string | null, detail: string | null) => {
    const user = currentUser.getStore() ?? null;
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, new_state, detail, actor_user_id)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?)`,
    ).run(
      new Date().toISOString(),
      action,
      user?.displayName ?? 'dashboard-user',
      subject,
      newState,
      detail,
      user?.userId ?? null,
    );
  };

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
  const runEvents = new EventEmitter<{
    runs: [{ kind: string; at: string; id: string }];
    lifecycle: [{ kind: string; at: string; reqId: string }];
    manual: [{ kind: string; at: string }];
    notifications: [{ kind: string; at: string; created: number }];
    agents: [{ kind: string; at: string; id: string; reqId: string }];
  }>();
  // New agent events can move a requirement's lifecycle (a plan or cases written, a run finished).
  deps.collector.on('update', () => {
    const at = new Date().toISOString();
    for (const reqId of syncAll(db, root)) runEvents.emit('lifecycle', { kind: 'synced', at, reqId });
  });
  // Attach recorded runs to their builds (Phase 5): at start, and whenever a run is recorded.
  try {
    assignBuilds(db, root);
  } catch {
    // not a git repository, or a locked database: the next read retries
  }
  deps.ingestor.on('update', (u) => {
    try {
      assignBuilds(db, root);
    } catch {
      // retried on the next read
    }
    for (const reqId of syncAll(db, root)) runEvents.emit('lifecycle', { kind: 'run-recorded', at: u.at, reqId });
    runEvents.emit('runs', { kind: 'run-recorded', at: u.at, id: u.runId });
  });
  runner.on('update', (u) =>
    runEvents.emit('runs', { kind: `dashboard-run-${u.status}`, at: u.at, id: u.dashboardRunId }),
  );

  // Agent Execution Manager: fixed agent commands in Claude Code, started by a signed-in person.
  const agentRuns = new AgentRunManager({
    db,
    root,
    env,
    enabled: isLoopback(config.host) && env.DASHBOARD_AGENTS !== 'off',
    disabledReason: !isLoopback(config.host)
      ? 'Agent runs are only possible when the dashboard listens on this machine (DASHBOARD_HOST is not a loopback address).'
      : env.DASHBOARD_AGENTS === 'off'
        ? 'Turned off with DASHBOARD_AGENTS=off.'
        : null,
    audit,
    command: deps.agentCommand,
  });
  const agentRunsSeen = new Set<string>();
  agentRuns.on('update', (u) => {
    runEvents.emit('agents', { kind: `agent-run-${u.status}`, at: u.at, id: u.agentRunId, reqId: u.reqId });
    // A run started or ended: the lifecycle moves by the same rules as for runs started in Claude Code.
    if (u.status !== 'running' || !agentRunsSeen.has(u.agentRunId)) {
      agentRunsSeen.add(u.agentRunId);
      for (const reqId of syncAll(db, root)) runEvents.emit('lifecycle', { kind: 'agent-run', at: u.at, reqId });
      runEvents.emit('lifecycle', { kind: 'agent-run', at: u.at, reqId: u.reqId });
    }
  });
  agentRunRoutes(app, {
    db,
    root,
    manager: agentRuns,
    notify: (reqId, kind) => {
      const at = new Date().toISOString();
      runEvents.emit('agents', { kind, at, id: '', reqId });
      runEvents.emit('lifecycle', { kind, at, reqId });
    },
  });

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

  const { ciAutoSync } = changeRoutes(app, {
    db,
    root,
    env,
    fetch: deps.fetchImpl ?? fetch,
    audit,
    ciAutoSync: {
      minutes: deps.ciAutoSync ? ciAutoSyncMinutes(env) : null,
      audit: (action, subject, newState, detail) =>
        db
          .prepare(
            `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, new_state, detail)
             VALUES (?, ?, 'System (scheduled)', 'system', 'dashboard', ?, ?, ?)`,
          )
          .run(new Date().toISOString(), action, subject, newState, detail),
      onImported: (results) => {
        try {
          assignBuilds(db, root);
        } catch {
          // retried on the next read
        }
        const at = new Date().toISOString();
        for (const reqId of syncAll(db, root)) runEvents.emit('lifecycle', { kind: 'run-recorded', at, reqId });
        for (const r of results)
          if (r.outcome === 'imported') runEvents.emit('runs', { kind: 'ci-imported', at, id: r.runId });
      },
    },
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

  ciAutoSync?.start();

  requirementRoutes(app, {
    db,
    root,
    signIn,
    jiraText: (key) => fetchIssueText({ env, fetch: deps.fetchImpl ?? fetch }, key),
    notify: (reqId, kind) => runEvents.emit('lifecycle', { kind, at: new Date().toISOString(), reqId }),
  });

  governanceRoutes(app, {
    db,
    root,
    notify: (reqId, kind) => runEvents.emit('lifecycle', { kind, at: new Date().toISOString(), reqId }),
  });

  pullRequestRoutes(app, { db, root, gh: deps.gh });

  // Phase 4: quality checks run one at a time in the background; a finished run can complete a lifecycle stage.
  const quality = new QualityRunner({ db, root, env, listTests: () => deps.lister.get(), exec: deps.qualityExec });
  quality.on('update', (u) => {
    runEvents.emit('runs', { kind: `quality-${u.status}`, at: u.at, id: String(u.runId) });
    if (u.status !== 'running')
      for (const reqId of syncAll(db, root)) runEvents.emit('lifecycle', { kind: 'quality', at: u.at, reqId });
  });
  automationRoutes(app, {
    db,
    root,
    quality,
    listTests: () => deps.lister.get(),
    headSha: async () => (await repoState(root)).headSha,
    notify: (reqId, kind) => runEvents.emit('lifecycle', { kind, at: new Date().toISOString(), reqId }),
  });

  intelRoutes(app, { db, root, cases: testsAndCases });
  suiteRoutes(app, { db, root, cases: testsAndCases });

  // Phase 6: manual validation. "Affected by changed files" uses the change-impact analysis of uncommitted changes and
  // of this branch's commits since it left the default branch; framework-wide reach is not counted (it touches all).
  manualRoutes(app, {
    db,
    root,
    cases: testsAndCases,
    changedCases: async () => {
      const loaded = await testsAndCases();
      let tests: Awaited<ReturnType<TestLister['get']>>['tests'] | null = null;
      try {
        tests = (await deps.lister.get()).tests;
      } catch {
        tests = null;
      }
      const impactDeps = {
        root,
        db,
        remoteUrl: null,
        casesAndTests: async () => ({ cases: loaded.inventory.cases, tests, testsError: loaded.inventory.testsError }),
      };
      const out = new Set<string>();
      const failed: string[] = [];
      for (const source of ['working', 'branch'] as const) {
        try {
          for (const c of (await impactReport(impactDeps, source)).cases)
            if (c.level !== 'framework-wide') out.add(c.id);
        } catch (err) {
          failed.push(
            `${source === 'working' ? 'uncommitted changes' : 'branch changes'} (${(err as Error).message.split('\n')[0].slice(0, 120)})`,
          );
        }
      }
      return {
        cases: failed.length === 2 ? null : out,
        note: failed.length ? `Change impact could not read ${failed.join(' and ')}.` : null,
      };
    },
    notify: (kind, reqId) => {
      const at = new Date().toISOString();
      runEvents.emit('manual', { kind, at });
      if (reqId) runEvents.emit('lifecycle', { kind, at, reqId });
    },
  });

  releaseRoutes(app, {
    db,
    root,
    cases: testsAndCases,
    notify: (kind, reqId) => {
      const at = new Date().toISOString();
      runEvents.emit('manual', { kind, at });
      if (reqId) runEvents.emit('lifecycle', { kind, at, reqId });
    },
  });

  // Notifications (Phase 9): scanned after anything changes (debounced) and every 5 minutes (overdue manual tasks).
  const senders =
    deps.notificationSenders ??
    defaultSenders(root, env, `http://${config.host === '::1' ? '[::1]' : config.host}:${config.port}`);
  let scanning = false;
  let scanAgain = false;
  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  const scanNow = async () => {
    if (scanning) {
      scanAgain = true;
      return;
    }
    scanning = true;
    try {
      const loaded = await testsAndCases();
      const critical = new Set(
        loaded.inventory.cases
          .filter((c) => /^critical/i.test(loaded.details.get(c.id)?.fields.Criticality?.trim() ?? ''))
          .map((c) => c.id),
      );
      const r = await scanNotifications(db, critical, senders, env);
      if (r.created)
        runEvents.emit('notifications', { kind: 'created', at: new Date().toISOString(), created: r.created });
    } catch (err) {
      console.warn(`[dashboard] notification scan: ${redact((err as Error).message.split('\n')[0], env)}`);
    } finally {
      scanning = false;
      if (scanAgain) {
        scanAgain = false;
        scheduleScan();
      }
    }
  };
  const scheduleScan = () => {
    if (!deps.notificationScan) return;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => void scanNow(), 1500);
    scanTimer.unref();
  };
  if (deps.notificationScan) {
    runEvents.on('lifecycle', scheduleScan);
    runEvents.on('runs', scheduleScan);
    runEvents.on('manual', scheduleScan);
    setInterval(scheduleScan, 5 * 60_000).unref();
    scheduleScan();
  }

  intelligenceRoutes(app, {
    db,
    root,
    cases: testsAndCases,
    senders,
    jiraConnected: () => jiraConfigured(env).configured && integrationRow(db, 'jira').lastResult === 'ok',
    notify: (kind) => {
      const at = new Date().toISOString();
      runEvents.emit('manual', { kind, at });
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
      const [repo, loaded] = await Promise.all([sharedRepoState(root), testsAndCases()]);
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
      const [loaded, repo] = await Promise.all([testsAndCases(), sharedRepoState(root)]);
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
      res.json(listIntegrations(await integrationContext(await sharedRepoState(root))));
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
      let head: Awaited<ReturnType<typeof repoHead>>;
      try {
        head = await repoHead(root);
      } catch (err) {
        throw new HttpError(503, `git is not available: ${(err as Error).message.split('\n')[0]}`);
      }
      res.json({ branch: head.branch, commits: await recentCommits(root, limit, head.remoteUrl) });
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
    // Hashed assets may be cached; index.html must be revalidated so a rebuild shows at once.
    app.use(
      express.static(deps.webDist, {
        index: 'index.html',
        maxAge: '1h',
        setHeaders: (res, file) => {
          if (path.basename(file) === 'index.html') res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    // Body-parser errors (too large, bad JSON) carry their own 4xx status and a safe message.
    const parser = err as { status?: unknown; expose?: unknown; type?: unknown };
    if (parser.expose === true && typeof parser.status === 'number' && parser.status >= 400 && parser.status < 500)
      return res.status(parser.status).json({
        error: parser.type === 'entity.too.large' ? 'The request is too large.' : 'The request body is not valid JSON.',
      });
    const message = redact(err instanceof Error ? err.message.split('\n')[0] : String(err), env);
    console.error(`[dashboard] ${message}`);
    res.status(500).json({ error: 'Internal error', detail: message.slice(0, 300) });
  });

  return app;
}
