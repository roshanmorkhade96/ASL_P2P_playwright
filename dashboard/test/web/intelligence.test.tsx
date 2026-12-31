// @vitest-environment jsdom
// v2 Phase 9 screens: defect links on failure groups, defects and gaps on Traceability, the notification feed and its
// rules (Test Lead only), and the release history.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthState, DefectsView, NotificationsView, ReleaseHistory } from '@shared/types';
import { DefectLinks } from '../../web/src/components/DefectLinks';
import { AuthProvider } from '../../web/src/lib/auth';
import { DefectsSection } from '../../web/src/pages/Defects';
import { ReleaseHistorySection } from '../../web/src/pages/Builds';
import { NotificationBell, NotificationsPage } from '../../web/src/pages/Notifications';
import { mockApi } from './helpers';

const auth = (role: 'test_lead' | 'tester', permissions: string[]): AuthState => ({
  accountsExist: true,
  user: { userId: 1, username: role, displayName: role, role, roleLabel: role, permissions },
});
const withAuth = (ui: React.ReactNode) => render(<AuthProvider>{ui}</AuthProvider>);

const DEFECTS: DefectsView = {
  generatedAt: '2026-12-18T10:00:00Z',
  jiraConnected: true,
  defects: [
    {
      ref: 'P2P-42',
      kind: 'jira',
      url: 'https://jira.example/browse/P2P-42',
      jira: {
        summary: 'Submit shows twice',
        status: 'In Progress',
        type: 'Bug',
        priority: null,
        assignee: null,
        syncedAt: '2026-12-18T09:00:00Z',
      },
      sources: [
        {
          kind: 'failure',
          caseId: null,
          failure: { signatureId: 1, category: 'locator', message: 'strict mode', caseIds: ['RQS-01'] },
          by: 'Tester Person',
          at: '2026-12-18T09:30:00Z',
          note: null,
        },
      ],
      cases: ['RQS-01'],
      requirements: ['REQ-01'],
      features: ['requisitions'],
      latest: [{ caseId: 'RQS-01', project: 'chromium', status: 'failed', runId: 'local:1', at: null, buildNo: 3 }],
      firstAt: '2026-12-18T09:30:00Z',
      lastAt: '2026-12-18T09:30:00Z',
    },
  ],
  gaps: {
    failuresWithoutDefect: [
      {
        signatureId: 2,
        category: 'timeout',
        message: 'Timeout 5000ms exceeded',
        lastSeen: '2026-12-18T08:00:00Z',
        occurrences: 3,
        tests: 1,
        caseIds: ['RQS-02'],
      },
    ],
    casesWithoutRequirement: [{ caseId: 'RQS-03', title: 'x', status: 'Draft', feature: 'requisitions/raise' }],
    requirementsWithoutCoverage: [{ id: 'REQ-02', title: 'Reports', source: 'document', cases: 0, eligible: 0 }],
  },
  notes: ['Defects come only from what people recorded.'],
};

const NOTES: NotificationsView = {
  since: '2026-12-18T08:00:00Z',
  total: 1,
  channels: { dashboard: true, email: true, teams: false },
  items: [
    {
      id: 1,
      event: 'ci_failed',
      label: 'CI failed',
      severity: 'critical',
      title: 'CI run failed: 1 of 20 tests on main',
      body: null,
      link: '/runs?run=gha%3A1%3A1',
      subject: 'gha:1:1',
      occurredAt: '2026-12-18T09:00:00Z',
      createdAt: '2026-12-18T09:01:00Z',
      deliveries: [{ channel: 'email', status: 'sent', detail: null, at: '2026-12-18T09:01:00Z' }],
    },
  ],
  rules: [
    {
      event: 'ci_failed',
      label: 'CI failed',
      severity: 'critical',
      enabled: true,
      channels: ['dashboard'],
      isDefault: true,
      changedBy: null,
      changedAt: null,
      unavailable: [],
    },
  ],
};

describe('defect links (Phase 9)', () => {
  it('asks a signed-out person to sign in, and lets a permitted person link a defect', async () => {
    mockApi({ 'GET /api/auth/me': { accountsExist: true, user: null } });
    const { unmount } = withAuth(
      <DefectLinks target={{ targetKind: 'signature', signatureId: 1 }} defects={[]} onChange={() => undefined} />,
    );
    expect(await screen.findByText(/sign in to link a defect/)).toBeTruthy();
    unmount();

    let changed = 0;
    const calls = mockApi({
      'GET /api/auth/me': auth('tester', ['defect.link']),
      'POST /api/defects/links': { linkId: 1 },
    });
    withAuth(
      <DefectLinks
        target={{ targetKind: 'signature', signatureId: 1 }}
        defects={[]}
        onChange={() => {
          changed++;
        }}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Link defect/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Defect (Jira key or URL)' }), 'P2P-42');
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      targetKind: 'signature',
      signatureId: 1,
      action: 'link',
      defectRef: 'P2P-42',
    });
    expect(changed).toBe(1);
  });
});

describe('defects on the Traceability page (Phase 9)', () => {
  it('lists each defect with its Jira status, cases and latest executions, and the gaps', async () => {
    mockApi({ 'GET /api/defects': DEFECTS });
    render(<DefectsSection />);
    const table = await screen.findByRole('table', { name: 'Defects and what they are linked to' });
    expect(within(table).getByRole('link', { name: 'P2P-42' }).getAttribute('href')).toBe(
      'https://jira.example/browse/P2P-42',
    );
    expect(within(table).getByText('In Progress')).toBeTruthy();
    expect(within(table).getByText(/Linked to a failure \(Locator\) · Tester Person/)).toBeTruthy();
    const gaps = screen.getByRole('region', { name: 'Defect and coverage gaps' });
    expect(within(gaps).getByText(/Still failing, no defect linked \(1\)/)).toBeTruthy();
    expect(within(gaps).getByRole('link', { name: 'RQS-03' })).toBeTruthy();
    expect(within(gaps).getByText(/REQ-02/)).toBeTruthy();
  });
});

describe('notifications (Phase 9)', () => {
  it('shows the feed with deliveries, and read-only rules for someone who is not a Test Lead', async () => {
    mockApi({ 'GET /api/notifications': NOTES, 'GET /api/auth/me': auth('tester', []) });
    withAuth(<NotificationsPage />);
    const feed = await screen.findByRole('region', { name: 'Notification feed' });
    expect(
      within(feed)
        .getByRole('link', { name: /CI run failed/ })
        .getAttribute('href'),
    ).toBe('#/runs?run=gha%3A1%3A1');
    expect(within(feed).getByText('Email: sent')).toBeTruthy();
    const rules = screen.getByRole('region', { name: 'Notification rules' });
    expect(within(rules).getByText(/Only a Test Lead can change these/)).toBeTruthy();
    expect((within(rules).getByRole('checkbox', { name: 'CI failed: Email' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('lets a Test Lead turn on email for an event', async () => {
    const calls = mockApi({
      'GET /api/notifications': NOTES,
      'GET /api/auth/me': auth('test_lead', ['notifications.manage']),
      'POST /api/notifications/rules': NOTES.rules,
    });
    withAuth(<NotificationsPage />);
    const box = await screen.findByRole('checkbox', { name: 'CI failed: Email' });
    await screen.findByText(/Changes are audited/);
    await userEvent.click(box);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      event: 'ci_failed',
      enabled: true,
      channels: ['dashboard', 'email'],
    });
  });

  it('the bell counts notifications not seen in this browser', async () => {
    localStorage.removeItem('qa-notifications-seen');
    mockApi({ 'GET /api/notifications': NOTES });
    render(<NotificationBell />);
    expect(await screen.findByRole('link', { name: 'Notifications: 1 new' })).toBeTruthy();
  });
});

describe('release history (Phase 9)', () => {
  it('shows totals, decisions per month and each decision with its build', async () => {
    const h: ReleaseHistory = {
      generatedAt: '2026-12-18T10:00:00Z',
      totals: {
        decisions: 2,
        approved: 1,
        rejected: 1,
        superseded: 1,
        scopes: 1,
        currentlyApproved: 1,
        currentlyRejected: 0,
        medianLeadTimeHours: 24,
      },
      months: [{ month: '2026-12', approved: 1, rejected: 1 }],
      decisions: [
        {
          id: 2,
          scopeKind: 'suite',
          scopeId: 'requisitions/raise',
          decision: 'approved',
          buildRef: 'a',
          buildNo: 3,
          readinessLabel: 'READY FOR RELEASE',
          reason: null,
          by: 'Lead Person',
          at: '2026-12-18T09:00:00Z',
          leadTimeHours: 24,
          superseded: false,
        },
        {
          id: 1,
          scopeKind: 'suite',
          scopeId: 'requisitions/raise',
          decision: 'rejected',
          buildRef: 'a',
          buildNo: 3,
          readinessLabel: 'READY FOR RELEASE',
          reason: 'Totals wrong',
          by: 'Lead Person',
          at: '2026-12-17T09:00:00Z',
          leadTimeHours: null,
          superseded: true,
        },
      ],
      note: 'Counts only the decisions Test Leads recorded.',
    };
    mockApi({ 'GET /api/release/history': h });
    render(<ReleaseHistorySection />);
    const table = await screen.findByRole('table', { name: 'Release decisions' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('superseded')).toBeTruthy();
    expect(within(table).getByText('Totals wrong')).toBeTruthy();
    expect(screen.getByText('24 h')).toBeTruthy();
  });
});
