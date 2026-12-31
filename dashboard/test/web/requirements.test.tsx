// @vitest-environment jsdom
// Requirement Studio: list, role-aware controls, creating from pasted text, and the 14-stage lifecycle on the detail view.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthState, LifecycleStage, RequirementDetail, RequirementSummary } from '@shared/types';
import { AuthProvider } from '../../web/src/lib/auth';
import { RequirementsPage } from '../../web/src/pages/Requirements';
import { mockApi } from './helpers';

const LEAD: AuthState = {
  accountsExist: true,
  user: {
    userId: 1,
    username: 'lead',
    displayName: 'Lead Person',
    role: 'test_lead',
    roleLabel: 'Test Lead',
    permissions: ['requirement.create', 'requirement.version', 'requirement.edit', 'requirement.state'],
  },
};
const TESTER: AuthState = {
  accountsExist: true,
  user: {
    userId: 2,
    username: 't',
    displayName: 'Tester Person',
    role: 'tester',
    roleLabel: 'Tester',
    permissions: [],
  },
};

const person = { userId: 1, displayName: 'Lead Person', role: 'test_lead' as const };
const SUMMARY: RequirementSummary = {
  reqId: 'REQ-2026-001',
  title: 'Raise a requisition',
  project: 'ASL P2P',
  feature: 'requisitions',
  jiraKey: null,
  appUrl: null,
  state: 'active',
  currentVersion: 1,
  testLead: person,
  createdBy: person,
  createdAt: '2026-12-18T09:00:00Z',
  updatedAt: '2026-12-18T09:00:00Z',
  currentStage: { key: 'analysis', label: 'Requirement analysis', status: 'pending' },
  stagesDone: 1,
  stagesTotal: 14,
};

const LABELS = [
  'Requirement upload',
  'Requirement analysis',
  'Planner execution',
  'Test plan approval',
  'Test case generation',
  'Test case approval',
  'Automation generation',
  'Code review',
  'Quality validation',
  'Build creation',
  'CI execution',
  'Manual validation',
  'Result reconciliation',
  'Final release approval',
];
const stages: LifecycleStage[] = LABELS.map((label, i) => ({
  key: `s${i}`,
  ordinal: i + 1,
  label,
  status: i === 0 ? 'completed' : 'pending',
  ownerKind: 'human',
  owner: i === 0 ? 'Lead Person' : 'Test Lead',
  startedAt: null,
  completedAt: i === 0 ? '2026-12-18T09:00:00Z' : null,
  note: null,
}));

const DETAIL: RequirementDetail = {
  ...SUMMARY,
  stages,
  versions: [
    {
      version: 1,
      sourceKind: 'text',
      docName: 'pasted-text.txt',
      mediaType: 'text/plain',
      byteSize: 40,
      sha256: 'a'.repeat(64),
      hasOriginal: true,
      textChars: 40,
      textNote: null,
      changeNote: null,
      uploadedBy: person,
      uploadedAt: '2026-12-18T09:00:00Z',
    },
  ],
  activity: [
    {
      auditId: 1,
      ts: '2026-12-18T09:00:00Z',
      action: 'requirement.create',
      actor: 'Lead Person',
      actorKind: 'human',
      prevState: null,
      newState: 'v1',
      detail: 'pasted-text.txt',
      reason: null,
    },
  ],
  mcpCalls: { planner: 0, caseWriter: 0, generator: 0, healer: 0 },
};

const page = (params = '') =>
  render(
    <AuthProvider>
      <RequirementsPage params={new URLSearchParams(params)} />
    </AuthProvider>,
  );

describe('Requirement Studio', () => {
  it('lists requirements with their current stage; a Tester sees no "New requirement"', async () => {
    mockApi({ 'GET /api/auth/me': TESTER, 'GET /api/requirements': [SUMMARY] });
    page();
    const row = (await screen.findByRole('link', { name: 'REQ-2026-001' })).closest('tr')!;
    expect(within(row).getByText('Requirement analysis')).toBeTruthy();
    expect(within(row).getByText('1/14')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /New requirement/ })).toBeNull();
    expect(screen.getByText(/a Test Lead adds them/)).toBeTruthy();
  });

  it('lets a Test Lead create a requirement from pasted text', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements': [],
      'GET /api/people': [person],
      'GET /api/test-cases': { cases: [{ feature: 'requisitions' }] },
      'POST /api/requirements': DETAIL,
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: /New requirement/ }));
    await userEvent.type(screen.getByLabelText('Title'), 'Raise a requisition');
    await userEvent.click(screen.getByLabelText('Paste text'));
    await userEvent.type(screen.getByLabelText(/Requirement text/), 'The requester can raise a requisition.');
    await userEvent.click(screen.getByRole('button', { name: /Create requirement/ }));
    await screen.findByText('All requirements', {}, { timeout: 100 }).catch(() => undefined);
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({
      title: 'Raise a requisition',
      project: 'ASL P2P',
      source: { kind: 'text', text: 'The requester can raise a requisition.' },
    });
    expect(window.location.hash).toBe('#/requirements?id=REQ-2026-001');
  });

  it('shows all 14 lifecycle stages, the document text, versions and activity', async () => {
    mockApi({
      'GET /api/auth/me': TESTER,
      'GET /api/requirements/REQ-2026-001': DETAIL,
      'GET /api/requirements/REQ-2026-001/versions/1': {
        reqId: 'REQ-2026-001',
        version: 1,
        docName: 'pasted-text.txt',
        text: 'The requester can raise a requisition.',
        textNote: null,
      },
    });
    page('id=REQ-2026-001');
    const list = await screen.findByRole('list', { name: 'Lifecycle stages' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(14);
    expect(within(list).getByText('Requirement analysis').closest('li')?.getAttribute('aria-current')).toBe('step');
    expect(await screen.findByText('The requester can raise a requisition.')).toBeTruthy();
    expect(screen.getByText('requirement.create')).toBeTruthy();
    expect(screen.queryByText('Test Lead actions')).toBeNull(); // a Tester gets no change controls
  });
});
