// v2 Phase 7: build and CI intelligence. Build comparison (two builds, test by test and feature by feature, with
// warnings when the datasets do not match), the last 10 build trends, the latest CI / scheduled / manual workflow runs
// with cron tracking from the workflow files, and the browser and environment matrix from the runtime the framework
// recorded. Everything is read from the recorded runs, the GitHub Refresh cache and the repository; nothing is
// estimated. Missing values stay null (shown as "Unknown").
import fs from 'node:fs';
import path from 'node:path';
import type {
  BuildComparison,
  BuildRef,
  BuildTotals,
  BuildTrends,
  CiOverview,
  CiRunCard,
  CronSchedule,
  EnvironmentRow,
  EnvironmentsView,
  FeatureComparison,
  RunRuntime,
  TestChange,
  TestComparison,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { assignBuilds, BUILD_ID, EXEC_SELECT, execFromRow, fillAppVersions, triggerOf } from './builds.ts';

// --- runtime -----------------------------------------------------------------------------------------------------------
interface RuntimeRow {
  run_id: string;
  project: string;
  browser_name: string | null;
  browser_version: string | null;
  channel: string | null;
  playwright_version: string | null;
  node_version: string | null;
  os: string | null;
  viewport: string | null;
  is_mobile: number | null;
  environment: string | null;
  base_url: string | null;
  app_version: string | null;
  captured_at: string | null;
}

const runtimeFromRow = (r: RuntimeRow): RunRuntime => ({
  project: r.project,
  browserName: r.browser_name,
  browserVersion: r.browser_version,
  channel: r.channel,
  playwrightVersion: r.playwright_version,
  nodeVersion: r.node_version,
  os: r.os,
  viewport: r.viewport,
  isMobile: r.is_mobile === null ? null : !!r.is_mobile,
  environment: r.environment,
  baseUrl: r.base_url,
  appVersion: r.app_version,
  capturedAt: r.captured_at,
});

export function runRuntime(db: Db, runId: string): RunRuntime[] {
  return (
    db.prepare('SELECT * FROM run_runtime WHERE run_id = ? ORDER BY project').all(runId) as unknown as RuntimeRow[]
  ).map(runtimeFromRow);
}

// --- build results -------------------------------------------------------------------------------------------------
type Norm = 'passed' | 'failed' | 'skipped';
const norm = (s: string): Norm => (s === 'passed' ? 'passed' : s === 'failed' || s === 'broken' ? 'failed' : 'skipped');

interface BuildRow {
  build_id: string;
  build_no: number;
  commit_sha: string;
  code_state: 'committed' | 'uncommitted';
  branch: string | null;
  commit_subject: string | null;
}

function buildRow(db: Db, buildId: string): BuildRow {
  if (!BUILD_ID.test(buildId)) throw new HttpError(400, 'invalid build ID');
  const b = db.prepare('SELECT * FROM build WHERE build_id = ?').get(buildId) as BuildRow | undefined;
  if (!b) throw new HttpError(404, `build ${buildId.slice(0, 12)} not found`);
  return b;
}

interface BuildData {
  ref: BuildRef;
  totals: BuildTotals;
  /** title|project → latest result in the build. */
  results: Map<string, { title: string; project: string; caseId: string | null; spec: string | null; status: Norm }>;
  environments: string[];
  incomplete: boolean;
}

function buildData(db: Db, b: BuildRow): BuildData {
  const runs = db
    .prepare(
      'SELECT run_id, started_at, duration_ms, status, environment, base_url FROM test_run WHERE build_id = ? ORDER BY started_at DESC',
    )
    .all(b.build_id) as {
    run_id: string;
    started_at: string | null;
    duration_ms: number | null;
    status: string | null;
    environment: string | null;
    base_url: string | null;
  }[];
  const results: BuildData['results'] = new Map();
  for (const t of db
    .prepare(
      `SELECT t.title, t.project, t.case_id, t.spec_file, t.status FROM test_result t JOIN test_run r ON r.run_id = t.run_id
       WHERE r.build_id = ? ORDER BY r.started_at DESC, t.result_id`,
    )
    .all(b.build_id) as {
    title: string;
    project: string;
    case_id: string | null;
    spec_file: string | null;
    status: string;
  }[]) {
    const key = `${t.title}|${t.project}`;
    if (!results.has(key))
      results.set(key, {
        title: t.title,
        project: t.project,
        caseId: t.case_id,
        spec: t.spec_file,
        status: norm(t.status),
      });
  }
  const vals = [...results.values()];
  const total = vals.length;
  const passed = vals.filter((r) => r.status === 'passed').length;
  const failed = vals.filter((r) => r.status === 'failed').length;
  const durations = runs.map((r) => r.duration_ms).filter((d): d is number => d !== null);
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : null);
  const appVersions = (
    db
      .prepare(
        `SELECT DISTINCT rt.app_version FROM run_runtime rt JOIN test_run r ON r.run_id = rt.run_id
         WHERE r.build_id = ? AND rt.app_version IS NOT NULL ORDER BY 1`,
      )
      .all(b.build_id) as { app_version: string }[]
  ).map((r) => r.app_version);
  return {
    ref: {
      buildId: b.build_id,
      buildNo: b.build_no,
      commitSha: b.commit_sha,
      codeState: b.code_state,
      branch: b.branch,
      commitSubject: b.commit_subject,
      lastExecutedAt: runs[0]?.started_at ?? null,
    },
    totals: {
      total,
      passed,
      failed,
      skipped: total - passed - failed,
      passPct: pct(passed),
      failPct: pct(failed),
      durationMs: durations.length ? durations.reduce((a, d) => a + d, 0) : null,
      executions: runs.length,
      projects: [...new Set(vals.map((r) => r.project))].sort(),
      appVersions,
    },
    results,
    environments: [
      ...new Set(runs.map((r) => [r.environment, r.base_url].filter(Boolean).join(' · ')).filter(Boolean)),
    ],
    incomplete: runs.some((r) => r.status === 'interrupted'),
  };
}

/** The feature a test belongs to: its case's folder under test-cases/, else its folder under tests/. */
function featureOf(loaded: LoadedCases | null, caseId: string | null, spec: string | null) {
  const c = caseId ? loaded?.inventory.cases.find((x) => x.id === caseId) : undefined;
  if (c) return c.feature.split('/')[0];
  const m = spec?.replace(/\\/g, '/').match(/(?:^|\/)tests\/([^/]+)\//);
  return m ? m[1] : 'other';
}

function changeOf(a: Norm | null, b: Norm | null): TestChange {
  if (a === null) return b === 'failed' ? 'new_failure' : 'added';
  if (b === null) return 'removed';
  if (a === b) return 'unchanged';
  if (a === 'failed' && b === 'passed') return 'fixed';
  if (a === 'passed' && b === 'failed') return 'regressed';
  if (b === 'failed') return 'new_failure'; // skipped before, failing now
  return 'changed';
}

export function compareBuilds(
  db: Db,
  root: string,
  loaded: LoadedCases | null,
  aId: string,
  bId: string,
): BuildComparison {
  if (aId === bId) throw new HttpError(400, 'Choose two different builds.');
  assignBuilds(db, root);
  const A = buildData(db, buildRow(db, aId));
  const B = buildData(db, buildRow(db, bId));
  const tests: TestComparison[] = [];
  for (const key of new Set([...A.results.keys(), ...B.results.keys()])) {
    const ra = A.results.get(key);
    const rb = B.results.get(key);
    const any = (rb ?? ra)!;
    tests.push({
      title: any.title,
      project: any.project,
      caseId: any.caseId,
      feature: featureOf(loaded, any.caseId, any.spec),
      a: ra?.status ?? null,
      b: rb?.status ?? null,
      change: changeOf(ra?.status ?? null, rb?.status ?? null),
    });
  }
  const order: TestChange[] = ['regressed', 'new_failure', 'fixed', 'added', 'removed', 'changed', 'unchanged'];
  tests.sort(
    (x, y) =>
      order.indexOf(x.change) - order.indexOf(y.change) ||
      x.title.localeCompare(y.title) ||
      x.project.localeCompare(y.project),
  );
  const counts = Object.fromEntries(order.map((c) => [c, tests.filter((t) => t.change === c).length])) as Record<
    TestChange,
    number
  >;

  // Features.
  const feat = new Map<string, { a: FeatureComparison['a']; b: FeatureComparison['b'] }>();
  const add = (side: 'a' | 'b', f: string, s: string | null) => {
    if (s === null) return;
    const e = feat.get(f) ?? { a: null, b: null };
    const x = (e[side] ??= { total: 0, passed: 0, failed: 0 });
    x.total++;
    if (s === 'passed') x.passed++;
    if (s === 'failed') x.failed++;
    feat.set(f, e);
  };
  for (const t of tests) {
    add('a', t.feature, t.a);
    add('b', t.feature, t.b);
  }
  const features: FeatureComparison[] = [...feat]
    .map(([feature, { a, b }]) => {
      const regressedHere = tests.some(
        (t) => t.feature === feature && (t.change === 'regressed' || t.change === 'new_failure'),
      );
      const fixedHere = tests.some((t) => t.feature === feature && t.change === 'fixed');
      const verdict: FeatureComparison['verdict'] = !a
        ? 'new'
        : !b
          ? 'removed'
          : regressedHere || b.failed > a.failed
            ? 'regressed'
            : fixedHere || b.failed < a.failed
              ? 'improved'
              : 'unchanged';
      return { feature, a, b, verdict };
    })
    .sort((x, y) => x.feature.localeCompare(y.feature));

  // Compatibility.
  const warnings: string[] = [];
  const common = A.totals.projects.filter((p) => B.totals.projects.includes(p));
  const onlyA = A.totals.projects.filter((p) => !common.includes(p));
  const onlyB = B.totals.projects.filter((p) => !common.includes(p));
  if (onlyA.length || onlyB.length)
    warnings.push(
      `Different browser projects: ${[
        onlyA.length ? `only in #${A.ref.buildNo}: ${onlyA.join(', ')}` : '',
        onlyB.length ? `only in #${B.ref.buildNo}: ${onlyB.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('; ')}. Their tests count as removed or added.`,
    );
  const commonTests = tests.filter((t) => t.a !== null && t.b !== null).length;
  for (const [x, y] of [
    [A, B],
    [B, A],
  ] as const)
    if (x.totals.total && y.totals.total >= 10 && x.totals.total < y.totals.total * 0.5)
      warnings.push(
        `Build #${x.ref.buildNo} has results for ${x.totals.total} test(s), build #${y.ref.buildNo} for ${y.totals.total}: a partial run (a suite or selection) is being compared with a larger one.`,
      );
  for (const x of [A, B])
    if (x.incomplete)
      warnings.push(
        `Build #${x.ref.buildNo} includes an interrupted (cancelled) execution: its results are incomplete.`,
      );
  if (A.environments.join('|') !== B.environments.join('|') && A.environments.length && B.environments.length)
    warnings.push(
      `Different environments: #${A.ref.buildNo} ran on ${A.environments.join(', ')}; #${B.ref.buildNo} on ${B.environments.join(', ')}.`,
    );
  if (
    A.totals.appVersions.join() !== B.totals.appVersions.join() &&
    A.totals.appVersions.length &&
    B.totals.appVersions.length
  )
    warnings.push(
      `Different application releases: ${A.totals.appVersions.join(', ')} → ${B.totals.appVersions.join(', ')} (a change in results may come from the application).`,
    );
  for (const x of [A, B])
    if (x.ref.codeState === 'uncommitted')
      warnings.push(`Build #${x.ref.buildNo} ran uncommitted code: it cannot be reproduced from a commit.`);
  const compatible = common.length > 0 && commonTests > 0;
  if (!compatible)
    warnings.unshift(
      'Not comparable: the builds share no browser project or no test. The figures below are shown side by side only.',
    );

  const newlyFailing = counts.regressed + counts.new_failure;
  const verdict: BuildComparison['verdict'] = newlyFailing
    ? 'regressed'
    : counts.fixed || (A.totals.passPct !== null && B.totals.passPct !== null && B.totals.passPct > A.totals.passPct)
      ? 'improved'
      : 'unchanged';
  return {
    a: { ...A.ref, totals: A.totals },
    b: { ...B.ref, totals: B.totals },
    verdict,
    counts: { ...counts, newlyFailing },
    compatible,
    warnings,
    tests,
    features,
  };
}

export function buildTrends(db: Db, root: string, limit = 10): BuildTrends {
  assignBuilds(db, root);
  fillAppVersions(db);
  const rows = db
    .prepare(
      `SELECT b.* FROM build b WHERE EXISTS (SELECT 1 FROM test_run r WHERE r.build_id = b.build_id)
       ORDER BY (SELECT MAX(r.started_at) FROM test_run r WHERE r.build_id = b.build_id) DESC, b.build_no DESC LIMIT ?`,
    )
    .all(limit) as unknown as BuildRow[];
  const builds = rows.map((b) => {
    const d = buildData(db, b);
    const failedByProject: Record<string, number> = {};
    for (const r of d.results.values())
      if (r.status === 'failed') failedByProject[r.project] = (failedByProject[r.project] ?? 0) + 1;
    return { ...d.ref, totals: d.totals, failedByProject, incomplete: d.incomplete };
  });
  return { builds, projects: [...new Set(builds.flatMap((b) => b.totals.projects))].sort() };
}

// --- CI overview and cron ------------------------------------------------------------------------------------------
interface CiRow {
  ci_run_id: number;
  name: string | null;
  workflow_path: string | null;
  event: string | null;
  status: string | null;
  conclusion: string | null;
  head_branch: string | null;
  head_sha: string | null;
  run_attempt: number | null;
  actor: string | null;
  url: string | null;
  created_at: string | null;
  updated_at: string | null;
  artifacts_json: string | null;
}

function ciCard(db: Db, r: CiRow): CiRunCard {
  const attempt = r.run_attempt ?? 1;
  const runId = `gha:${r.ci_run_id}:${attempt}`;
  const run = db
    .prepare(
      `SELECT r.run_id, r.environment, r.total, r.passed, r.failed, r.broken, r.skipped, b.build_no
       FROM test_run r LEFT JOIN build b ON b.build_id = r.build_id WHERE r.run_id = ?`,
    )
    .get(runId) as
    | {
        run_id: string;
        environment: string | null;
        total: number;
        passed: number;
        failed: number;
        broken: number;
        skipped: number;
        build_no: number | null;
      }
    | undefined;
  const imp = db
    .prepare('SELECT outcome, message FROM ci_import WHERE ci_run_id = ? AND run_attempt = ?')
    .get(r.ci_run_id, attempt) as { outcome: string; message: string | null } | undefined;
  let artifacts: CiRunCard['artifacts'] = [];
  try {
    artifacts = (
      (JSON.parse(r.artifacts_json ?? '[]') as { name: string; expired?: boolean; expiresAt?: string | null }[]) ?? []
    ).map((a) => ({ name: String(a.name), expired: !!a.expired, expiresAt: a.expiresAt ?? null }));
  } catch {
    artifacts = [];
  }
  const done = r.status === 'completed';
  const started = r.created_at ? Date.parse(r.created_at) : NaN;
  const ended = done && r.updated_at ? Date.parse(r.updated_at) : NaN;
  return {
    ciRunId: r.ci_run_id,
    attempt,
    workflowName: r.name,
    workflowPath: r.workflow_path,
    event: r.event,
    triggerLabel: triggerOf({ source: 'github-actions', trigger: 'ci', event: r.event }).label,
    status: r.status,
    conclusion: r.conclusion,
    branch: r.head_branch,
    commitSha: r.head_sha,
    actor: r.actor,
    url: r.url,
    startedAt: r.created_at,
    completedAt: done ? r.updated_at : null,
    durationMs: Number.isFinite(started) && Number.isFinite(ended) ? ended - started : null,
    imported: run
      ? {
          runId: run.run_id,
          buildNo: run.build_no,
          environment: run.environment,
          total: run.total,
          passed: run.passed,
          failed: run.failed + run.broken,
          skipped: run.skipped,
        }
      : null,
    importState: imp ? `${imp.outcome}${imp.message ? `: ${imp.message}` : ''}` : null,
    artifacts,
  };
}

/** A small cron reader: five fields with numbers, *, lists, ranges and steps (GitHub Actions syntax, UTC). */
export function parseCron(expr: string): ((d: Date) => boolean) | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const limits: [number, number][] = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 6],
  ];
  const sets: Set<number>[] = [];
  for (let i = 0; i < 5; i++) {
    const [lo, hi] = limits[i];
    const set = new Set<number>();
    for (const item of parts[i].split(',')) {
      const m = item.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
      if (!m) return null;
      const step = m[2] ? Number(m[2]) : 1;
      const [a, b] =
        m[1] === '*'
          ? [lo, hi]
          : m[1].includes('-')
            ? m[1].split('-').map(Number)
            : [Number(m[1]), m[2] ? hi : Number(m[1])];
      if (a < lo || b > hi || a > b || step < 1) return null;
      for (let v = a; v <= b; v += step) set.add(i === 4 && v === 7 ? 0 : v);
    }
    sets.push(set);
  }
  const domAny = parts[2] === '*';
  const dowAny = parts[4] === '*';
  return (d) => {
    if (!sets[0].has(d.getUTCMinutes()) || !sets[1].has(d.getUTCHours()) || !sets[3].has(d.getUTCMonth() + 1))
      return false;
    const dom = sets[2].has(d.getUTCDate());
    const dow = sets[4].has(d.getUTCDay());
    // Standard cron: when both day fields are restricted, either may match.
    return domAny && dowAny ? true : domAny ? dow : dowAny ? dom : dom || dow;
  };
}

/** The fire time at or before `from` (direction -1) or after it (+1), within 40 days; null if none. */
export function cronFire(expr: string, from: Date, direction: -1 | 1): Date | null {
  const match = parseCron(expr);
  if (!match) return null;
  const t = new Date(Math.floor(from.getTime() / 60_000) * 60_000);
  if (direction === 1) t.setTime(t.getTime() + 60_000);
  for (let i = 0; i < 40 * 24 * 60; i++) {
    if (match(t)) return new Date(t);
    t.setTime(t.getTime() + direction * 60_000);
  }
  return null;
}

export function describeCron(expr: string): string {
  const p = expr.trim().split(/\s+/);
  if (p.length === 5 && /^\d+$/.test(p[0]) && /^\d+$/.test(p[1]) && p[2] === '*' && p[3] === '*') {
    const time = `${p[1].padStart(2, '0')}:${p[0].padStart(2, '0')} UTC`;
    if (p[4] === '*') return `daily at ${time}`;
    if (p[4] === '1-5') return `weekdays at ${time}`;
    return `at ${time} on days ${p[4]} (0 = Sunday)`;
  }
  return `cron "${expr}" (UTC)`;
}

/** Active (not commented-out) schedules in .github/workflows/*.yml. */
export function workflowSchedules(root: string): { workflowPath: string; name: string | null; cron: string }[] {
  const dir = path.join(root, '.github', 'workflows');
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return [];
  }
  const out: { workflowPath: string; name: string | null; cron: string }[] = [];
  for (const f of files.sort()) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
    const name = lines.map((l) => l.match(/^name:\s*['"]?(.+?)['"]?\s*$/)).find(Boolean)?.[1] ?? null;
    let inSchedule = false;
    let indent = -1;
    for (const l of lines) {
      if (/^\s*#/.test(l) || !l.trim()) continue;
      const ind = l.search(/\S/);
      if (/^\s*schedule:\s*$/.test(l)) {
        inSchedule = true;
        indent = ind;
        continue;
      }
      if (inSchedule && ind <= indent) inSchedule = false;
      const m = inSchedule && l.match(/^\s*-\s*cron:\s*['"]([^'"]+)['"]/);
      if (m) out.push({ workflowPath: `.github/workflows/${f}`, name, cron: m[1] });
    }
  }
  return out;
}

const CI_SELECT = 'SELECT * FROM ci_run';
const LATE_MS = 60 * 60_000; // GitHub starts schedules "best effort": up to an hour late is still on time here
const GRACE_MS = 3 * 60 * 60_000;

export function ciOverview(db: Db, root: string, now = new Date()): CiOverview {
  assignBuilds(db, root);
  const latestBy = (where: string, ...params: string[]) => {
    const r = db.prepare(`${CI_SELECT} ${where} ORDER BY created_at DESC, ci_run_id DESC LIMIT 1`).get(...params) as
      CiRow | undefined;
    return r ? ciCard(db, r) : null;
  };
  const syncedAt = (db.prepare('SELECT MAX(synced_at) AS s FROM ci_run').get() as { s: string | null }).s;
  const exec = db.prepare(`${EXEC_SELECT} ORDER BY r.started_at DESC LIMIT 1`).get() as
    Parameters<typeof execFromRow>[0] | undefined;

  const schedules: CronSchedule[] = workflowSchedules(root).map((s) => {
    const last = cronFire(s.cron, now, -1);
    const next = cronFire(s.cron, now, 1);
    const lastRun = latestBy(`WHERE event = 'schedule' AND workflow_path = ?`, s.workflowPath);
    const base = {
      workflowPath: s.workflowPath,
      workflowName: s.name,
      cron: s.cron,
      description: describeCron(s.cron),
      lastExpectedAt: last?.toISOString() ?? null,
      nextExpectedAt: next?.toISOString() ?? null,
      lastRun,
    };
    if (!last) return { ...base, state: 'unknown' as const, note: 'The cron expression could not be read.' };
    if (!syncedAt)
      return {
        ...base,
        state: 'no_data' as const,
        note: 'GitHub has not been refreshed yet: no workflow runs are known.',
      };
    const started = lastRun?.startedAt ? Date.parse(lastRun.startedAt) : NaN;
    if (Number.isFinite(started) && started >= last.getTime() - 5 * 60_000) {
      const delay = started - last.getTime();
      return delay > LATE_MS
        ? {
            ...base,
            state: 'late' as const,
            note: `Started ${Math.round(delay / 60_000)} min after its scheduled time.`,
          }
        : { ...base, state: 'on_time' as const, note: 'The last scheduled run started on time.' };
    }
    if (Date.parse(syncedAt) < last.getTime())
      return {
        ...base,
        state: 'no_data' as const,
        note: `GitHub was last refreshed before the run was due (${last.toISOString().slice(0, 16)}Z): Refresh to see it.`,
      };
    if (now.getTime() - last.getTime() < GRACE_MS)
      return { ...base, state: 'late' as const, note: 'Due, not started yet (GitHub can start schedules late).' };
    return {
      ...base,
      state: 'missed' as const,
      note: `No scheduled run since ${last.toISOString().slice(0, 16)}Z (as of the last GitHub refresh).`,
    };
  });

  const notes: string[] = [];
  if (!syncedAt) notes.push('No GitHub workflow runs are cached: use Refresh in GitHub Activity.');
  else
    notes.push(
      `Workflow runs as of the last GitHub refresh (${syncedAt}). Start times are when GitHub created the run.`,
    );
  return {
    latest: latestBy(''),
    latestScheduled: latestBy(`WHERE event = 'schedule'`),
    latestManual: latestBy(`WHERE event = 'workflow_dispatch'`),
    latestPush: latestBy(`WHERE event = 'push'`),
    latestPullRequest: latestBy(`WHERE event = 'pull_request'`),
    latestExecution: exec ? execFromRow(exec) : null,
    schedules,
    syncedAt,
    notes,
  };
}

// --- browsers and environments -------------------------------------------------------------------------------------
export function environmentsView(db: Db, root: string, limit = 30): EnvironmentsView {
  assignBuilds(db, root);
  const runs = (
    db.prepare(`${EXEC_SELECT} ORDER BY r.started_at DESC LIMIT ?`).all(limit) as Parameters<typeof execFromRow>[0][]
  ).map(execFromRow);
  const rows: EnvironmentRow[] = [];
  for (const e of runs) {
    const no = e.buildId
      ? ((
          db.prepare('SELECT build_no FROM build WHERE build_id = ?').get(e.buildId) as { build_no: number } | undefined
        )?.build_no ?? null)
      : null;
    const rt = new Map(runRuntime(db, e.runId).map((r) => [r.project, r]));
    const counts = db
      .prepare(
        `SELECT project, SUM(status = 'passed') AS p, SUM(status IN ('failed', 'broken')) AS f, SUM(status NOT IN ('passed', 'failed', 'broken')) AS s
         FROM test_result WHERE run_id = ? GROUP BY project ORDER BY project`,
      )
      .all(e.runId) as { project: string; p: number; f: number; s: number }[];
    for (const c of counts)
      rows.push({
        runId: e.runId,
        startedAt: e.startedAt,
        triggerLabel: e.triggerLabel,
        buildNo: no,
        project: c.project,
        runtime: rt.get(c.project) ?? null,
        environment: rt.get(c.project)?.environment ?? e.environment,
        status: c.f ? 'failed' : c.p ? 'passed' : 'no_tests',
        passed: c.p,
        failed: c.f,
        skipped: c.s,
      });
  }
  const trends = buildTrends(db, root, 10);
  return {
    rows,
    failureTrend: trends.projects.map((project) => ({
      project,
      points: trends.builds
        .filter((b) => b.totals.projects.includes(project))
        .map((b) => ({
          buildNo: b.buildNo,
          failed: b.failedByProject[project] ?? 0,
          total: [...buildData(db, buildRow(db, b.buildId)).results.values()].filter((r) => r.project === project)
            .length,
        })),
    })),
  };
}
