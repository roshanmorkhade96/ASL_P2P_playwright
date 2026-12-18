// @vitest-environment jsdom
// v2 Phase 6 screen: Manual Validation — a tester's task (automation hidden, result and evidence), the lead's scope view
// (release status, why each case is selected, calculating a sample), and decisions that never mark a failure passed.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthState, ManualScopeView, ManualTaskDetail, ManualTaskInfo, ReleaseReadiness } from '@shared/types';
import { AuthProvider } from '../../web/src/lib/auth';
import { ManualValidationPage } from '../../web/src/pages/ManualValidation';
import { mockApi } from './helpers';

const auth = (role: 'test_lead' | 'tester', permissions: string[]): AuthState => ({
  accountsExist: true,
  user: { userId: role === 'tester' ? 3 : 1, username: role, displayName: role, role, roleLabel: role, permissions },
});
const TESTER = auth('tester', ['manual.execute']);
const LEAD = auth('test_lead', [
  'manual.policy',
  'manual.assign',
  'manual.resolve',
  'release.exception',
  'manual.execute',
]);

const task: ManualTaskInfo = {
  taskId: 7,
  sampleId: 2,
  scopeKind: 'suite',
  scopeId: 'requisitions/raise',
  caseId: 'RQS-01',
  caseTitle: 'Raise with one line',
  feature: 'requisitions',
  priority: 'High',
  reasons: ['High-priority critical flow', 'Covers feature requisitions'],
  assignee: { userId: 3, name: 'Tester Person' },
  assignedBy: 'Lead Person',
  assignedAt: '2026-12-18T09:00:00Z',
  dueAt: '2026-12-21T09:00:00Z',
  overdue: false,
  startedAt: '2026-12-18T10:00:00Z',
  status: 'in_progress',
  latestResult: null,
  resultCount: 0,
  automation: null,
  automationHidden: true,
  resolution: null,
  exception: null,
  evidenceCount: 0,
  caseChanged: false,
};

const detail: ManualTaskDetail = {
  ...task,
  case: {
    file: 'test-cases/requisitions/raise.md',
    status: 'Automated',
    dataImpact: 'Creates records',
    startingPoint: 'Signed in as Requester.',
    steps: ['Raise a requisition with one line.'],
    expected: ['The total is shown.'],
    notes: null,
    missing: false,
  },
  results: [],
  resolutions: [],
  evidence: [],
  exceptions: [],
  can: { start: false, submit: true, attach: true, resolve: false, except: false, assign: false },
  evidenceRule: 'failed',
};

const readiness: ReleaseReadiness = {
  status: 'blocked_mismatch',
  label: 'BLOCKED – RESULT MISMATCH',
  blockers: [
    {
      status: 'blocked_mismatch',
      label: 'BLOCKED – RESULT MISMATCH',
      detail: 'Manual and automation results disagree: RQS-01',
    },
  ],
  exceptions: [],
  notes: ['Final release approval is not assessed yet (Phase 8).'],
};

const policy = {
  policyId: null,
  percent: 10,
  eligibility: 'critical' as const,
  perFeature: true,
  includeFailing: true,
  includeChanged: true,
  dueDays: 3,
  evidenceRequired: 'failed' as const,
  setBy: null,
  setAt: null,
  reason: null,
};

const scope = (withSample: boolean): ManualScopeView => ({
  scopeKind: 'suite',
  scopeId: 'requisitions/raise',
  title: 'Raise a requisition',
  policy,
  preview: {
    eligible: [
      {
        id: 'RQS-01',
        title: 'Raise with one line',
        feature: 'requisitions',
        priority: 'High',
        criticality: 'Critical',
      },
    ],
    requiredCount: 1,
    selected: [{ id: 'RQS-01', reasons: ['High-priority critical flow', 'Covers feature requisitions'] }],
    notes: [],
  },
  sample: withSample
    ? {
        sampleId: 2,
        scopeKind: 'suite',
        scopeId: 'requisitions/raise',
        status: 'open',
        policy: { ...policy },
        eligibleCount: 1,
        requiredCount: 1,
        population: [{ id: 'RQS-01', priority: 'High', criticality: 'Critical' }],
        buildId: null,
        buildNo: null,
        createdBy: 'Lead Person',
        createdAt: '2026-12-18T08:00:00Z',
        lockedAt: '2026-12-18T10:00:00Z',
        supersededAt: null,
        supersededBy: null,
        supersedeReason: null,
        tasks: [
          { ...task, status: 'mismatch', automationHidden: false, automation: { status: 'passed', projects: [] } },
        ],
        progress: { selected: 1, withResult: 1, passed: 0, failed: 0, blocked: 0, mismatch: 1, open: 0, overdue: 0 },
      }
    : null,
  previousSamples: [],
  readiness: withSample
    ? readiness
    : { ...readiness, status: 'blocked_manual_pending', label: 'BLOCKED – MANUAL VALIDATION PENDING', blockers: [] },
  populationChanged: false,
  cannotSample: null,
  assignees: [{ userId: 3, name: 'Tester Person', role: 'tester' }],
  can: { sample: true, assign: true, resolve: true, except: true },
});

const page = (q: string) =>
  render(
    <AuthProvider>
      <ManualValidationPage params={new URLSearchParams(q)} />
    </AuthProvider>,
  );

describe('Manual Validation', () => {
  it("shows a tester the case's steps with the automation result hidden, and records their result", async () => {
    const calls = mockApi({
      'GET /api/auth/me': TESTER,
      'GET /api/manual/tasks/7': detail,
      'POST /api/manual/tasks/7/results': { ...task, status: 'failed' },
    });
    page('task=7');
    expect(await screen.findByText('Raise a requisition with one line.')).toBeTruthy();
    expect(screen.getByText(/Hidden until a manual result is submitted/)).toBeTruthy();
    expect(screen.getByText(/High-priority critical flow · Covers feature requisitions/)).toBeTruthy();
    expect(screen.getByText(/changes shared demo data/)).toBeTruthy();
    expect(screen.getByText(/attach at least one file before submitting a failed result/)).toBeTruthy();
    expect(screen.getByText('Attach evidence')).toBeTruthy();

    const submit = screen.getByRole('button', { name: 'Submit result' });
    expect((submit as HTMLButtonElement).disabled).toBe(true); // the actual result is required
    await userEvent.click(screen.getByRole('radio', { name: 'Failed' }));
    await userEvent.type(screen.getByLabelText('Actual result (required)'), 'No total shown.');
    await userEvent.type(screen.getByLabelText('Defect raised (Jira key or link)'), 'P2P-12');
    await userEvent.click(submit);
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.path).toBe('/api/manual/tasks/7/results');
    expect(post.body).toMatchObject({ outcome: 'failed', actualResult: 'No total shown.', defectRef: 'P2P-12' });
    // No decision controls for a tester.
    expect(screen.queryByText('Decide on this result')).toBeNull();
  });

  it('lets a lead see the release status and calculate the sample (a new one needs a reason)', async () => {
    let withSample = false;
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/manual/scope': () => scope(withSample),
      'POST /api/manual/samples': () => {
        withSample = true;
        return scope(true).sample;
      },
    });
    page('kind=suite&id=requisitions/raise');
    expect(await screen.findByText('BLOCKED – MANUAL VALIDATION PENDING')).toBeTruthy();
    expect(screen.getByText('1 eligible critical-flow case(s) → 1 required (10%, rounded up)')).toBeTruthy();
    const preview = screen.getByRole('table');
    expect(within(preview).getByText('High-priority critical flow · Covers feature requisitions')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /Calculate sample/ }));
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/manual/samples',
      body: { scopeKind: 'suite', scopeId: 'requisitions/raise' },
    });
    expect(await screen.findByText('Sample 2')).toBeTruthy();
    expect(screen.getAllByText('BLOCKED – RESULT MISMATCH').length).toBeGreaterThan(0);
    expect(screen.getByText('Mismatch')).toBeTruthy();
    // Recalculating needs a reason.
    expect((screen.getByRole('button', { name: /Calculate a new sample/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers a lead "confirm", "retest" or an explicit exception — never "mark passed"', async () => {
    const failed: ManualTaskDetail = {
      ...detail,
      status: 'mismatch',
      automationHidden: false,
      automation: { status: 'passed', projects: [] },
      latestResult: {
        resultId: 4,
        outcome: 'failed',
        actualResult: 'No total shown.',
        notes: null,
        environment: 'QA',
        defectRef: null,
        tester: 'Tester Person',
        submittedAt: '2026-12-18T11:00:00Z',
        caseChanged: false,
        automationAtSubmit: { status: 'passed', projects: [] },
      },
      can: { start: false, submit: false, attach: false, resolve: true, except: true, assign: false },
    };
    failed.results = [failed.latestResult!];
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/manual/tasks/7': failed,
      'POST /api/manual/tasks/7/exception': failed,
    });
    page('task=7');
    expect(await screen.findByText('Decide on this result')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm the failure' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask for a retest' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /pass/i })).toBeNull();

    const authorize = screen.getByRole('button', { name: 'Authorize exception' }) as HTMLButtonElement;
    await userEvent.type(
      screen.getByLabelText('Reason (required, recorded in the audit)'),
      'Known issue accepted for release.',
    );
    expect(authorize.disabled).toBe(true); // needs the explicit checkbox
    await userEvent.click(screen.getByRole('checkbox', { name: /I authorize releasing despite this mismatch result/ }));
    await userEvent.click(authorize);
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/manual/tasks/7/exception',
      body: { authorize: true, reason: 'Known issue accepted for release.' },
    });
  });
});
