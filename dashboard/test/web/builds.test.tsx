// @vitest-environment jsdom
// v2 Phase 7 screen: Build & CI Intelligence — the latest CI, scheduled and manual runs kept apart, schedule states,
// build trends, a build comparison with its warnings, and browser versions shown as recorded or "Unknown".
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  BuildComparison,
  BuildsView,
  BuildTotals,
  BuildTrends,
  CiOverview,
  CiRunCard,
  EnvironmentsView,
} from '@shared/types';
import { BuildsPage } from '../../web/src/pages/Builds';
import { mockApi } from './helpers';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

const card = (over: Partial<CiRunCard>): CiRunCard => ({
  ciRunId: 1,
  attempt: 1,
  workflowName: 'Daily regression',
  workflowPath: '.github/workflows/daily-regression.yml',
  event: 'schedule',
  triggerLabel: 'Scheduled (cron)',
  status: 'completed',
  conclusion: 'success',
  branch: 'main',
  commitSha: A,
  actor: 'octo',
  url: 'https://github.com/x/y/actions/runs/1',
  startedAt: '2026-12-18T03:14:00Z',
  completedAt: '2026-12-18T03:32:00Z',
  durationMs: 18 * 60_000,
  imported: null,
  importState: null,
  artifacts: [],
  ...over,
});

const overview: CiOverview = {
  latest: card({
    ciRunId: 12,
    event: 'push',
    triggerLabel: 'Push',
    status: 'in_progress',
    conclusion: null,
    completedAt: null,
    durationMs: null,
  }),
  latestScheduled: card({
    ciRunId: 10,
    imported: { runId: 'gha:10:1', buildNo: 4, environment: 'qa', total: 30, passed: 29, failed: 1, skipped: 0 },
    artifacts: [{ name: 'daily-chromium', expired: false, expiresAt: null }],
  }),
  latestManual: null,
  latestPush: null,
  latestPullRequest: null,
  latestExecution: null,
  schedules: [
    {
      workflowPath: '.github/workflows/daily-regression.yml',
      workflowName: 'Daily regression',
      cron: '12 3 * * *',
      description: 'daily at 03:12 UTC',
      lastExpectedAt: '2026-12-18T03:12:00.000Z',
      nextExpectedAt: '2026-12-19T03:12:00.000Z',
      lastRun: null,
      state: 'missed',
      note: 'No scheduled run since 2026-12-18T03:12Z (as of the last GitHub refresh).',
    },
  ],
  syncedAt: '2026-12-18T09:00:00Z',
  notes: [],
};

const totals = (over: Partial<BuildTotals>): BuildTotals => ({
  total: 2,
  passed: 2,
  failed: 0,
  skipped: 0,
  passPct: 100,
  failPct: 0,
  durationMs: 60_000,
  executions: 1,
  projects: ['chromium'],
  appVersions: ['0.1.3'],
  ...over,
});
const ref = (id: string, no: number) => ({
  buildId: id,
  buildNo: no,
  commitSha: id,
  codeState: 'committed' as const,
  branch: 'main',
  commitSubject: `commit ${no}`,
  lastExecutedAt: `2026-12-1${no}T08:00:00Z`,
});

const trends: BuildTrends = {
  builds: [
    {
      ...ref(B, 2),
      totals: totals({ passed: 1, failed: 1, passPct: 50, failPct: 50 }),
      failedByProject: { chromium: 1 },
      incomplete: false,
    },
    { ...ref(A, 1), totals: totals({}), failedByProject: {}, incomplete: false },
  ],
  projects: ['chromium'],
};

const builds: BuildsView = {
  unidentifiedRuns: 0,
  builds: [B, A].map((id, i) => ({
    ...ref(id, 2 - i),
    changedFiles: [],
    commitAuthor: null,
    committedAt: null,
    appVersion: '0.1.3',
    firstSeenAt: '2026-12-11T08:00:00Z',
    browsers: ['chromium'],
    executions: [],
  })),
};

const comparison: BuildComparison = {
  a: { ...ref(A, 1), totals: totals({}) },
  b: { ...ref(B, 2), totals: totals({ passed: 1, failed: 1, passPct: 50, failPct: 50 }) },
  verdict: 'regressed',
  counts: { regressed: 1, new_failure: 0, fixed: 0, added: 0, removed: 0, changed: 0, unchanged: 1, newlyFailing: 1 },
  compatible: true,
  warnings: ['Different application releases: 0.1.2 → 0.1.3 (a change in results may come from the application).'],
  tests: [
    {
      title: 'SGN-02 budget',
      project: 'chromium',
      caseId: 'SGN-02',
      feature: 'auth',
      a: 'passed',
      b: 'failed',
      change: 'regressed',
    },
    {
      title: 'SGN-01 requester',
      project: 'chromium',
      caseId: 'SGN-01',
      feature: 'auth',
      a: 'passed',
      b: 'passed',
      change: 'unchanged',
    },
  ],
  features: [
    {
      feature: 'auth',
      a: { total: 2, passed: 2, failed: 0 },
      b: { total: 2, passed: 1, failed: 1 },
      verdict: 'regressed',
    },
  ],
};

const envs: EnvironmentsView = {
  rows: [
    {
      runId: 'gha:10:1',
      startedAt: '2026-12-18T03:16:00Z',
      triggerLabel: 'Scheduled (cron)',
      buildNo: 2,
      project: 'chromium',
      runtime: {
        project: 'chromium',
        browserName: 'chromium',
        browserVersion: '131.0.6778.33',
        channel: null,
        playwrightVersion: '1.57.0',
        nodeVersion: 'v24.1.0',
        os: 'Linux 6.8 (x64)',
        viewport: '1280x720',
        isMobile: false,
        environment: 'qa',
        baseUrl: null,
        appVersion: '0.1.3',
        capturedAt: null,
      },
      environment: 'qa',
      status: 'failed',
      passed: 1,
      failed: 1,
      skipped: 0,
    },
    {
      runId: 'local:old',
      startedAt: '2026-12-11T08:00:00Z',
      triggerLabel: 'Local command',
      buildNo: 1,
      project: 'webkit',
      runtime: null,
      environment: null,
      status: 'passed',
      passed: 2,
      failed: 0,
      skipped: 0,
    },
  ],
  failureTrend: [
    {
      project: 'chromium',
      points: [
        { buildNo: 2, failed: 1, total: 2 },
        { buildNo: 1, failed: 0, total: 2 },
      ],
    },
  ],
};

function setup() {
  const calls = mockApi({
    'GET /api/ci/overview': overview,
    'GET /api/builds/trends': trends,
    'GET /api/builds': builds,
    'GET /api/builds/compare': comparison,
    'GET /api/environments': envs,
  });
  render(<BuildsPage params={new URLSearchParams()} />);
  return calls;
}

describe('Build & CI Intelligence', () => {
  it('keeps the latest CI run and the latest scheduled run apart, with import state and schedule state', async () => {
    setup();
    const latest = await screen.findByRole('region', { name: 'Latest CI run' });
    expect(within(latest).getByText('in progress')).toBeTruthy();
    expect(within(latest).getByText('Not completed')).toBeTruthy();
    expect(within(latest).getByText(/Results not imported/)).toBeTruthy();
    const cron = screen.getByRole('region', { name: 'Latest scheduled (cron) run' });
    expect(within(cron).getByText('Success')).toBeTruthy();
    expect(within(cron).getByRole('link', { name: 'Imported results' }).getAttribute('href')).toContain('gha%3A10%3A1');
    expect(within(cron).getByText('#4')).toBeTruthy();
    expect(within(cron).getByText('daily-chromium')).toBeTruthy();
    expect(screen.getByText('No manually started run is known.')).toBeTruthy();
    const sched = screen.getByRole('table', { name: 'Schedules' });
    expect(within(sched).getByText('Missed')).toBeTruthy();
    expect(within(sched).getByText('daily at 03:12 UTC')).toBeTruthy();
  });

  it('compares the two newest builds by default, with warnings, and filters the tests by change', async () => {
    const calls = setup();
    expect(await screen.findByText(/Different application releases/)).toBeTruthy();
    expect(calls.some((c) => c.path === `/api/builds/compare?a=${A}&b=${B}`)).toBe(true);
    const tests = screen.getByRole('table', { name: 'Test comparison' });
    expect(within(tests).getByText('SGN-02 budget')).toBeTruthy();
    expect(within(tests).queryByText('SGN-01 requester')).toBeNull(); // changes only by default
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Show tests' }), 'all');
    expect(within(tests).getByText('SGN-01 requester')).toBeTruthy();
    const features = screen.getByRole('table', { name: 'Feature comparison' });
    expect(within(features).getByText('Regressed')).toBeTruthy();
    const trend = screen.getByRole('table', { name: 'Build trends' });
    expect(within(trend).getByText('chromium: 1')).toBeTruthy();
  });

  it('shows browser versions as recorded, and Unknown when they were not', async () => {
    setup();
    const t = await screen.findByRole('table', { name: 'Browser and environment' });
    expect(within(t).getByText('131.0.6778.33')).toBeTruthy();
    const old = within(t).getByText('project webkit').closest('tr')!;
    expect(within(old as HTMLElement).getAllByText('Unknown').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByTitle('Build #2: 1 of 2 failed')).toBeTruthy();
  });
});
