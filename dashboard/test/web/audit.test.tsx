// @vitest-environment jsdom
// Audit & Approvals: case approvals as written with their issues, gate answers, and dashboard actions with filters.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Approvals, AuditEvents, CaseApproval } from '@shared/types';
import { AuditPage } from '../../web/src/pages/Audit';
import { mockApi } from './helpers';

const kase = (caseId: string, status: string, field: string | null, issues: string[] = []): CaseApproval => ({
  caseId,
  title: `${caseId} title`,
  status,
  file: 'test-cases/auth/sign-in.md',
  line: 5,
  approvedField: field,
  approver: field && field.includes(',') ? field.split(',')[0] : null,
  approvedOn: field && field.includes(',') ? field.split(', ')[1] : null,
  issues,
  fileUncommitted: false,
});

const APPROVALS: Approvals = {
  generatedAt: '2026-12-16T12:00:00Z',
  gates: [
    {
      approvalId: 1,
      workflowId: 'wf-1',
      sessionId: 's',
      command: '/new-requirement',
      gate: 'Gate 1',
      header: 'Cases',
      question: 'Approve these 3 cases?',
      options: ['Approve', 'Change'],
      decision: 'Approve',
      actor: 'user in the Claude Code session',
      requestedAt: '2026-12-16T10:00:00Z',
      decidedAt: '2026-12-16T10:01:00Z',
      state: 'answered',
    },
  ],
  gateCounts: { pending: 0, answered: 1, noAnswer: 0 },
  hookInstalled: true,
  cases: [
    kase('SGN-01', 'Automated', 'alex, 2026-12-01'),
    kase('SGN-02', 'Approved', '—', ['Status is Approved, but the Approved field records no approver or date']),
    kase('SGN-03', 'Draft', '—'),
  ],
  caseCounts: { recorded: 1, approvedStatus: 2, missingApproval: 1, otherIssues: 0 },
};

const EVENTS: AuditEvents = {
  events: [
    {
      auditId: 2,
      ts: '2026-12-16T11:00:00Z',
      action: 'ci.import',
      actor: 'dashboard-user',
      actorKind: 'human',
      source: 'dashboard',
      workflowId: null,
      subject: 'acme/qa',
      prevState: null,
      newState: 'ok',
      detail: '3 of 3 workflow run(s) imported',
    },
  ],
  total: 1,
  actions: ['ci.import', 'tests.run.start'],
  sources: ['dashboard'],
};

describe('AuditPage', () => {
  it('starts on the cases with an approval issue and shows the field verbatim', async () => {
    mockApi({ 'GET /api/approvals': APPROVALS, 'GET /api/audit/events': EVENTS });
    render(<AuditPage params={new URLSearchParams()} />);
    const table = await screen.findByRole('table', { name: 'Case approvals' });
    expect(within(table).getAllByRole('row')).toHaveLength(2); // header + SGN-02
    expect(within(table).getByText(/records no approver or date/)).toBeTruthy();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Which cases' }), 'approved');
    expect(within(table).getByText('alex, 2026-12-01')).toBeTruthy();
    expect(within(table).queryByText(/SGN-03/)).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter cases' }), 'alex');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
  });

  it('lists gate questions with their answer and who gave it', async () => {
    mockApi({ 'GET /api/approvals': APPROVALS, 'GET /api/audit/events': EVENTS });
    render(<AuditPage params={new URLSearchParams()} />);
    const gates = await screen.findByRole('table', { name: 'Gate questions and answers' });
    expect(within(gates).getByText('Approve these 3 cases?')).toBeTruthy();
    expect(within(gates).getByText(/by user in the Claude Code session/)).toBeTruthy();
    expect(within(gates).getByRole('link', { name: '/new-requirement' }).getAttribute('href')).toBe(
      '#/workflows?id=wf-1',
    );
  });

  it('says when the hook is not installed instead of showing an empty list', async () => {
    mockApi({
      'GET /api/approvals': { ...APPROVALS, hookInstalled: false, gates: [] },
      'GET /api/audit/events': EVENTS,
    });
    render(<AuditPage params={new URLSearchParams()} />);
    expect(await screen.findByText('The agent event hook is not installed')).toBeTruthy();
  });

  it('filters dashboard actions through the API', async () => {
    const calls = mockApi({ 'GET /api/approvals': APPROVALS, 'GET /api/audit/events': EVENTS });
    const { rerender } = render(<AuditPage params={new URLSearchParams()} />);
    expect(await screen.findByText('3 of 3 workflow run(s) imported', { exact: false })).toBeTruthy();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Action' }), 'ci.import');
    expect(window.location.hash).toBe('#/audit?action=ci.import');
    rerender(<AuditPage params={new URLSearchParams('action=ci.import')} />);
    await screen.findByText('1 of 1');
    expect(calls.map((c) => c.path)).toContain('/api/audit/events?action=ci.import');
    // Nothing on the page writes: no POST, PUT or DELETE was sent.
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });
});
