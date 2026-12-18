// @vitest-environment jsdom
// v2 Phase 8 screens: the executive overview (release status with technical readiness and approvals kept apart, KPIs,
// feature health with drill-down) and the final release decision panel (explicit confirmation, reason for a rejection).
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ExecutiveOverview, ReleaseApprovalInfo, ReleaseReadiness } from '@shared/types';
import { ReleaseApprovalPanel } from '../../web/src/components/ReleaseApproval';
import { ExecutiveSection } from '../../web/src/pages/Executive';
import { mockApi } from './helpers';

const exec: ExecutiveOverview = {
  generatedAt: '2026-12-18T10:00:00Z',
  kpis: {
    features: 2,
    suites: 2,
    cases: 12,
    approved: 10,
    automated: 8,
    passed: 15,
    failed: 1,
    blocked: 2,
    manual: { required: 1, selected: 1, done: 1, failed: 0, mismatch: 0, blocked: 0 },
    readySuites: 1,
    approvedSuites: 1,
  },
  release: {
    status: 'blocked_automation_failed',
    label: 'BLOCKED – AUTOMATION FAILED',
    readySuites: 1,
    approvedSuites: 1,
    suites: 2,
    blockers: [
      { status: 'blocked_automation_failed', label: 'BLOCKED – AUTOMATION FAILED', suites: ['sourcing/award'] },
    ],
    approvals: [
      {
        scopeKind: 'suite',
        scopeId: 'auth/sign-in',
        state: 'approved',
        label: 'RELEASE APPROVED',
        decidedBy: 'Lead Person',
        decidedAt: '2026-12-18T09:00:00Z',
      },
    ],
    note: 'Technical readiness and release approval are separate: passing tests, even in CI, never approve a release.',
  },
  features: [
    {
      feature: 'auth',
      suiteIds: ['auth/sign-in'],
      total: 6,
      approved: 6,
      automated: 6,
      passed: 12,
      failed: 0,
      skipped: 0,
      passPct: 100,
      automationCoverage: 100,
      flaky: 0,
      lastCi: {
        runId: 'gha:1:1',
        at: '2026-12-18T03:16:00Z',
        triggerLabel: 'Scheduled (cron)',
        passed: 12,
        failed: 0,
        skipped: 0,
      },
      lastExecution: { runId: 'gha:1:1', at: '2026-12-18T03:16:00Z', triggerLabel: 'Scheduled (cron)' },
      manual: { required: 1, selected: 1, done: 1, failed: 0, mismatch: 0, blocked: 0 },
      readiness: { status: 'ready', label: 'READY FOR RELEASE', readySuites: 1, suites: 1 },
      approvedSuites: 1,
      status: 'pass',
    },
    {
      feature: 'sourcing',
      suiteIds: ['sourcing/award', 'sourcing/rfq'],
      total: 6,
      approved: 4,
      automated: 2,
      passed: 3,
      failed: 1,
      skipped: 2,
      passPct: 50,
      automationCoverage: 50,
      flaky: 1,
      lastCi: null,
      lastExecution: null,
      manual: null,
      readiness: {
        status: 'blocked_automation_failed',
        label: 'BLOCKED – AUTOMATION FAILED',
        readySuites: 0,
        suites: 1,
      },
      approvedSuites: 0,
      status: 'fail',
    },
  ],
  latestCi: null,
  latestScheduled: null,
  ciSyncedAt: null,
  trends: [],
  quality: { automationCoverage: 80, flakyTests: 1, failureCategories: [], runsConsidered: 3, unautomated: 2 },
};

const ready: ReleaseReadiness = {
  status: 'ready',
  label: 'READY FOR RELEASE',
  blockers: [],
  exceptions: [],
  notes: [],
};
const info = (over: Partial<ReleaseApprovalInfo> = {}): ReleaseApprovalInfo => ({
  scopeKind: 'suite',
  scopeId: 'auth/sign-in',
  state: 'pending',
  label: 'RELEASE APPROVAL PENDING',
  detail: 'Technically ready: waiting for the final release approval.',
  readiness: ready,
  build: { ref: 'a'.repeat(40), no: 3 },
  current: null,
  history: [],
  can: { approve: true, reject: true },
  lockedReason: null,
  ...over,
});

describe('executive overview', () => {
  it('shows the overall status with technical readiness and approvals side by side, never as ready while blocked', async () => {
    mockApi({ 'GET /api/executive': exec });
    render(<ExecutiveSection />);
    const hero = await screen.findByRole('region', { name: 'Overall release status' });
    expect(within(hero).getByText('BLOCKED – AUTOMATION FAILED')).toBeTruthy();
    expect(within(hero).queryByText('READY FOR RELEASE')).toBeNull();
    expect(within(hero).getByRole('link', { name: 'sourcing/award' }).getAttribute('href')).toContain(
      'sourcing%2Faward',
    );
    expect(within(hero).getByText('RELEASE APPROVED')).toBeTruthy();
    expect(within(hero).getByText(/never approve a release/)).toBeTruthy();
    expect(screen.getByText('Manual validation').parentElement!.textContent).toContain('1/1');
  });

  it('lists feature health and opens a feature’s suites', async () => {
    mockApi({ 'GET /api/executive': exec });
    render(<ExecutiveSection />);
    const t = await screen.findByRole('table', { name: 'Feature health' });
    expect(within(t).getByRole('link', { name: 'auth' }).getAttribute('href')).toBe('#/suites?id=auth%2Fsign-in');
    expect(within(t).getByRole('link', { name: 'sourcing' }).getAttribute('href')).toBe('#/suites?feature=sourcing');
    const row = within(t).getByRole('link', { name: 'sourcing' }).closest('tr')!;
    expect(within(row).getByText('Fail')).toBeTruthy();
    expect(within(row).getByText('No CI run')).toBeTruthy();
    expect(within(row).getByText('None required')).toBeTruthy();
  });
});

describe('release decision panel', () => {
  it('needs an explicit confirmation to approve, and a reason to reject', async () => {
    const calls = mockApi({ 'GET /api/release': info(), 'POST /api/release/decisions': info({ state: 'approved' }) });
    render(<ReleaseApprovalPanel kind="suite" id="auth/sign-in" />);
    const approve = await screen.findByRole('button', { name: /Approve release/ });
    const reject = screen.getByRole('button', { name: /Reject release/ });
    expect((approve as HTMLButtonElement).disabled).toBe(true);
    expect((reject as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: /I approve the release of auth\/sign-in on build #3/ }));
    expect((approve as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(approve);
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({
      scopeKind: 'suite',
      scopeId: 'auth/sign-in',
      decision: 'approve',
      confirm: true,
    });
    await userEvent.type(screen.getByRole('textbox', { name: /Reason/ }), 'Blocked by a defect.');
    expect((screen.getByRole('button', { name: /Reject release/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows why a person cannot decide, and the decision history', async () => {
    mockApi({
      'GET /api/release': info({
        state: 'outdated',
        label: 'RELEASE APPROVAL OUTDATED',
        detail: 'Approved by Lead Person on build #2; the latest execution is on build #3. A new approval is needed.',
        can: { approve: false, reject: false },
        lockedReason: 'Only a Test Lead records the final release decision (release.approve).',
        history: [
          {
            decisionId: 1,
            scopeKind: 'suite',
            scopeId: 'auth/sign-in',
            decision: 'approved',
            buildRef: 'b'.repeat(40),
            buildNo: 2,
            readinessStatus: 'ready',
            readinessLabel: 'READY FOR RELEASE',
            blockers: [],
            exceptionCount: 0,
            reason: null,
            decidedBy: 'Lead Person',
            decidedAt: '2026-12-17T09:00:00Z',
          },
        ],
      }),
    });
    render(<ReleaseApprovalPanel kind="suite" id="auth/sign-in" />);
    expect(await screen.findByText('RELEASE APPROVAL OUTDATED')).toBeTruthy();
    expect(screen.getByText(/Only a Test Lead/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve release/ })).toBeNull();
    expect(screen.getByText(/Decision history \(1\)/)).toBeTruthy();
  });
});
