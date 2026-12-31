// @vitest-environment jsdom
// v2 Phase 3 screens: change requests (diff, decide, withdraw), raising a request, roles and permissions.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  AuthState,
  ChangeRequestInfo,
  ChangeRequestsView,
  PermissionMatrix,
  RequirementDetail,
} from '@shared/types';
import { RolesAndPermissions } from '../../web/src/components/RolesAndPermissions';
import { AuthProvider } from '../../web/src/lib/auth';
import { lineDiff } from '../../web/src/lib/diff';
import { ChangesPanel, RequestChange } from '../../web/src/pages/ChangeRequests';
import { mockApi } from './helpers';

const auth = (userId: number, role: 'test_lead' | 'senior_qa' | 'tester', permissions: string[]): AuthState => ({
  accountsExist: true,
  user: { userId, username: 'u', displayName: 'Some Person', role, roleLabel: role, permissions },
});
const LEAD = auth(1, 'test_lead', ['change.decide', 'change.request', 'permissions.manage']);
const TESTER = auth(3, 'tester', ['change.request']);
const render_ = (ui: React.ReactNode) => render(<AuthProvider>{ui}</AuthProvider>);

const detail = { reqId: 'REQ-2026-001', state: 'active', stages: [] } as unknown as RequirementDetail;

const cr = (over: Partial<ChangeRequestInfo>): ChangeRequestInfo => ({
  crId: 4,
  reqId: 'REQ-2026-001',
  kind: 'case',
  artifactId: 'RSE-01',
  baseVersion: 1,
  baseHash: 'h1',
  baseContent: '### RSE-01 — Raise\n- The total is €20.00.',
  reason: 'VAT must be shown.',
  proposedContent: '### RSE-01 — Raise\n- The total is €20.00 including VAT.',
  status: 'open',
  requestedBy: 'Tester Person',
  requestedByUserId: 3,
  requestedByRole: 'tester',
  requestedAt: '2026-12-18T10:00:00Z',
  decidedBy: null,
  decidedAt: null,
  decisionComment: null,
  resultVersion: null,
  outdated: false,
  ...over,
});
const view = (requests: ChangeRequestInfo[]): ChangeRequestsView => ({
  reqId: 'REQ-2026-001',
  requests,
  counts: { open: requests.filter((r) => r.status === 'open').length, approved: 0, rejected: 0, withdrawn: 0 },
});

describe('line diff', () => {
  it('marks removed and added lines and keeps the rest', () => {
    expect(lineDiff('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'add', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
  });
});

describe('Change requests tab', () => {
  it('shows the proposal as a diff and lets a Test Lead approve, but asks a reason to reject', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements/REQ-2026-001/change-requests': view([cr({})]),
      'POST /api/requirements/REQ-2026-001/change-requests/4/decision': view([cr({ status: 'approved' })]),
    });
    render_(<ChangesPanel detail={detail} onDone={() => undefined} />);
    const diff = await screen.findByLabelText('Changes from version 1 to proposal');
    expect(within(diff).getByText(/Removed:/).parentElement!.textContent).toContain('The total is €20.00.');
    expect(within(diff).getByText(/Added:/).parentElement!.textContent).toContain('including VAT');
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull(); // not the requester
    await userEvent.click(screen.getByRole('button', { name: /Reject/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Say why/);
    await userEvent.click(screen.getByRole('button', { name: 'Approve CR-4' }));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ decision: 'approve', comment: '' });
  });

  it('lets the requester withdraw, offers no decision to a Tester, and blocks approving an outdated request', async () => {
    mockApi({
      'GET /api/auth/me': TESTER,
      'GET /api/requirements/REQ-2026-001/change-requests': view([cr({ outdated: true })]),
    });
    render_(<ChangesPanel detail={detail} onDone={() => undefined} />);
    expect(await screen.findByRole('button', { name: /Withdraw/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/changed after this request was raised/);
  });
});

describe('Request a change', () => {
  it('sends the reason, the version seen and the proposed text', async () => {
    const calls = mockApi({
      'GET /api/auth/me': TESTER,
      'POST /api/requirements/REQ-2026-001/change-requests': { crId: 7 },
    });
    render_(
      <RequestChange
        reqId="REQ-2026-001"
        kind="case"
        artifactId="RSE-01"
        version={2}
        contentHash="h2"
        content={'### RSE-01 — Raise\n- old'}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Request a change/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Say why/);
    await userEvent.type(screen.getByLabelText('Reason (required)'), 'Wrong total');
    await userEvent.click(screen.getByRole('checkbox'));
    const text = screen.getByLabelText(/Proposed text/);
    await userEvent.clear(text);
    await userEvent.type(text, '### RSE-01 — Raise{enter}- new');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      kind: 'case',
      artifactId: 'RSE-01',
      contentHash: 'h2',
      reason: 'Wrong total',
      proposedContent: '### RSE-01 — Raise\n- new',
    });
    expect(await screen.findByText(/CR-7 raised/)).toBeTruthy();
  });

  it('is not offered without the permission', async () => {
    mockApi({ 'GET /api/auth/me': auth(3, 'tester', []) });
    render_(
      <RequestChange
        reqId="REQ-2026-001"
        kind="plan"
        artifactId="REQ-2026-001"
        version={1}
        contentHash="h"
        content="x"
      />,
    );
    await screen.findByText((_, el) => el === document.body);
    expect(screen.queryByRole('button', { name: /Request a change/ })).toBeNull();
  });
});

const cell = (granted: boolean, changeable: boolean) => ({ granted, byDefault: granted, changeable, changed: null });
const MATRIX: PermissionMatrix = {
  roles: [
    { role: 'test_lead', label: 'Test Lead', rank: 3 },
    { role: 'senior_qa', label: 'Senior QA', rank: 2 },
    { role: 'tester', label: 'Tester', rank: 1 },
  ],
  permissions: [
    {
      key: 'review.comment',
      label: 'Comment on plans and cases',
      group: 'Reviews',
      roles: { test_lead: cell(true, false), senior_qa: cell(true, true), tester: cell(false, true) },
    },
    {
      key: 'case.decide',
      label: 'Approve test cases',
      group: 'Approvals',
      roles: { test_lead: cell(true, false), senior_qa: cell(false, true), tester: cell(false, false) },
    },
  ],
  history: [],
  people: null,
};

describe('Roles and permissions', () => {
  it('lets a Test Lead change a role with a reason; approvals for a Tester are not offered', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/governance/permissions': MATRIX,
      'POST /api/governance/permissions': { changed: true },
    });
    render_(<RolesAndPermissions />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Comment on plans and cases for Tester' }));
    expect(screen.getByLabelText('Approve test cases for Tester: no')).toBeTruthy(); // never a checkbox
    await userEvent.click(screen.getByRole('button', { name: /Save change/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Give a reason/);
    await userEvent.type(screen.getByLabelText('Reason (required)'), 'Testers review this sprint');
    await userEvent.click(screen.getByRole('button', { name: /Save change/ }));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      role: 'tester',
      permission: 'review.comment',
      granted: true,
      reason: 'Testers review this sprint',
    });
  });

  it('is read-only for others', async () => {
    mockApi({ 'GET /api/auth/me': TESTER, 'GET /api/governance/permissions': MATRIX });
    render_(<RolesAndPermissions />);
    expect(await screen.findByText('Only a Test Lead can change permissions.')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
