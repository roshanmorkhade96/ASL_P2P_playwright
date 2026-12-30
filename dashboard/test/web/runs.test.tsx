// @vitest-environment jsdom
// Test Execution Center: nothing runs without a preview and a confirmation; data-changing tests need an explicit
// acknowledgement; the CI import runs only on a click and says when GitHub is not configured.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CiImportStatus, RunnerCase, RunnerState, RunPlan } from '@shared/types';
import { RunsPage } from '../../web/src/pages/Runs';
import { mockApi } from './helpers';

const RUNNER: RunnerState & { testListError: null } = {
  enabled: true,
  reason: null,
  projects: ['chromium', 'firefox'],
  active: null,
  last: null,
  externalRunActive: false,
  testListError: null,
};
const CASES: RunnerCase[] = [
  {
    caseId: 'SGN-01',
    title: 'Requester lands on My requests',
    feature: 'auth/sign-in',
    priority: 'High',
    status: 'Automated',
    tests: [
      { title: 'SGN-01 requester', file: 'tests/auth/sign-in.spec.ts', projects: ['chromium'], changesData: false },
    ],
  },
  {
    caseId: 'RQN-17',
    title: 'Save draft creates a Draft',
    feature: 'requisitions/create',
    priority: 'High',
    status: 'Automated',
    tests: [
      {
        title: 'RQN-17 save draft',
        file: 'tests/requisitions/create.spec.ts',
        projects: ['chromium'],
        changesData: true,
      },
    ],
  },
];
const plan = (dataTests: RunPlan['dataTests']): RunPlan => ({
  project: 'chromium',
  caseIds: ['RQN-17'],
  command: 'npx playwright test --project=chromium',
  tests: [{ title: 'RQN-17 save draft', file: 'tests/requisitions/create.spec.ts', changesData: dataTests.length > 0 }],
  excludedDataTests: [],
  dataTests,
  warnings: [],
});
const CI_OFF: CiImportStatus & { running: boolean } = {
  configured: false,
  reason: 'GITHUB_TOKEN is not set in .env: only local git history is shown.',
  listedAt: null,
  pending: 0,
  imported: 0,
  recent: [],
  autoSync: null,
  running: false,
};

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/test-runs': [],
    'GET /api/runner': RUNNER,
    'GET /api/runner/cases': CASES,
    'GET /api/ci/import': CI_OFF,
    ...extra,
  };
}

describe('Run tests', () => {
  it('needs a preview, and an acknowledgement for data-changing tests, before Start', async () => {
    const calls = mockApi(
      routes({
        'POST /api/runner/plan': plan([{ title: 'RQN-17 save draft', file: 'tests/requisitions/create.spec.ts' }]),
        'POST /api/runner/start': { ok: true },
      }),
    );
    render(<RunsPage params={new URLSearchParams()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Set up a run' }));
    expect(screen.getByRole('button', { name: 'Preview run' }).hasAttribute('disabled')).toBe(true);
    await userEvent.click(await screen.findByRole('checkbox', { name: /RQN-17/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview run' }));

    const startButton = await screen.findByRole('button', { name: /Start run \(1 test\)/ });
    expect(screen.getByText(/create or change records on the shared demo environment/)).toBeTruthy();
    expect(startButton.hasAttribute('disabled')).toBe(true);
    expect(calls.some((c) => c.path === '/api/runner/start')).toBe(false);

    await userEvent.click(screen.getByRole('checkbox', { name: /I understand other people see these changes/ }));
    await userEvent.click(startButton);
    await waitFor(() => expect(calls.some((c) => c.path === '/api/runner/start')).toBe(true));
    expect(calls.find((c) => c.path === '/api/runner/start')!.body).toEqual({
      project: 'chromium',
      caseIds: ['RQN-17'],
      allowDataChanges: false,
      confirm: true,
      confirmDataTests: ['RQN-17 save draft'],
    });
  });

  it('only ticks the cases a link asks for, and never starts a run by itself', async () => {
    const calls = mockApi(routes());
    render(<RunsPage params={new URLSearchParams('select=SGN-01,VIS-99')} />);
    const box = await screen.findByRole('checkbox', { name: /SGN-01/ });
    await waitFor(() => expect((box as HTMLInputElement).checked).toBe(true));
    expect(screen.getByText('1 selected')).toBeTruthy(); // VIS-99 is not a runnable case and is ignored
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('explains why running is off', async () => {
    mockApi(
      routes({ 'GET /api/runner': { ...RUNNER, enabled: false, reason: 'Turned off with DASHBOARD_RUNS=off.' } }),
    );
    render(<RunsPage params={new URLSearchParams()} />);
    expect(await screen.findByText('Running tests is disabled')).toBeTruthy();
    expect(screen.getByText('Turned off with DASHBOARD_RUNS=off.')).toBeTruthy();
  });
});

describe('Results from GitHub Actions', () => {
  it('says when GitHub is not configured, and offers no import', async () => {
    const calls = mockApi(routes());
    render(<RunsPage params={new URLSearchParams()} />);
    expect(await screen.findByText('GitHub is not configured')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Import the next/ })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/api/ci/import') && c.method === 'POST')).toBe(false);
  });

  it('imports only on a click, and shows what each workflow run gave', async () => {
    const on = { ...CI_OFF, configured: true, reason: null, listedAt: '2026-12-16T19:02:06Z', pending: 7 };
    const calls = mockApi(
      routes({
        'GET /api/ci/import': on,
        'POST /api/ci/import': {
          results: [
            {
              ciRunId: 1,
              runId: 'gha:1:1',
              workflow: 'Daily regression + email',
              url: 'https://github.com/acme/qa/actions/runs/1',
              createdAt: '2026-12-16T14:21:04Z',
              outcome: 'imported',
              results: 66,
              message: '66 result(s) from daily-chromium',
            },
            {
              ciRunId: 2,
              runId: 'gha:2:1',
              workflow: 'Quality gates',
              url: null,
              createdAt: '2026-12-16T13:00:00Z',
              outcome: 'no-artifacts',
              results: 0,
              message: 'The run uploaded no report artifact',
            },
          ],
        },
      }),
    );
    render(<RunsPage params={new URLSearchParams()} />);
    const button = await screen.findByRole('button', { name: 'Import the next 5' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false); // nothing on load
    await userEvent.click(button);
    expect(await screen.findByRole('link', { name: '66 result(s) from daily-chromium' })).toBeTruthy();
    expect(screen.getByText('No report')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ limit: 5 });
  });
});
