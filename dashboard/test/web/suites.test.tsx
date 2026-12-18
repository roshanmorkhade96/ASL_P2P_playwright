// @vitest-environment jsdom
// v2 Phase 5 screen: Suite Control Center (suite tree, facts, gate banner, execute → guarded Run tests, history), with
// the Phase 6 manual-validation summary and release status.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthState, SuiteCase, SuiteDetail, SuitesView, SuiteSummary } from '@shared/types';
import { AuthProvider } from '../../web/src/lib/auth';
import { SuitesPage } from '../../web/src/pages/Suites';
import { mockApi } from './helpers';

const LEAD: AuthState = {
  accountsExist: true,
  user: {
    userId: 1,
    username: 'u',
    displayName: 'Some Person',
    role: 'test_lead',
    roleLabel: 'Test Lead',
    permissions: ['runs.start'],
  },
};

const summary: SuiteSummary = {
  suiteId: 'requisitions/raise',
  name: 'Raise a requisition',
  feature: 'requisitions',
  file: 'test-cases/requisitions/raise.md',
  description: 'A requester raises a requisition.',
  totals: {
    cases: 3,
    approved: 2,
    automated: 1,
    manualOnly: 0,
    critical: 1,
    draft: 1,
    needsUpdate: 0,
    deprecated: 0,
    runnable: 2,
  },
  priority: 'High',
  approvalState: 'awaiting_approval',
  executionState: 'failing',
  owners: ['Lead Person'],
  approvers: ['Lead Person'],
  requirements: ['REQ-2026-001'],
  lastExecution: {
    runId: 'gha:1:1',
    at: '2026-12-18T09:00:00Z',
    triggerLabel: 'Scheduled (cron)',
    buildId: 'abc1234',
    buildNo: 4,
  },
  counts: { passed: 1, failed: 1, skipped: 0, total: 2 },
};
const kase = (over: Partial<SuiteCase>): SuiteCase => ({
  id: 'RSE-01',
  title: 'Raise with one line',
  requirement: 'REQ-2026-001',
  status: 'Automated',
  priority: 'High',
  criticality: 'Critical',
  dataImpact: 'Read-only',
  automationNote: null,
  manualOnly: false,
  automationState: 'automated',
  specFiles: ['tests/requisitions/raise.spec.ts'],
  approvedBy: 'Lead Person',
  version: 2,
  owner: 'Lead Person',
  runnable: true,
  changesData: false,
  latest: [
    {
      project: 'chromium',
      status: 'failed',
      resultId: 9,
      runId: 'gha:1:1',
      at: '2026-12-18T09:00:00Z',
      buildId: 'abc1234',
      buildNo: 4,
    },
  ],
  ...over,
});
const detail: SuiteDetail = {
  ...summary,
  cases: [
    kase({}),
    kase({
      id: 'RSE-02',
      title: 'Quantity zero',
      status: 'Approved',
      criticality: 'Normal',
      changesData: true,
      latest: [],
    }),
    kase({ id: 'OTH-01', title: 'Draft one', status: 'Draft', runnable: false, specFiles: [], latest: [] }),
  ],
  history: [
    {
      runId: 'gha:1:1',
      source: 'github-actions',
      triggerKind: 'scheduled',
      triggerLabel: 'Scheduled (cron)',
      workflowName: 'Daily regression',
      workflowPath: null,
      ciRunUrl: 'https://github.com/o/r/actions/runs/1',
      requestedBy: null,
      startedAt: '2026-12-18T09:00:00Z',
      endedAt: null,
      durationMs: 60000,
      branch: 'main',
      environment: null,
      baseUrl: null,
      projects: ['chromium'],
      total: 66,
      passed: 60,
      failed: 6,
      broken: 0,
      skipped: 0,
      flaky: 0,
      passRate: 90.9,
      buildId: 'abc1234',
      buildNo: 4,
      suiteCounts: { passed: 1, failed: 1, skipped: 0, total: 2 },
    },
  ],
  fileAuthors: {
    createdBy: 'Dev',
    createdAt: '2026-12-01T00:00:00Z',
    modifiedBy: 'Dev',
    modifiedAt: '2026-12-10T00:00:00Z',
  },
  uncommitted: false,
  testsError: null,
  manualValidation: {
    scopeKind: 'suite',
    scopeId: 'requisitions/raise',
    eligibleNow: 1,
    requiredNow: 1,
    sample: null,
    populationChanged: false,
  },
  releaseReadiness: {
    status: 'blocked_approval',
    label: 'BLOCKED – APPROVAL PENDING',
    blockers: [
      { status: 'blocked_approval', label: 'BLOCKED – APPROVAL PENDING', detail: '1 case(s) not approved: OTH-01' },
      {
        status: 'blocked_manual_pending',
        label: 'BLOCKED – MANUAL VALIDATION PENDING',
        detail: 'No manual sample yet: 1 of 1 eligible critical-flow case(s) must be validated by hand.',
      },
    ],
    exceptions: [],
    notes: ['Final release approval is not assessed yet (Phase 8).'],
  },
  executionGate: { enforced: true, unreviewed: [{ path: 'tests/requisitions/raise.spec.ts', review: 'pending' }] },
};
const view: SuitesView = {
  project: 'ASL P2P',
  features: [{ feature: 'requisitions', suites: [summary] }],
  testsError: null,
};

const page = (q: string) =>
  render(
    <AuthProvider>
      <SuitesPage params={new URLSearchParams(q)} />
    </AuthProvider>,
  );

describe('Suite Control Center', () => {
  it('lists suites under their feature', async () => {
    mockApi({ 'GET /api/auth/me': LEAD, 'GET /api/suites': view });
    page('');
    const nav = await screen.findByRole('navigation', { name: 'Suites by feature' });
    expect(within(nav).getByText('requisitions')).toBeTruthy();
    expect(within(nav).getByRole('link', { name: /Raise a requisition/ })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'All suites' });
    expect(within(table).getByText('Build #4')).toBeTruthy();
    expect(within(table).getByText('1 · 1 · 0')).toBeTruthy();
  });

  it('shows the facts honestly, the gate, and opens Run tests with the runnable cases (nothing runs here)', async () => {
    const calls = mockApi({ 'GET /api/auth/me': LEAD, 'GET /api/suites': view, 'GET /api/suites/detail': detail });
    page('id=requisitions/raise');
    expect(await screen.findByText(/not sampled yet: 1 of 1 eligible critical-flow case/)).toBeTruthy();
    expect(screen.getAllByText('BLOCKED – APPROVAL PENDING').length).toBeGreaterThan(0);
    expect(screen.getByText(/must be validated by hand/)).toBeTruthy();
    expect(screen.getByText('Final release approval is not assessed yet (Phase 8).')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(
      /Runs from the dashboard are refused until they are approved/,
    );
    expect(screen.getByText('changes shared data')).toBeTruthy();

    // A Draft case cannot be selected.
    expect((screen.getByRole('checkbox', { name: 'Select OTH-01' }) as HTMLInputElement).disabled).toBe(true);

    // The history names the trigger, workflow and build.
    const history = screen.getByRole('table', { name: 'Execution history' });
    expect(within(history).getByText('Scheduled (cron)')).toBeTruthy();
    expect(within(history).getByText('Build #4')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /Execute suite \(2\)/ }));
    expect(window.location.hash).toBe('#/runs?select=RSE-01%2CRSE-02&suite=requisitions%2Fraise');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select RSE-02' }));
    await userEvent.click(screen.getByRole('button', { name: /Execute selected \(1\)/ }));
    expect(window.location.hash).toBe('#/runs?select=RSE-02&suite=requisitions%2Fraise');
  });
});
