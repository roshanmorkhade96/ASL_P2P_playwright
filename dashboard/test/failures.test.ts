// Phase 6: failure classification and signatures, agent analytics, audit trail and approvals.
import { describe, expect, it } from 'vitest';
import type { TestCaseSummary } from '../shared/types.ts';
import { agentAnalytics } from '../server/agents/analytics.ts';
import { approvals, auditEvents, caseApproval } from '../server/audit/queries.ts';
import { openDb, type Db } from '../server/db/index.ts';
import {
  classify,
  evidenceOf,
  failingFile,
  fingerprint,
  normalise,
  RULE_SUMMARY,
} from '../server/failures/classify.ts';
import { failureIntelligence } from '../server/failures/queries.ts';
import { refreshSignatures } from '../server/failures/store.ts';

// The two real failure shapes recorded so far (paths shortened).
const ASSERT_MSG = 'Error: expect(received).toBeGreaterThanOrEqual(expected)';
const ASSERT_STACK = `  47 |       expect(before.pending - after.pending).toBeLessThanOrEqual(value + tolerance);
> 48 |       expect(before.remaining.IT - after.remaining.IT).toBeGreaterThanOrEqual(value - tolerance);
     |                                                        ^

Error: expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 39100
Received:    NaN
    at D:\\repo\\tests\\approvals\\shared-state-isolated.spec.ts:48:56`;
const NET_MSG = 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://p2p.example.test/login';
const NET_STACK = `Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://p2p.example.test/login
Call log:
  - navigating to "https://p2p.example.test/login", waiting until "load"

    at LoginPage.goto (D:\\repo\\src\\pages\\BasePage.ts:20:21)
    at D:\\repo\\tests\\auth\\sign-in.spec.ts:11:21`;

describe('classify', () => {
  it('names the rule and the text it matched', () => {
    expect(classify(NET_MSG, NET_STACK)).toEqual({
      category: 'network',
      rule: expect.stringContaining('"net::ERR_NAME_NOT_RESOLVED"') as string,
    });
    expect(classify(ASSERT_MSG, ASSERT_STACK).category).toBe('assertion');
  });

  it('prefers a locator problem over the timeout it caused', () => {
    const msg = 'Error: expect(locator).toBeVisible() failed';
    const stack =
      "Locator: getByRole('button', { name: 'Continue' })\nExpected: visible\nTimeout: 5000ms\nError: element(s) not found";
    expect(classify(msg, stack).category).toBe('locator');
    expect(classify('Test timeout of 30000ms exceeded.', null).category).toBe('timeout');
  });

  it('ignores the quoted source lines of the code frame', () => {
    // The code frame quotes an expect(...) line, but the error itself is a TypeError.
    const stack = "> 12 |   expect(total).toBe(3);\nTypeError: Cannot read properties of undefined (reading 'x')";
    expect(classify(null, stack).category).toBe('automation');
    expect(classify('Something odd', '> 3 | net::ERR_FAILED in a comment').category).toBe('unknown');
  });

  it('never calls a failure a product defect', () => {
    for (const m of [NET_MSG, ASSERT_MSG, 'Error: 500 Internal Server Error', 'Product broke', ''])
      expect(classify(m, null).category).not.toBe('product');
    expect(RULE_SUMMARY.find((r) => r.category === 'product')?.rule).toMatch(/Never assigned automatically/);
  });
});

describe('fingerprint', () => {
  it('removes variable parts but keeps the host name as written', () => {
    expect(normalise('at https://p2p.example.test/login?x=1 PR-2026-0042 €29,700.00 in 5000ms')).toBe(
      'at https://p2p.example.test PR-<n> <money> in <n>ms',
    );
  });

  it('groups the same failure and separates different ones', () => {
    const a = fingerprint('assertion', ASSERT_MSG, ASSERT_STACK);
    expect(a).toBe(
      'assertion | Error: expect(received).toBeGreaterThanOrEqual(expected) | at tests/approvals/shared-state-isolated.spec.ts',
    );
    expect(fingerprint('assertion', ASSERT_MSG, ASSERT_STACK.replace('39100', '41250'))).toBe(a);
    expect(
      fingerprint('assertion', ASSERT_MSG, ASSERT_STACK.replace('approvals\\shared-state', 'budget\\other')),
    ).not.toBe(a);
    // An unreachable server is one cause for every test: no file in the fingerprint.
    expect(fingerprint('network', NET_MSG, NET_STACK)).toBe(
      fingerprint('network', NET_MSG, NET_STACK.replace('auth\\sign-in', 'budget\\x')),
    );
  });

  it('finds the repository frame, never one inside node_modules', () => {
    expect(failingFile(NET_STACK)).toBe('src/pages/BasePage.ts');
    expect(failingFile('at x (D:\\r\\node_modules\\pw\\src\\a.ts:1:2)\n at D:\\r\\tests\\a.spec.ts:4:5')).toBe(
      'tests/a.spec.ts',
    );
  });

  it('quotes the evidence lines of the error', () => {
    expect(evidenceOf(ASSERT_STACK)).toEqual([
      'Failing line: expect(before.remaining.IT - after.remaining.IT).toBeGreaterThanOrEqual(value - tolerance);',
      'Expected: >= 39100',
      'Received: NaN',
    ]);
    expect(evidenceOf(NET_STACK)).toContain(
      'Call log: navigating to "https://p2p.example.test/login", waiting until "load"',
    );
  });
});

function seedRuns(db: Db) {
  const run = (id: string, at: string) =>
    db
      .prepare(
        `INSERT INTO test_run (run_id, source, started_at, ingested_at, status) VALUES (?, 'local', ?, ?, 'complete')`,
      )
      .run(id, at, at);
  const result = (run: string, title: string, project: string, status: string, msg?: string, stack?: string) =>
    Number(
      db
        .prepare(
          `INSERT INTO test_result (run_id, case_id, title, project, status, error_message, error_stack, history_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(run, title.split(' ')[0], title, project, status, msg ?? null, stack ?? null, `${title}|${project}`)
        .lastInsertRowid,
    );
  run('r1', '2026-12-14T08:00:00.000Z');
  run('r2', '2026-12-15T08:00:00.000Z');
  run('r3', '2026-12-16T08:00:00.000Z');
  result('r1', 'SGN-01 requester', 'chromium', 'passed');
  result('r1', 'BUD-03 approve', 'chromium', 'failed', ASSERT_MSG, ASSERT_STACK);
  result('r2', 'SGN-01 requester', 'chromium', 'failed', NET_MSG, NET_STACK);
  result('r2', 'SGN-02 budget', 'chromium', 'failed', NET_MSG, NET_STACK.replace('sign-in', 'other'));
  result('r2', 'BUD-03 approve', 'chromium', 'failed', ASSERT_MSG, ASSERT_STACK.replace('39100', '41000'));
  result('r3', 'SGN-01 requester', 'chromium', 'passed');
  const flaky = result('r3', 'SGN-02 budget', 'chromium', 'passed');
  db.prepare(
    `INSERT INTO test_attempt (uuid, run_id, result_id, status, error_message) VALUES ('a1', 'r3', ?, 'failed', ?)`,
  ).run(flaky, 'Test timeout of 30000ms exceeded.');
  db.prepare(`INSERT INTO test_attempt (uuid, run_id, result_id, status) VALUES ('a2', 'r3', ?, 'passed')`).run(flaky);
}

describe('failure signatures and intelligence', () => {
  it('backfills signatures, counts occurrences and stays correct when results change', () => {
    const { db } = openDb(':memory:');
    seedRuns(db);
    expect(refreshSignatures(db)).toEqual({ results: 4, signatures: 2 });
    const sigs = db
      .prepare('SELECT category, occurrences, first_seen, last_seen FROM failure_signature ORDER BY category')
      .all();
    expect(sigs).toEqual([
      {
        category: 'assertion',
        occurrences: 2,
        first_seen: '2026-12-14T08:00:00.000Z',
        last_seen: '2026-12-15T08:00:00.000Z',
      },
      {
        category: 'network',
        occurrences: 2,
        first_seen: '2026-12-15T08:00:00.000Z',
        last_seen: '2026-12-15T08:00:00.000Z',
      },
    ]);
    // A run removed (or re-ingested without the failure) leaves no stale counts or empty signatures.
    db.prepare(`DELETE FROM test_result WHERE run_id = 'r2'`).run();
    expect(refreshSignatures(db)).toEqual({ results: 1, signatures: 1 });
  });

  it('groups failures with their rule, evidence and what happened since', () => {
    const { db } = openDb(':memory:');
    seedRuns(db);
    refreshSignatures(db);
    const fi = failureIntelligence(db);
    expect(fi.failedResults).toBe(4);
    expect(fi.byCategory).toEqual([
      { category: 'network', groups: 1, occurrences: 2 },
      { category: 'assertion', groups: 1, occurrences: 2 },
    ]);
    const net = fi.groups.find((g) => g.category === 'network')!;
    expect(net).toMatchObject({ occurrences: 2, runs: 1, projects: ['chromium'], passedSince: 2, notRunSince: 0 });
    expect(net.rule).toMatch(/net::ERR_NAME_NOT_RESOLVED/);
    const assertion = fi.groups.find((g) => g.category === 'assertion')!;
    expect(assertion).toMatchObject({ occurrences: 2, runs: 2, passedSince: 0, notRunSince: 1 });
    expect(assertion.evidence).toContain('Received: NaN');
    expect(fi.perRun.map((r) => r.counts)).toEqual([{ assertion: 1 }, { network: 2, assertion: 1 }, {}]);

    // SGN-01 passed, failed, passed; SGN-02 failed, then passed only after a retry.
    expect(fi.intermittent.map((t) => [t.caseId, t.flips, t.sequence.map((x) => x.status)])).toEqual([
      ['SGN-01', 2, ['passed', 'failed', 'passed']],
      ['SGN-02', 1, ['failed', 'passed']],
    ]);
    expect(fi.intermittent[1].sequence.map((x) => x.retried)).toEqual([false, true]);
    expect(fi.retriedPasses).toMatchObject([{ caseId: 'SGN-02', category: 'timeout' }]);

    expect(failureIntelligence(db, { category: 'network' }).groups).toHaveLength(1);
    expect(failureIntelligence(db, { q: 'bud-03' }).groups.map((g) => g.category)).toEqual(['assertion']);
  });

  it('reports nothing, not zeros dressed as data, when no run is recorded', () => {
    const { db } = openDb(':memory:');
    const fi = failureIntelligence(db);
    expect(fi).toMatchObject({ runsConsidered: 0, failedResults: 0, groups: [], intermittent: [], retriedPasses: [] });
  });
});

describe('agent analytics', () => {
  it('adds up tokens only where they were reported, and says how many', () => {
    const { db } = openDb(':memory:');
    const exec = (id: string, agent: string, status: string, ms: number | null, tokens: number | null) =>
      db
        .prepare(
          `INSERT INTO agent_execution (execution_id, agent_name, status, started_at, duration_ms, tool_calls, tool_failures, input_tokens, output_tokens)
           VALUES (?, ?, ?, ?, ?, 2, 1, ?, ?)`,
        )
        .run(id, agent, status, `2026-12-1${id.length}T10:00:00.000Z`, ms, tokens, tokens);
    exec('e', 'playwright-test-healer', 'completed', 1000, 100);
    exec('ee', 'playwright-test-healer', 'completed', 3000, null);
    exec('eee', 'playwright-test-healer', 'failed', null, null);
    exec('eeee', 'Explore', 'running', null, null);
    db.prepare(
      `INSERT INTO tool_execution (tool_execution_id, tool_name, status, started_at, error_message) VALUES
       ('t1', 'Edit', 'completed', '2026-12-10T00:00:00Z', NULL), ('t2', 'Edit', 'failed', '2026-12-11T00:00:00Z', 'old string not found'),
       ('t3', 'Write', 'started', '2026-12-11T00:00:00Z', NULL)`,
    ).run();
    db.prepare(
      `INSERT INTO agent_event (event_id, ts, received_at, event_type) VALUES ('x', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', 'agent_started')`,
    ).run();
    const a = agentAnalytics(db);
    const healer = a.agents.find((x) => x.agentName === 'playwright-test-healer')!;
    expect(healer).toMatchObject({
      executions: 3,
      completed: 2,
      failed: 1,
      successRate: 66.7,
      avgDurationMs: 2000,
      medianDurationMs: 2000,
      toolCalls: 6,
      toolFailures: 3,
      inputTokens: 100,
      withTokens: 1,
    });
    expect(a.agents.find((x) => x.agentName === 'Explore')).toMatchObject({
      running: 1,
      successRate: null,
      inputTokens: null,
      withTokens: 0,
    });
    expect(a.tools.find((t) => t.toolName === 'Edit')).toMatchObject({
      calls: 2,
      failed: 1,
      lastError: 'old string not found',
    });
    expect(a.tools.find((t) => t.toolName === 'Write')).toMatchObject({ unfinished: 1 });
    expect(a.perDay.reduce((n, d) => n + d.executions, 0)).toBe(4);
  });
});

const summary = (id: string, status: string | null, approved: string | null): TestCaseSummary => ({
  id,
  title: `${id} title`,
  status,
  priority: 'High',
  requirement: null,
  feature: 'auth/sign-in',
  featureTitle: 'Sign-in',
  file: 'test-cases/auth/sign-in.md',
  line: 1,
  automatedIn: null,
  approved,
  dataImpact: null,
  automationState: 'not-automated',
  linkedTests: [],
});

describe('approvals', () => {
  const today = '2026-12-16';
  it('shows the Approved field verbatim and parses only the documented form', () => {
    const c = caseApproval(summary('SGN-01', 'Automated', 'alex, 2026-12-01'), new Set(), today);
    expect(c).toMatchObject({
      approvedField: 'alex, 2026-12-01',
      approver: 'alex',
      approvedOn: '2026-12-01',
      issues: [],
    });
    const loose = caseApproval(summary('SGN-07', 'Approved', 'approved by the team'), new Set(), today);
    expect(loose).toMatchObject({ approver: null, approvedOn: null, approvedField: 'approved by the team' });
    expect(loose.issues).toEqual(['The Approved field is not in the "<name>, <YYYY-MM-DD>" form']);
  });

  it('flags approved cases without a record, future dates and drafts with an approval', () => {
    expect(caseApproval(summary('A', 'Approved', '—'), new Set(), today).issues).toEqual([
      'Status is Approved, but the Approved field records no approver or date',
    ]);
    expect(caseApproval(summary('B', 'Automated', null), new Set(), today).issues).toHaveLength(1);
    expect(caseApproval(summary('C', 'Approved', 'sam, 2027-01-01'), new Set(), today).issues).toEqual([
      'The approval date 2027-01-01 is in the future',
    ]);
    expect(caseApproval(summary('D', 'Draft', 'sam, 2026-12-01'), new Set(), today).issues).toEqual([
      'An approval is recorded, but the status is Draft',
    ]);
    expect(caseApproval(summary('E', 'Draft', '—'), new Set(['test-cases/auth/sign-in.md']), today)).toMatchObject({
      issues: [],
      fileUncommitted: true,
    });
  });

  it('lists gate questions from the hook as recorded, with their state', () => {
    const { db } = openDb(':memory:');
    db.prepare(
      `INSERT INTO approval (workflow_id, gate, question, options_json, decision, actor, requested_at, decided_at, source) VALUES
       (NULL, 'Gate 1', 'Approve these cases?', '["Approve","Change"]', 'Approve', 'user in the Claude Code session', '2026-12-16T10:00:00Z', '2026-12-16T10:01:00Z', 'hook'),
       (NULL, 'Gate 2', 'Approve the plan?', '[]', NULL, NULL, '2026-12-16T11:00:00Z', NULL, 'hook'),
       (NULL, 'Gate 3', 'Apply?', 'not json', '(no answer: question failed)', NULL, '2026-12-16T09:00:00Z', '2026-12-16T09:00:05Z', 'hook')`,
    ).run();
    const a = approvals(
      db,
      [summary('SGN-01', 'Automated', 'alex, 2026-12-01'), summary('SGN-02', 'Approved', '—')],
      [],
      true,
      new Date('2026-12-16T12:00:00Z'),
    );
    expect(a.gates.map((g) => [g.gate, g.state])).toEqual([
      ['Gate 2', 'pending'],
      ['Gate 1', 'answered'],
      ['Gate 3', 'no-answer'],
    ]);
    expect(a.gates[1].options).toEqual(['Approve', 'Change']);
    expect(a.gates[2].options).toEqual([]);
    expect(a.gateCounts).toEqual({ pending: 1, answered: 1, noAnswer: 1 });
    expect(a.caseCounts).toEqual({ recorded: 1, approvedStatus: 2, missingApproval: 1, otherIssues: 0 });
  });

  it('filters dashboard actions', () => {
    const { db } = openDb(':memory:');
    const ins = db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, detail) VALUES (?, ?, 'dashboard-user', 'human', 'dashboard', ?, ?)`,
    );
    ins.run('2026-12-16T10:00:00Z', 'tests.run.start', 'SGN-01', 'chromium');
    ins.run('2026-12-16T10:05:00Z', 'tests.run.end', 'SGN-01', 'exit 0');
    ins.run('2026-12-16T11:00:00Z', 'integration.check', 'github', 'not configured');
    const all = auditEvents(db);
    expect(all.total).toBe(3);
    expect(all.events[0].action).toBe('integration.check'); // newest first
    expect(all.actions).toEqual(['integration.check', 'tests.run.end', 'tests.run.start']);
    expect(auditEvents(db, { action: 'tests.run.end' }).events).toHaveLength(1);
    expect(auditEvents(db, { q: 'sgn-01' }).total).toBe(2);
    expect(auditEvents(db, { q: '100%_' }).total).toBe(0);
    expect(auditEvents(db, { from: '2026-12-16T10:30:00Z' }).total).toBe(1);
  });
});
