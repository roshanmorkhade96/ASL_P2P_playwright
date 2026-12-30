// Phase 5 routes: git activity, change impact, GitHub, Jira and traceability.
// GETs are read-only. The two POSTs only read from GitHub / Jira (GET requests) and store what they read in the
// dashboard's own database; each is audited. No route writes to the repository.
import type { Express } from 'express';
import type {
  CiImportResult,
  ImpactSource,
  JiraReference,
  LinkedTest,
  RepoActivity,
  TestCaseSummary,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { CiAutoSync, CiLock } from '../ci/auto-sync.ts';
import { ciImportStatus, importCiRuns } from '../ci/import.ts';
import { githubStatus, syncGitHub, githubView } from '../external/github.ts';
import { JIRA_KEY, jiraConfigured, jiraIssues, jiraProject, jiraView, keysIn, syncJira } from '../external/jira.ts';
import { asyncRoute, HttpError, q, qEnum, qInt } from '../http.ts';
import { integrationRow } from '../integrations.ts';
import { impactReport } from '../impact/report.ts';
import { branchStatus, commitsWithFiles, localBranches, recentSubjects, SHA } from '../repo/changes.ts';
import { repoState } from '../repo/git.ts';
import { traceability } from '../trace/matrix.ts';

export interface ChangeRouteDeps {
  db: Db;
  root: string;
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
  cases: () => Promise<{
    cases: TestCaseSummary[];
    tests: LinkedTest[] | null;
    testsError: string | null;
    orphanTests: LinkedTest[];
  }>;
  audit: (action: string, subject: string | null, newState: string | null, detail: string | null) => void;
  /** Scheduled CI update (refresh + import); minutes null = off. The caller starts it. */
  ciAutoSync?: {
    minutes: number | null;
    audit: (action: string, subject: string | null, newState: string | null, detail: string | null) => void;
    onImported: (results: CiImportResult[]) => void;
  };
}

export function changeRoutes(app: Express, deps: ChangeRouteDeps): { ciAutoSync: CiAutoSync | null } {
  const { db, root, env } = deps;
  const keys = (text: string) => keysIn(env, text);

  /** Jira keys named in the repository, and where. Explicit workflow keys always; text matches need JIRA_PROJECT. */
  async function jiraReferences(): Promise<{ references: JiraReference[]; note: string | null }> {
    const refs = new Map<string, JiraReference>();
    const add = (key: string, kind: JiraReference['where'][number]['kind'], ref: string) => {
      if (!JIRA_KEY.test(key)) return;
      const r = refs.get(key) ?? { key, where: [] };
      if (!r.where.some((w) => w.kind === kind && w.ref === ref)) r.where.push({ kind, ref });
      refs.set(key, r);
    };
    for (const w of db
      .prepare('SELECT workflow_id, command, jira_issue_id FROM workflow WHERE jira_issue_id IS NOT NULL')
      .all() as { workflow_id: string; command: string | null; jira_issue_id: string }[])
      add(w.jira_issue_id.toUpperCase(), 'workflow', `${w.command ?? 'workflow'} ${w.workflow_id}`);
    if (!jiraProject(env))
      return {
        references: [...refs.values()],
        note: 'JIRA_PROJECT is not set, so Jira keys in case requirements, branches, commits and pull requests are not looked for (a key like P2P-12 looks the same as a case ID). Keys given to /new-requirement are listed.',
      };
    const { cases } = await deps.cases();
    for (const c of cases) for (const k of keys(c.requirement ?? '')) add(k, 'case-requirement', c.id);
    for (const b of await localBranches(root)) for (const k of keys(b)) add(k, 'branch', b);
    for (const c of await recentSubjects(root, 300)) for (const k of keys(c.subject)) add(k, 'commit', c.sha);
    for (const p of db.prepare('SELECT number, title, head_branch FROM pull_request').all() as {
      number: number;
      title: string | null;
      head_branch: string | null;
    }[])
      for (const k of keys(`${p.title ?? ''} ${p.head_branch ?? ''}`)) add(k, 'pull-request', `#${p.number}`);
    return { references: [...refs.values()].sort((a, b) => a.key.localeCompare(b.key)), note: null };
  }

  app.get(
    '/api/repo/activity',
    asyncRoute(async (req, res) => {
      const limit = qInt(req, 'limit', 40, 1, 200);
      const repo = await repoState(root);
      if (!repo.available) throw new HttpError(503, `git is not available: ${repo.error}`);
      const [branch, commits] = await Promise.all([
        branchStatus(root, repo.dirty.length),
        commitsWithFiles(root, limit, repo.remoteUrl),
      ]);
      const body: RepoActivity = { generatedAt: new Date().toISOString(), branch, commits };
      res.json(body);
    }),
  );

  app.get(
    '/api/impact',
    asyncRoute(async (req, res) => {
      const source = (qEnum(req, 'source', ['working', 'branch', 'commit', 'range']) ?? 'working') as ImpactSource;
      const sha = q(req, 'sha', 40);
      const to = q(req, 'to', 40);
      if ((source === 'commit' || source === 'range') && (!sha || !SHA.test(sha)))
        throw new HttpError(400, 'sha must be a commit hash (7-40 hex characters)');
      if (source === 'range' && (!to || !SHA.test(to)))
        throw new HttpError(400, 'to must be a commit hash (7-40 hex characters)');
      const repo = await repoState(root);
      if (!repo.available) throw new HttpError(503, `git is not available: ${repo.error}`);
      res.json(
        await impactReport(
          {
            root,
            db,
            remoteUrl: repo.remoteUrl,
            casesAndTests: async () => {
              const c = await deps.cases();
              return { cases: c.cases, tests: c.tests, testsError: c.testsError };
            },
          },
          source,
          sha,
          to,
        ),
      );
    }),
  );

  const githubDeps = async () => ({
    db,
    env,
    fetch: deps.fetch,
    remoteUrl: (await repoState(root)).remoteUrl,
    jiraKeysIn: keys,
  });

  app.get(
    '/api/github',
    asyncRoute(async (_req, res) => {
      res.json(githubView(await githubDeps()));
    }),
  );

  app.post(
    '/api/github/sync',
    asyncRoute(async (_req, res) => {
      const d = await githubDeps();
      const result = await syncGitHub(d);
      deps.audit('github.sync', 'github', result.ok ? 'ok' : 'error', result.message);
      res.status(result.ok ? 200 : 502).json({ ...result, view: githubView(d) });
    }),
  );

  // CI results: on request, and by the scheduled update. Downloads the report artifacts of finished workflow runs
  // (GET only) and records them. One import at a time (the lock is shared with the scheduled update).
  const ciLock = new CiLock();
  const ciConfigured = async () => {
    const st = githubStatus(await githubDeps());
    return { st, ok: st.configured && !!st.repo, reason: st.reason };
  };
  const auto = deps.ciAutoSync;
  const ciAutoSync =
    auto && auto.minutes
      ? new CiAutoSync({
          minutes: auto.minutes,
          configured: async () => {
            const { st, ok, reason } = await ciConfigured();
            return { ok, reason, repo: st.repo };
          },
          refresh: async () => syncGitHub(await githubDeps()),
          importBatch: async (limit) => {
            const { st } = await ciConfigured();
            return importCiRuns({ db, env, fetch: deps.fetch, repo: st.repo! }, limit);
          },
          lock: ciLock,
          audit: auto.audit,
          onImported: auto.onImported,
          log: (m) => console.log(m),
        })
      : null;
  const importStatus = (c: { ok: boolean; reason: string | null }) => ({
    ...ciImportStatus(db, c),
    autoSync: ciAutoSync?.info() ?? null,
    running: ciLock.busy,
  });
  app.get(
    '/api/ci/import',
    asyncRoute(async (_req, res) => {
      const { ok, reason } = await ciConfigured();
      res.json(importStatus({ ok, reason }));
    }),
  );
  app.post(
    '/api/ci/import',
    asyncRoute(async (req, res) => {
      const body = (req.body ?? {}) as { limit?: unknown };
      const limit = body.limit === undefined ? 5 : body.limit;
      if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 20)
        throw new HttpError(400, '"limit" must be 1-20');
      const { st, ok, reason } = await ciConfigured();
      if (!ok) throw new HttpError(409, reason ?? 'GitHub is not configured');
      if (ciLock.busy) throw new HttpError(409, 'An import is already running');
      ciLock.busy = true;
      try {
        const results = await importCiRuns({ db, env, fetch: deps.fetch, repo: st.repo! }, limit);
        const imported = results.filter((r) => r.outcome === 'imported');
        deps.audit(
          'ci.import',
          st.repo,
          results.some((r) => r.outcome === 'error') ? 'partial' : 'ok',
          results.length
            ? `${imported.length} of ${results.length} workflow run(s) imported (${imported.reduce((n, r) => n + r.results, 0)} results)`
            : 'nothing to import',
        );
        ciLock.busy = false;
        res.json({ results, status: importStatus({ ok, reason }) });
      } finally {
        ciLock.busy = false;
      }
    }),
  );

  app.get(
    '/api/jira',
    asyncRoute(async (_req, res) => {
      const { references, note } = await jiraReferences();
      res.json(jiraView({ db, env, fetch: deps.fetch }, references, note));
    }),
  );

  app.post(
    '/api/jira/sync',
    asyncRoute(async (_req, res) => {
      const { references, note } = await jiraReferences();
      const result = await syncJira(
        { db, env, fetch: deps.fetch },
        references.map((r) => r.key),
      );
      deps.audit('jira.sync', 'jira', result.ok ? 'ok' : 'error', result.message);
      res
        .status(result.ok ? 200 : 502)
        .json({ ...result, view: jiraView({ db, env, fetch: deps.fetch }, references, note) });
    }),
  );

  app.get(
    '/api/traceability',
    asyncRoute(async (_req, res) => {
      const c = await deps.cases();
      res.json(
        await traceability({
          root,
          db,
          cases: c.cases,
          testsListed: c.tests !== null,
          testsError: c.testsError,
          orphanTests: c.orphanTests,
          jiraProject: jiraProject(env),
          jiraIssues: jiraIssues(db),
          jiraConnected: jiraConfigured(env).configured && integrationRow(db, 'jira').lastResult === 'ok',
        }),
      );
    }),
  );

  return { ciAutoSync };
}
