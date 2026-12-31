// v2 Phase 7: build and CI intelligence. Build comparison, trends, the CI overview with cron tracking, and the browser
// and environment matrix from the runtime the framework records. Data is written as the ingestor and the CI import
// write it; the repository is a temporary folder (not a git repo: commit details stay unknown).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildTrends,
  ciOverview,
  compareBuilds,
  cronFire,
  describeCron,
  environmentsView,
  parseCron,
  runRuntime,
  workflowSchedules,
} from '../server/builds/intel.ts';
import { listBuilds } from '../server/builds/builds.ts';
import { openDb, type Db } from '../server/db/index.ts';
import { mergeRuntime, parseRuntime } from '../server/runs/allure.ts';
import { tempRepo } from './helpers.ts';

let roots: string[] = [];
afterEach(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
  roots = [];
});

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

const DAILY = `name: Daily regression
on:
  # schedule:
  #   - cron: '0 1 * * *'
  schedule:
    - cron: '12 3 * * *'
  workflow_dispatch:
jobs:
  x:
    runs-on: ubuntu-latest
`;
const COMMENTED = `name: Release checker
on:
  # schedule:
  #   - cron: '*/30 * * * *'
  workflow_dispatch:
`;

function setup() {
  const root = tempRepo({
    '.github/workflows/daily-regression.yml': DAILY,
    '.github/workflows/cron-release-checker.yml': COMMENTED,
  });
  roots.push(root);
  const { db } = openDb(':memory:');
  return { root, db };
}

function run(
  db: Db,
  r: { id: string; sha: string; at: string; env?: string; status?: string; duration?: number; source?: string },
  results: [title: string, project: string, status: string, spec?: string][],
) {
  db.prepare(
    `INSERT INTO test_run (run_id, source, trigger, started_at, duration_ms, environment, branch, commit_sha, status, total, passed, failed, skipped, ingested_at)
     VALUES (?, ?, ?, ?, ?, ?, 'main', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    r.id,
    r.source ?? 'local',
    r.source === 'github-actions' ? 'ci' : 'local',
    r.at,
    r.duration ?? 1000,
    r.env ?? 'qa',
    r.sha,
    r.status ?? 'complete',
    results.length,
    results.filter((x) => x[2] === 'passed').length,
    results.filter((x) => x[2] === 'failed').length,
    results.filter((x) => x[2] === 'skipped').length,
    r.at,
  );
  for (const [title, project, status, spec] of results)
    db.prepare(
      'INSERT INTO test_result (run_id, case_id, title, spec_file, project, status) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(r.id, title.split(' ')[0], title, spec ?? 'tests/auth/sign-in.spec.ts', project, status);
}

function runtime(db: Db, runId: string, project: string, extra: Record<string, string | null> = {}) {
  const v = { browser: 'chromium', version: '131.0.6778.33', app: '0.1.3', env: 'qa', ...extra };
  db.prepare(
    `INSERT INTO run_runtime (run_id, project, browser_name, browser_version, playwright_version, node_version, os, viewport, environment, app_version, captured_at)
     VALUES (?, ?, ?, ?, '1.57.0', 'v24.1.0', 'Linux 6.8 (x64)', '1280x720', ?, ?, '2026-12-18T03:20:00.000Z')`,
  ).run(runId, project, v.browser, v.version, v.env, v.app);
}

describe('runtime files', () => {
  it('reads only qa-runtime content, keeps unknown values null, and keeps one entry per project', () => {
    expect(parseRuntime({ kind: 'other', project: 'chromium' })).toBeNull();
    expect(parseRuntime({ kind: 'qa-runtime' })).toBeNull();
    const a = parseRuntime({
      kind: 'qa-runtime',
      project: 'chromium',
      browserVersion: '131',
      capturedAt: '2026-12-18T03:00:00Z',
    })!;
    expect(a).toMatchObject({
      project: 'chromium',
      browserVersion: '131',
      browserName: null,
      appVersion: null,
      isMobile: null,
    });
    const b = parseRuntime({
      kind: 'qa-runtime',
      project: 'chromium',
      browserVersion: '132',
      capturedAt: '2026-12-18T04:00:00Z',
    })!;
    const f = parseRuntime({ kind: 'qa-runtime', project: 'firefox', capturedAt: 'not a date' })!;
    expect(f.capturedAt).toBeNull();
    expect(mergeRuntime([b, f, a]).map((r) => [r.project, r.browserVersion])).toEqual([
      ['chromium', '132'],
      ['firefox', null],
    ]);
  });
});

describe('cron', () => {
  it('reads GitHub cron syntax in UTC and finds the previous and next fire times', () => {
    expect(parseCron('not cron')).toBeNull();
    expect(parseCron('61 * * * *')).toBeNull();
    const m = parseCron('*/15 9-17 * * 1-5')!;
    expect(m(new Date('2026-12-18T09:30:00Z'))).toBe(true); // a Friday
    expect(m(new Date('2026-12-19T09:30:00Z'))).toBe(false); // Saturday
    expect(m(new Date('2026-12-18T09:31:00Z'))).toBe(false);
    const from = new Date('2026-12-18T05:00:00Z');
    expect(cronFire('12 3 * * *', from, -1)!.toISOString()).toBe('2026-12-18T03:12:00.000Z');
    expect(cronFire('12 3 * * *', from, 1)!.toISOString()).toBe('2026-12-19T03:12:00.000Z');
    expect(describeCron('12 3 * * *')).toBe('daily at 03:12 UTC');
    expect(describeCron('0 6 * * 1-5')).toBe('weekdays at 06:00 UTC');
  });

  it('lists only active schedules from the workflow files', () => {
    const { root } = setup();
    expect(workflowSchedules(root)).toEqual([
      { workflowPath: '.github/workflows/daily-regression.yml', name: 'Daily regression', cron: '12 3 * * *' },
    ]);
  });
});

describe('build comparison', () => {
  it('labels each test and feature, counts newly failing tests, and gives the overall verdict', () => {
    const { root, db } = setup();
    run(db, { id: 'local:1', sha: SHA_A, at: '2026-12-17T08:00:00Z', duration: 4000 }, [
      ['SGN-01 a', 'chromium', 'passed'],
      ['SGN-02 b', 'chromium', 'failed'],
      ['SGN-03 c', 'chromium', 'passed'],
      ['APR-01 d', 'chromium', 'passed', 'tests/approvals/x.spec.ts'],
      ['SGN-09 gone', 'chromium', 'passed'],
    ]);
    run(db, { id: 'local:2', sha: SHA_B, at: '2026-12-18T08:00:00Z', duration: 5000 }, [
      ['SGN-01 a', 'chromium', 'passed'],
      ['SGN-02 b', 'chromium', 'passed'],
      ['SGN-03 c', 'chromium', 'failed'],
      ['APR-01 d', 'chromium', 'passed', 'tests/approvals/x.spec.ts'],
      ['SGN-10 new', 'chromium', 'failed'],
      ['SGN-11 added', 'chromium', 'passed'],
    ]);
    runtime(db, 'local:1', 'chromium', { app: '0.1.2' });
    runtime(db, 'local:2', 'chromium');
    const builds = listBuilds(db, root);
    const a = builds.find((b) => b.commitSha === SHA_A)!;
    const b = builds.find((x) => x.commitSha === SHA_B)!;
    const c = compareBuilds(db, root, null, a.buildId, b.buildId);
    expect(c.counts).toMatchObject({
      fixed: 1,
      regressed: 1,
      new_failure: 1,
      added: 1,
      removed: 1,
      unchanged: 2,
      newlyFailing: 2,
    });
    expect(c.verdict).toBe('regressed');
    expect(c.compatible).toBe(true);
    expect(c.a.totals).toMatchObject({
      total: 5,
      passed: 4,
      failed: 1,
      passPct: 80,
      durationMs: 4000,
      appVersions: ['0.1.2'],
    });
    expect(c.b.totals).toMatchObject({ total: 6, passed: 4, failed: 2, durationMs: 5000, appVersions: ['0.1.3'] });
    expect(c.tests[0]).toMatchObject({ title: 'SGN-03 c', a: 'passed', b: 'failed', change: 'regressed' });
    expect(c.tests.find((t) => t.title === 'SGN-09 gone')).toMatchObject({ b: null, change: 'removed' });
    expect(c.features.map((f) => [f.feature, f.verdict])).toEqual([
      ['approvals', 'unchanged'],
      ['auth', 'regressed'],
    ]);
    expect(c.warnings.join('\n')).toMatch(/Different application releases: 0\.1\.2 → 0\.1\.3/);
    // The application version is filled on the builds from the recorded runtime.
    expect(listBuilds(db, root).find((x) => x.commitSha === SHA_B)).toMatchObject({ appVersion: '0.1.3' });

    // Reversed: the fixes become regressions and the other way round.
    const r = compareBuilds(db, root, null, b.buildId, a.buildId);
    expect(r.counts).toMatchObject({ fixed: 1, regressed: 1, added: 1, removed: 2 });
  });

  it('warns about incompatible and incomplete datasets instead of comparing them silently', () => {
    const { root, db } = setup();
    run(db, { id: 'local:1', sha: SHA_A, at: '2026-12-17T08:00:00Z', env: 'qa' }, [['SGN-01 a', 'chromium', 'passed']]);
    run(db, { id: 'local:2', sha: SHA_B, at: '2026-12-18T08:00:00Z', env: 'staging', status: 'interrupted' }, [
      ['SGN-01 a', 'firefox', 'failed'],
    ]);
    const [b, a] = listBuilds(db, root);
    const c = compareBuilds(db, root, null, a.buildId, b.buildId);
    expect(c.compatible).toBe(false);
    expect(c.warnings[0]).toMatch(/^Not comparable/);
    const all = c.warnings.join('\n');
    expect(all).toMatch(/Different browser projects/);
    expect(all).toMatch(/interrupted/);
    expect(all).toMatch(/Different environments: .*qa.*staging/);
    expect(() => compareBuilds(db, root, null, a.buildId, a.buildId)).toThrow(/two different builds/);
    expect(() => compareBuilds(db, root, null, a.buildId, 'nope')).toThrow(/invalid build ID/);
    expect(() => compareBuilds(db, root, null, a.buildId, 'c'.repeat(40))).toThrow(/not found/);
  });

  it('shows the last builds newest first, with failures per browser project', () => {
    const { root, db } = setup();
    for (let i = 0; i < 12; i++)
      run(
        db,
        {
          id: `local:${i}`,
          sha: i.toString(16).padStart(40, '0'),
          at: `2026-12-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
        },
        [
          ['SGN-01 a', 'chromium', i % 3 ? 'passed' : 'failed'],
          ['SGN-01 a', 'firefox', 'passed'],
        ],
      );
    const t = buildTrends(db, root);
    expect(t.builds).toHaveLength(10);
    expect(t.builds[0].lastExecutedAt).toBe('2026-12-12T08:00:00Z');
    expect(t.projects).toEqual(['chromium', 'firefox']);
    expect(t.builds[0].failedByProject).toEqual({}); // i = 11
    expect(t.builds[2].failedByProject).toEqual({ chromium: 1 }); // i = 9
  });
});

describe('CI overview', () => {
  function ci(db: Db, id: number, event: string, created: string, extra: { status?: string; synced?: string } = {}) {
    db.prepare(
      `INSERT INTO ci_run (ci_run_id, name, workflow_path, event, status, conclusion, head_branch, head_sha, run_attempt, actor, url, created_at, updated_at, artifacts_json, synced_at)
       VALUES (?, 'Daily regression', '.github/workflows/daily-regression.yml', ?, ?, 'success', 'main', ?, 1, 'octo', 'https://github.com/x/y/actions/runs/1', ?, ?, '[{"name":"daily-chromium","expired":false}]', ?)`,
    ).run(
      id,
      event,
      extra.status ?? 'completed',
      SHA_A,
      created,
      new Date(Date.parse(created) + 18 * 60_000).toISOString(),
      extra.synced ?? '2026-12-18T05:00:00Z',
    );
  }

  it('keeps the latest, scheduled and manual runs apart and joins the imported results', () => {
    const { root, db } = setup();
    ci(db, 10, 'schedule', '2026-12-18T03:14:00Z');
    ci(db, 11, 'workflow_dispatch', '2026-12-17T10:00:00Z');
    ci(db, 12, 'push', '2026-12-18T04:30:00Z', { status: 'in_progress' });
    run(db, { id: 'gha:10:1', sha: SHA_A, at: '2026-12-18T03:16:00Z', source: 'github-actions' }, [
      ['SGN-01 a', 'chromium', 'passed'],
      ['SGN-02 b', 'chromium', 'failed'],
    ]);
    const o = ciOverview(db, root, new Date('2026-12-18T05:00:00Z'));
    expect(o.latest).toMatchObject({ ciRunId: 12, event: 'push', completedAt: null, durationMs: null, imported: null });
    expect(o.latestScheduled).toMatchObject({
      ciRunId: 10,
      triggerLabel: expect.stringMatching(/cron|schedul/i),
      durationMs: 18 * 60_000,
      imported: { runId: 'gha:10:1', total: 2, passed: 1, failed: 1, buildNo: 1 },
      artifacts: [{ name: 'daily-chromium', expired: false, expiresAt: null }],
    });
    expect(o.latestManual).toMatchObject({ ciRunId: 11 });
    expect(o.latestPullRequest).toBeNull();
    expect(o.latestExecution).toMatchObject({ runId: 'gha:10:1' });
    expect(o.schedules).toEqual([
      expect.objectContaining({
        workflowPath: '.github/workflows/daily-regression.yml',
        state: 'on_time',
        lastExpectedAt: '2026-12-18T03:12:00.000Z',
        nextExpectedAt: '2026-12-19T03:12:00.000Z',
      }),
    ]);
  });

  it('says when a scheduled run is late, missed, or not yet known', () => {
    const { root, db } = setup();
    // Nothing synced from GitHub yet.
    expect(ciOverview(db, root, new Date('2026-12-18T05:00:00Z')).schedules[0].state).toBe('no_data');
    ci(db, 10, 'schedule', '2026-12-17T03:13:00Z', { synced: '2026-12-18T04:00:00Z' });
    // Due at 03:12, not started by 04:00: late within the grace period.
    expect(ciOverview(db, root, new Date('2026-12-18T04:00:00Z')).schedules[0].state).toBe('late');
    // Long after, with a refresh after the due time: missed.
    expect(ciOverview(db, root, new Date('2026-12-18T09:00:00Z')).schedules[0].state).toBe('missed');
    // Refreshed before the due time: the dashboard cannot know.
    db.prepare(`UPDATE ci_run SET synced_at = '2026-12-18T02:00:00Z'`).run();
    expect(ciOverview(db, root, new Date('2026-12-18T09:00:00Z')).schedules[0].state).toBe('no_data');
    // Started 90 minutes after its time: late.
    ci(db, 11, 'schedule', '2026-12-18T04:42:00Z', { synced: '2026-12-18T05:00:00Z' });
    const s = ciOverview(db, root, new Date('2026-12-18T09:00:00Z')).schedules[0];
    expect(s).toMatchObject({ state: 'late', note: expect.stringMatching(/90 min/) });
  });
});

describe('browsers and environments', () => {
  it('shows the recorded browser versions per run and project, and Unknown (null) when not recorded', () => {
    const { root, db } = setup();
    run(db, { id: 'local:1', sha: SHA_A, at: '2026-12-17T08:00:00Z' }, [
      ['SGN-01 a', 'chromium', 'passed'],
      ['SGN-01 a', 'firefox', 'failed'],
    ]);
    runtime(db, 'local:1', 'chromium');
    runtime(db, 'local:1', 'firefox', { browser: 'firefox', version: '132.0' });
    run(db, { id: 'local:2', sha: SHA_B, at: '2026-12-18T08:00:00Z' }, [['SGN-01 a', 'webkit', 'passed']]);
    expect(runRuntime(db, 'local:1').map((r) => [r.project, r.browserName, r.browserVersion])).toEqual([
      ['chromium', 'chromium', '131.0.6778.33'],
      ['firefox', 'firefox', '132.0'],
    ]);
    const v = environmentsView(db, root);
    expect(v.rows.map((r) => [r.runId, r.project, r.runtime?.browserVersion ?? null, r.status, r.buildNo])).toEqual([
      ['local:2', 'webkit', null, 'passed', 2],
      ['local:1', 'chromium', '131.0.6778.33', 'passed', 1],
      ['local:1', 'firefox', '132.0', 'failed', 1],
    ]);
    expect(v.failureTrend.find((p) => p.project === 'firefox')!.points).toEqual([{ buildNo: 1, failed: 1, total: 1 }]);
    // Deleting a run deletes its runtime.
    db.prepare(`DELETE FROM test_run WHERE run_id = 'local:1'`).run();
    expect(runRuntime(db, 'local:1')).toEqual([]);
  });
});

describe('runtime from the framework fixture', () => {
  it('writes a qa-runtime file per worker that the parser accepts', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'fixtures', 'runtime-info.ts'), 'utf8');
    expect(src).toMatch(/kind: 'qa-runtime'/);
    expect(src).toMatch(/qa-runtime\.\$\{/);
    expect(src).toMatch(/browser\.version\(\)/);
  });
});
