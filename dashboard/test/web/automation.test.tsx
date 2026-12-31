// @vitest-environment jsdom
// v2 Phase 4 screens: Code Changes & Review (groups, side-by-side diff, decisions, quality checks) and the requirement's
// Automation tab.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  AuthState,
  AutomationView,
  CodeChangeFile,
  CodeChangesView,
  CodeFileDetail,
  QualityRunInfo,
  RequirementDetail,
} from '@shared/types';
import { AuthProvider } from '../../web/src/lib/auth';
import { sideBySide, lineDiff } from '../../web/src/lib/diff';
import { AutomationPanel, CodeChangesPage } from '../../web/src/pages/CodeChanges';
import { mockApi } from './helpers';

const auth = (role: 'test_lead' | 'tester', permissions: string[]): AuthState => ({
  accountsExist: true,
  user: { userId: 1, username: 'u', displayName: 'Some Person', role, roleLabel: role, permissions },
});
const LEAD = auth('test_lead', ['code.review', 'review.comment', 'quality.run']);
const TESTER = auth('tester', ['runs.start']);

const file = (over: Partial<CodeChangeFile>): CodeChangeFile => ({
  path: 'tests/requisitions/raise.spec.ts',
  changeType: 'added',
  contentHash: 'a'.repeat(64),
  staged: false,
  area: 'Spec',
  feature: 'requisitions',
  caseIds: ['RSE-01'],
  reqIds: ['REQ-2026-001'],
  agent: 'playwright-test-generator',
  workflowId: 'w1',
  command: '/automate-requirement',
  writtenAt: '2026-12-18T10:00:00Z',
  review: 'pending',
  lastDecision: null,
  qualityRun: null,
  reviewer: 'Lead Person',
  ...over,
});
const run = (over: Partial<QualityRunInfo> = {}): QualityRunInfo => ({
  runId: 7,
  reqId: 'REQ-2026-001',
  status: 'failed',
  note: null,
  headSha: 'abc',
  startedBy: 'Lead Person',
  startedAt: '2026-12-18T10:05:00Z',
  endedAt: '2026-12-18T10:06:00Z',
  checks: [
    {
      key: 'typecheck',
      label: 'Typecheck',
      status: 'passed',
      summary: 'No type errors.',
      output: '',
      findings: [],
      durationMs: 1200,
    },
    {
      key: 'framework',
      label: 'Page Object and framework rules',
      status: 'failed',
      summary: '1 rule break(s).',
      output: null,
      findings: [
        {
          file: 'tests/requisitions/raise.spec.ts',
          line: 3,
          message: 'raw selector in a spec; use a page object locator',
        },
      ],
      durationMs: 5,
    },
  ],
  files: [{ path: 'tests/requisitions/raise.spec.ts', contentHash: 'a'.repeat(64) }],
  ...over,
});
const view = (files: CodeChangeFile[], latest: QualityRunInfo | null = null): CodeChangesView => ({
  reqId: null,
  files,
  counts: { added: 1, modified: 1, deleted: 0, unchanged: 0, toReview: 2, approved: 0 },
  latestQuality: latest,
  qualityRunning: null,
});
const detail = (f: CodeChangeFile): CodeFileDetail => ({
  file: f,
  head: 'export class RaisePage {}\n',
  index: null,
  working: 'export class RaisePage {\n  readonly total = 1;\n}\n',
  tooLarge: false,
  commits: [{ sha: 'abcdef1234', at: '2026-12-01T10:00:00Z', author: 'Dev', subject: 'Add RaisePage' }],
  reviews: [],
  agentWrites: [
    {
      workflowId: 'w1',
      command: '/automate-requirement',
      agent: 'playwright-test-generator',
      reqId: 'REQ-2026-001',
      at: '2026-12-18T10:00:00Z',
    },
  ],
});

const render_ = (ui: React.ReactNode) => render(<AuthProvider>{ui}</AuthProvider>);

describe('side-by-side diff pairing', () => {
  it('puts removed lines left, their replacements right, with each side’s own line numbers', () => {
    const rows = sideBySide(lineDiff('a\nb\nc', 'a\nB\nB2\nc'));
    expect(
      rows.map((r) => [r.left?.no ?? null, r.left?.text ?? null, r.right?.no ?? null, r.right?.text ?? null]),
    ).toEqual([
      [1, 'a', 1, 'a'],
      [2, 'b', 2, 'B'],
      [null, null, 3, 'B2'],
      [3, 'c', 4, 'c'],
    ]);
  });
});

describe('Code Changes & Review page', () => {
  const spec = file({});
  const page = file({
    path: 'src/pages/RaisePage.ts',
    changeType: 'modified',
    area: 'Page object',
    caseIds: [],
    contentHash: 'b'.repeat(64),
  });

  it('groups files, shows quality findings, and approves a file with the hash that was reviewed', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements': [],
      'GET /api/code-changes': view([spec, page], run()),
      'GET /api/code-changes/file': detail(page),
      'POST /api/code-changes/decision': { staged: ['src/pages/RaisePage.ts'] },
    });
    render_(<CodeChangesPage params={new URLSearchParams('file=src/pages/RaisePage.ts')} />);
    expect(await screen.findByRole('region', { name: 'New files' })).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Modified files' })).getByText('src/pages/RaisePage.ts'),
    ).toBeTruthy();

    // Quality: the failed framework check opens to its finding.
    await userEvent.click(screen.getByRole('button', { name: /Page Object and framework rules/ }));
    expect(screen.getByText(/raw selector in a spec/)).toBeTruthy();

    // Side by side.
    await userEvent.click(await screen.findByRole('button', { name: 'Side by side' }));
    const table = screen.getByRole('table', { name: /side by side/ });
    expect(within(table).getByText(/readonly total = 1;/)).toBeTruthy();

    // Reject needs a comment; approve sends the exact hash.
    const reject = screen.getAllByRole('button', { name: /Reject/ })[0];
    expect((reject as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getAllByRole('button', { name: /Approve and stage/ })[0]);
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toMatchObject({ decision: 'approve', files: { 'src/pages/RaisePage.ts': 'b'.repeat(64) } });
    expect(await screen.findByText(/Approved and staged 1 file\(s\). Nothing was committed./)).toBeTruthy();
  });

  it('starts a quality run only when a person asks, and hides review controls from a Tester', async () => {
    const calls = mockApi({
      'GET /api/auth/me': TESTER,
      'GET /api/requirements': [],
      'GET /api/code-changes': view([spec]),
      'GET /api/code-changes/file': detail(spec),
    });
    render_(<CodeChangesPage params={new URLSearchParams(`file=${spec.path}`)} />);
    expect(await screen.findByText('Your role cannot run the checks.')).toBeTruthy();
    expect(await screen.findByText('Your role cannot review code.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve and stage/ })).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('runs the checks when the button is pressed', async () => {
    const calls = mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements': [],
      'GET /api/code-changes': view([spec]),
      'POST /api/quality/runs': { runId: 8 },
    });
    render_(<CodeChangesPage params={new URLSearchParams()} />);
    expect(calls.some((c) => c.path.startsWith('/api/quality/runs'))).toBe(false);
    await userEvent.click(await screen.findByRole('button', { name: /Run quality checks/ }));
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/api/quality/runs', body: { reqId: null } });
  });
});

describe('Automation tab', () => {
  it('shows the commands, cases with their tests, and failures with categories', async () => {
    const v: AutomationView = {
      reqId: 'REQ-2026-001',
      command: '/automate-requirement REQ-2026-001',
      healCommand: '/heal-tests REQ-2026-001',
      cases: [
        {
          id: 'RSE-01',
          title: 'Raise with one line',
          status: 'Automated',
          criticality: 'Critical',
          priority: 'High',
          tests: [{ file: 'tests/requisitions/raise.spec.ts', title: 'RSE-01 raise', projects: ['chromium'] }],
        },
        {
          id: 'RSE-02',
          title: 'Quantity zero',
          status: 'Approved',
          criticality: 'Normal',
          priority: 'Medium',
          tests: [],
        },
      ],
      testsError: null,
      runs: [],
      healRuns: [],
      failures: [
        {
          caseId: 'RSE-01',
          title: 'RSE-01 raise',
          specFile: 'tests/requisitions/raise.spec.ts',
          project: 'chromium',
          status: 'failed',
          error: 'locator.click: Timeout 5000ms exceeded',
          category: 'locator',
          rule: 'locator text',
          runId: 'local:1',
          runAt: '2026-12-18T11:00:00Z',
        },
      ],
      failuresFromRun: { runId: 'local:1', at: '2026-12-18T11:00:00Z', source: 'local' },
    };
    mockApi({
      'GET /api/auth/me': LEAD,
      'GET /api/requirements/REQ-2026-001/automation': v,
      'GET /api/code-changes': view([file({})]),
    });
    render_(<AutomationPanel detail={{ reqId: 'REQ-2026-001' } as RequirementDetail} />);
    expect(await screen.findByText('/automate-requirement REQ-2026-001')).toBeTruthy();
    expect(screen.getByText('/heal-tests REQ-2026-001')).toBeTruthy();
    expect(screen.getByText(/1 of 2 approved case\(s\) have a test/)).toBeTruthy();
    expect(screen.getByText('not automated yet')).toBeTruthy();
    expect(screen.getByText(/Timeout 5000ms exceeded/)).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'tests/requisitions/raise.spec.ts' })).toBeTruthy();
  });
});
