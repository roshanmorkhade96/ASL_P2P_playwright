// @vitest-environment jsdom
// Requirement detail tabs (v2 Phase 2): plan review with the planner's real output, bulk case review, the timeline.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuthState, CasesView, LifecycleStage, PlanView, RequirementDetail, TimelineStage } from '@shared/types';
import { AuthProvider } from '../../web/src/lib/auth';
import { CasesPanel, PlanPanel, TimelinePanel } from '../../web/src/pages/RequirementLifecycle';
import { mockApi } from './helpers';

const auth = (role: 'test_lead' | 'senior_qa' | 'tester', permissions: string[]): AuthState => ({
  accountsExist: true,
  user: { userId: 1, username: 'u', displayName: 'Some Person', role, roleLabel: role, permissions },
});
const LEAD = auth('test_lead', ['plan.decide', 'case.decide', 'review.comment', 'analysis.approve']);
const TESTER = auth('tester', []);

const KEYS = [
  'upload',
  'analysis',
  'planning',
  'plan_approval',
  'case_generation',
  'case_approval',
  'automation',
  'code_review',
  'quality',
  'build',
  'ci_execution',
  'manual_validation',
  'reconciliation',
  'release',
];
const stages = (over: Record<string, LifecycleStage['status']>): LifecycleStage[] =>
  KEYS.map((key, i) => ({
    key,
    ordinal: i + 1,
    label: key,
    status: over[key] ?? (i < 3 ? 'completed' : 'pending'),
    ownerKind: 'human',
    owner: null,
    startedAt: null,
    completedAt: null,
    note: null,
  }));

const person = { userId: 1, displayName: 'Lead Person', role: 'test_lead' as const };
const detail = (over: Record<string, LifecycleStage['status']>): RequirementDetail => ({
  reqId: 'REQ-2026-001',
  title: 'Raise',
  project: 'ASL P2P',
  feature: null,
  jiraKey: null,
  appUrl: null,
  state: 'active',
  currentVersion: 1,
  testLead: person,
  createdBy: person,
  createdAt: '2026-12-18T09:00:00Z',
  updatedAt: '2026-12-18T09:00:00Z',
  currentStage: null,
  stagesDone: 3,
  stagesTotal: 14,
  versions: [],
  stages: stages(over),
  activity: [],
  mcpCalls: { planner: 0, caseWriter: 0, generator: 0, healer: 0 },
});

const PLAN: PlanView = {
  reqId: 'REQ-2026-001',
  file: 'test-plans/REQ-2026-001.md',
  exists: true,
  command: '/plan-requirement REQ-2026-001',
  status: 'Draft',
  approved: '—',
  version: 2,
  contentHash: 'hash-v2',
  text: '# Test plan\n\n## Scenarios\n| S-01 |',
  sections: [
    { name: 'Business rules', present: true, items: 3 },
    { name: 'Ambiguities', present: false, items: 0 },
  ],
  scenarios: 4,
  reviewHistory: [],
  approvedHash: null,
  approvedVersion: null,
  changedAfterApproval: false,
  versions: [
    { version: 2, contentHash: 'hash-v2', firstSeenAt: '2026-12-18T10:00:00Z', decisions: [] },
    {
      version: 1,
      contentHash: 'hash-v1',
      firstSeenAt: '2026-12-18T09:30:00Z',
      decisions: ['request_changes by Lead Person'],
    },
  ],
  runs: [
    {
      workflowId: 'wf-1',
      command: '/plan-requirement',
      status: 'completed',
      statusReason: null,
      startedAt: '2026-12-18T09:20:00Z',
      endedAt: '2026-12-18T09:29:00Z',
      executions: [
        {
          executionId: 'e1',
          agentName: 'playwright-test-planner',
          status: 'completed',
          toolCalls: 17,
          toolFailures: 0,
          startedAt: null,
          endedAt: null,
        },
      ],
      files: [{ path: 'test-plans/REQ-2026-001.md', kind: 'plan' }],
    },
  ],
  decisions: [],
};

const render_ = (ui: React.ReactNode) => render(<AuthProvider>{ui}</AuthProvider>);

describe('Test plan tab', () => {
  it("shows the planner's real run and output, and approves the version on screen", async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements/REQ-2026-001/plan': PLAN,
      'POST /api/requirements/REQ-2026-001/plan/decision': PLAN,
    });
    render_(<PlanPanel detail={detail({ plan_approval: 'waiting_approval' })} onDone={() => undefined} />);
    expect(await screen.findByText('playwright-test-planner')).toBeTruthy();
    expect(screen.getByText('17 tool calls')).toBeTruthy();
    expect(screen.getByText(/Files written: test-plans\/REQ-2026-001.md/)).toBeTruthy();
    expect(screen.getByLabelText('present')).toBeTruthy();
    expect(screen.getByLabelText('missing')).toBeTruthy();
    expect(screen.getByText('4 scenario(s) in the table.')).toBeTruthy();

    // reject without a comment is stopped in the page
    await userEvent.click(screen.getByRole('button', { name: /Reject/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Write a comment first/);
    await userEvent.click(screen.getByRole('button', { name: /Approve plan/ }));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({ decision: 'approve', comment: '', contentHash: 'hash-v2' });
  });

  it('gives a Tester no review controls, and shows the command to run when there is no plan yet', async () => {
    mockApi({
      'GET /api/auth/me': TESTER,
      'GET /api/requirements/REQ-2026-001/plan': { ...PLAN, exists: false, runs: [], text: null, version: null },
    });
    render_(<PlanPanel detail={detail({})} onDone={() => undefined} />);
    expect(await screen.findByText('/plan-requirement REQ-2026-001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(
      screen.getByText(
        (_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('No /plan-requirement run recorded'),
      ),
    ).toBeTruthy();
  });
});

const CASES: CasesView = {
  reqId: 'REQ-2026-001',
  command: '/write-cases REQ-2026-001',
  stageStatus: 'waiting_approval',
  cases: ['RSE-01', 'RSE-02'].map((id, i) => ({
    id,
    title: `${id} title`,
    status: 'Draft',
    priority: 'High',
    criticality: i === 0 ? 'Critical' : 'Normal',
    file: 'test-cases/requisitions/raise.md',
    version: 1,
    contentHash: `h-${id}`,
    approvedHash: null,
    changedAfterApproval: i === 1,
    settled: false,
    content: `### ${id}\n**Steps:** ...`,
    lastDecision: null,
  })),
  counts: { total: 2, approved: 0, rejected: 0, open: 2, changedAfterApproval: 1 },
  runs: [],
  decisions: [],
  scopeLock: null,
};

describe('Test cases tab', () => {
  it('approves selected cases in bulk with the content each reviewer saw', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements/REQ-2026-001/cases': CASES,
      'POST /api/requirements/REQ-2026-001/cases/decision': CASES,
    });
    render_(
      <CasesPanel
        detail={detail({ plan_approval: 'completed', case_generation: 'completed', case_approval: 'waiting_approval' })}
        onDone={() => undefined}
      />,
    );
    expect(await screen.findByText('RSE-01 title')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/1 approved case\(s\) were changed afterwards/);
    expect(screen.getByText('Critical')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('Select all cases'));
    expect(screen.getByText('2 selected: RSE-01, RSE-02')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Approve 2 cases/ }));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      decision: 'approve',
      comment: '',
      cases: { 'RSE-01': 'h-RSE-01', 'RSE-02': 'h-RSE-02' },
    });
  });
});

describe('Timeline tab', () => {
  it('lists the 14 stages and opens one to show its runs, decisions and files', async () => {
    const tl: TimelineStage[] = stages({ plan_approval: 'completed' }).map((s) => ({
      ...s,
      runs: s.key === 'planning' ? PLAN.runs : [],
      decisions:
        s.key === 'plan_approval'
          ? [
              {
                decisionId: 1,
                kind: 'plan',
                artifactId: 'REQ-2026-001',
                version: 2,
                contentHash: 'h',
                decision: 'approve',
                comment: null,
                at: '2026-12-18T10:00:00Z',
                by: 'Lead Person',
                byRole: 'test_lead',
              },
            ]
          : [],
      artifacts: s.key === 'plan_approval' ? ['test-plans/REQ-2026-001.md'] : [],
    }));
    mockApi({ 'GET /api/auth/me': LEAD, 'GET /api/requirements/REQ-2026-001/timeline': tl });
    render_(<TimelinePanel detail={detail({})} />);
    const list = await screen.findByRole('list', { name: 'Workflow timeline' });
    expect(within(list).getAllByRole('button', { expanded: false })).toHaveLength(14);
    await userEvent.click(within(list).getByRole('button', { name: /plan_approval/ }));
    expect(screen.getByText('Lead Person')).toBeTruthy();
    expect(screen.getByRole('button', { name: /test-plans\/REQ-2026-001.md/ })).toBeTruthy();
  });
});
