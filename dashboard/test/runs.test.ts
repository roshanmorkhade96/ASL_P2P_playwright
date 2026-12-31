// Run history: Allure parsing, ingestion into SQLite, queries, report files and the guarded run control.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LinkedTest, TestCaseSummary } from '../shared/types.ts';
import { openDb } from '../server/db/index.ts';
import { groupAttempts, looksLikeListing, parseAttempt, specOf } from '../server/runs/allure.ts';
import { RunIngestor } from '../server/runs/ingest.ts';
import { analytics, caseHistory, listRuns, resultDetail, runDetail } from '../server/runs/queries.ts';
import { junitSummary, reportFiles } from '../server/runs/reports.ts';
import { argsFor, planRun, TestRunner } from '../server/runs/runner.ts';
import { tempRepo } from './helpers.ts';

const T0 = Date.parse('2026-12-15T08:00:00.000Z');
let roots: string[] = [];
afterEach(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
  roots = [];
});

interface Res {
  uuid: string;
  name: string;
  project?: string;
  status: string;
  start: number;
  stop: number;
  message?: string;
  trace?: string;
  attachments?: { name: string; source: string; type: string }[];
  tags?: string[];
  file?: string;
}

/** An allure-playwright result file, in the shape it writes. */
function allureJson(r: Res) {
  const project = r.project ?? 'chromium';
  return {
    uuid: r.uuid,
    name: r.name,
    historyId: `${r.name}:hid`,
    status: r.status,
    statusDetails: r.message ? { message: r.message, trace: r.trace ?? r.message } : {},
    stage: 'finished',
    steps: [],
    attachments: r.attachments ?? [],
    parameters: [{ name: 'Project', value: project }],
    labels: [{ name: 'host', value: 'x' }, ...(r.tags ?? []).map((t) => ({ name: 'tag', value: t }))],
    links: [],
    start: r.start,
    stop: r.stop,
    fullName: `${r.file ?? 'auth/sign-in.spec.ts'} › Suite › ${r.name}`,
  };
}

function setup(env: NodeJS.ProcessEnv = {}) {
  const root = tempRepo({ 'README.md': 'x' });
  roots.push(root);
  const dir = path.join(root, 'allure-results');
  fs.mkdirSync(dir, { recursive: true });
  const { db } = openDb(':memory:');
  const ingestor = new RunIngestor(db, root, { quietMs: 20_000, env });
  const write = (...rs: Res[]) => {
    for (const r of rs) fs.writeFileSync(path.join(dir, `${r.uuid}-result.json`), JSON.stringify(allureJson(r)));
  };
  const clear = () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
  };
  return { root, dir, db, ingestor, write, clear };
}

const res = (uuid: string, name: string, status: string, at: number, extra: Partial<Res> = {}): Res => ({
  uuid,
  name,
  status,
  start: T0 + at * 1000,
  stop: T0 + at * 1000 + 2000,
  ...extra,
});
/** What a test listing with the configured reporters leaves behind. */
const phantom = (uuid: string, name: string, at: number, project = 'chromium'): Res => ({
  uuid,
  name,
  status: 'skipped',
  start: T0 + at * 1000,
  stop: T0 + at * 1000,
  project,
});

describe('allure parsing', () => {
  it('maps the spec path and reads project, tags and attachments', () => {
    const a = parseAttempt(
      allureJson(
        res('u1', 'SGN-01 x', 'failed', 0, {
          tags: ['creates-data'],
          attachments: [{ name: 'screenshot', source: 's.png', type: 'image/png' }],
        }),
      ),
    )!;
    expect(a).toMatchObject({
      project: 'chromium',
      status: 'failed',
      tags: ['creates-data'],
      specFile: 'tests/auth/sign-in.spec.ts',
    });
    expect(a.attachments).toEqual([{ name: 'screenshot', source: 's.png', type: 'image/png' }]);
    expect(specOf('approvals\\x.spec.ts › S › t')).toBe('tests/approvals/x.spec.ts');
    expect(parseAttempt({ name: 'no uuid' })).toBeNull();
  });

  it('ignores listing phantoms next to real results, and projects that never ran', () => {
    const attempts = [
      res('a', 'SGN-01 ok', 'passed', 0),
      phantom('b', 'SGN-01 ok', 600), // listing later on
      phantom('c', 'SGN-01 ok', 601, 'firefox'), // firefox never ran in this run
      phantom('d', 'SGN-02 never ran', 602),
    ].map((r) => parseAttempt(allureJson(r))!);
    const results = groupAttempts(attempts);
    expect(results.map((r) => [r.title, r.project, r.final.status, r.attempts.length])).toEqual([
      ['SGN-01 ok', 'chromium', 'passed', 1],
      ['SGN-02 never ran', 'chromium', 'skipped', 1],
    ]);
    expect(looksLikeListing(attempts)).toBe(false);
    expect(looksLikeListing(attempts.filter((a) => a.status === 'skipped'))).toBe(true);
  });

  it('marks a pass after a failed attempt as flaky', () => {
    const [r] = groupAttempts(
      [res('1', 'SGN-03 t', 'failed', 0), res('2', 'SGN-03 t', 'passed', 5)].map((x) => parseAttempt(allureJson(x))!),
    );
    expect(r).toMatchObject({ flaky: true, caseId: 'SGN-03' });
    expect(r.final.status).toBe('passed');
  });
});

describe('run ingestion', () => {
  it('waits for the quiet period, then records the run once', () => {
    const h = setup();
    h.write(res('u1', 'SGN-01 a', 'passed', 0), res('u2', 'SGN-02 b', 'failed', 3, { message: 'Error: boom' }));
    expect(h.ingestor.ingest({ now: Date.now() }).state).toBe('in-progress');
    const out = h.ingestor.ingest({ now: Date.now() + 60_000 });
    expect(out).toMatchObject({ state: 'recorded', created: true, results: 2 });
    expect(h.ingestor.ingest({ now: Date.now() + 60_000 })).toMatchObject({ state: 'unchanged' });
    const [run] = listRuns(h.db);
    expect(run).toMatchObject({
      runId: 'local:2026-12-15T08:00:00.000Z',
      trigger: 'local',
      total: 2,
      passed: 1,
      failed: 1,
      passRate: 50,
      branch: null,
      durationMs: 5000,
    });
    expect(run.contextNote).toMatch(/not recorded/);
  });

  it("records the browser runtime written during the run, and ignores an older run's files", () => {
    const h = setup();
    h.write(res('u1', 'SGN-01 a', 'passed', 0), res('u2', 'SGN-01 a', 'passed', 1, { project: 'firefox' }));
    const rt = (name: string, project: string, at: number, version: string) =>
      fs.writeFileSync(
        path.join(h.dir, name),
        JSON.stringify({
          kind: 'qa-runtime',
          v: 1,
          project,
          browserName: project,
          browserVersion: version,
          appVersion: '0.1.3',
          capturedAt: new Date(T0 + at * 1000).toISOString(),
        }),
      );
    rt('qa-runtime.chromium.0.json', 'chromium', -2, '131.0');
    rt('qa-runtime.chromium.1.json', 'chromium', -1, '131.1');
    rt('qa-runtime.firefox.0.json', 'firefox', -3 * 3600, '120.0'); // left from an old run
    h.ingestor.ingest({ force: true });
    const [run] = listRuns(h.db);
    expect(
      h.db.prepare('SELECT project, browser_version, app_version FROM run_runtime WHERE run_id = ?').all(run.runId),
    ).toEqual([{ project: 'chromium', browser_version: '131.1', app_version: '0.1.3' }]);
  });

  it('never records a listing, and updates the same run when results are added', () => {
    const h = setup();
    h.write(phantom('p1', 'SGN-01 a', 0), phantom('p2', 'SGN-02 b', 0));
    expect(h.ingestor.ingest({ force: true })).toMatchObject({ state: 'ignored' });
    expect(listRuns(h.db)).toHaveLength(0);

    h.clear();
    h.write(res('u1', 'SGN-01 a', 'passed', 0));
    h.ingestor.ingest({ force: true });
    h.write(res('u2', 'SGN-02 b', 'passed', 10), phantom('p3', 'SGN-02 b', 900)); // more results, then a listing
    h.ingestor.ingest({ force: true });
    const runs = listRuns(h.db);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ total: 2, passed: 2, durationMs: 12_000 }); // the listing does not stretch the run

    h.clear(); // the next run clears the folder
    h.write(res('v1', 'SGN-01 a', 'failed', 3600, { message: 'Error: x' }));
    h.ingestor.ingest({ force: true });
    expect(listRuns(h.db).map((r) => r.failed)).toEqual([1, 0]);
  });

  it('classifies failures when a run is recorded, and when the same run gains results', () => {
    const h = setup();
    h.write(
      res('u1', 'SGN-01 a', 'failed', 0, {
        message: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/login',
      }),
    );
    h.ingestor.ingest({ force: true });
    const sig = () =>
      h.db
        .prepare(
          'SELECT s.category, s.occurrences FROM test_result t JOIN failure_signature s ON s.signature_id = t.signature_id',
        )
        .all();
    expect(sig()).toEqual([{ category: 'network', occurrences: 1 }]);
    h.write(
      res('u2', 'SGN-02 b', 'failed', 10, {
        message: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/x',
      }),
    );
    h.ingestor.ingest({ force: true });
    expect(sig()).toEqual([
      { category: 'network', occurrences: 2 },
      { category: 'network', occurrences: 2 },
    ]);
    expect(h.ingestor.signatureError).toBeNull();
  });

  it('strips colour codes and redacts secrets from errors', () => {
    const secret = 'super-secret-token-value';
    const h = setup({ JIRA_API_TOKEN: secret });
    h.write(
      res('u1', 'SGN-01 a', 'failed', 0, {
        message: `\u001b[31mError: token ${secret}\u001b[39m`,
        trace: `at x (${secret})`,
      }),
    );
    h.ingestor.ingest({ force: true });
    const d = runDetail(h.db, listRuns(h.db)[0].runId)!;
    expect(d.results[0].errorMessage).toBe('Error: token ***');
    expect(JSON.stringify(resultDetail(h.db, h.root, d.run.runId, d.results[0].resultId))).not.toContain(secret);
  });

  it('links a run to the agent workflow whose recorded test command started it', () => {
    const h = setup();
    h.db
      .prepare(
        `INSERT INTO workflow (workflow_id, session_id, command, branch, status, started_at, updated_at) VALUES ('wf-1', 's1', '/heal-tests', 'feat/x', 'running', ?, ?)`,
      )
      .run(new Date(T0 - 60_000).toISOString(), new Date(T0).toISOString());
    h.db
      .prepare(
        `INSERT INTO agent_event (event_id, seq, ts, received_at, session_id, hook_event, event_type, workflow_id, source)
         VALUES ('e1', 1, ?, ?, 's1', 'PreToolUse', 'test_execution_started', 'wf-1', 'hook')`,
      )
      .run(new Date(T0 - 20_000).toISOString(), new Date(T0).toISOString());
    h.write(res('u1', 'SGN-01 a', 'passed', 0));
    h.ingestor.ingest({ force: true });
    expect(listRuns(h.db)[0]).toMatchObject({
      trigger: 'agent',
      workflowId: 'wf-1',
      branch: 'feat/x',
      commitSha: null,
    });
  });

  it('keeps evidence as references and reports when the file is gone', () => {
    const h = setup();
    fs.writeFileSync(path.join(h.dir, 'shot.png'), 'png');
    h.write(
      res('u1', 'SGN-01 a', 'failed', 0, {
        message: 'Error',
        attachments: [{ name: 'screenshot', source: 'shot.png', type: 'image/png' }],
      }),
    );
    h.ingestor.ingest({ force: true });
    const run = listRuns(h.db)[0];
    const resultId = runDetail(h.db, run.runId)!.results[0].resultId;
    expect(resultDetail(h.db, h.root, run.runId, resultId)!.artifacts[0]).toMatchObject({
      kind: 'screenshot',
      available: true,
    });
    h.clear();
    expect(resultDetail(h.db, h.root, run.runId, resultId)!.artifacts[0]).toMatchObject({
      available: false,
      url: null,
    });
  });

  it('answers per-case history, result filters and analytics', () => {
    const h = setup();
    h.write(
      res('a1', 'SGN-01 a', 'failed', 0, { message: 'E' }),
      res('a2', 'SGN-01 a', 'passed', 5),
      res('b1', 'SGN-02 b', 'failed', 0, { message: 'E' }),
    );
    h.ingestor.ingest({ force: true });
    const runId = listRuns(h.db)[0].runId;
    expect(runDetail(h.db, runId, { status: 'flaky' })!.results.map((r) => r.title)).toEqual(['SGN-01 a']);
    expect(runDetail(h.db, runId, { q: 'sgn-02' })!.results).toHaveLength(1);
    expect(caseHistory(h.db, 'SGN-01')).toEqual([expect.objectContaining({ status: 'passed', flaky: true })]);
    const a = analytics(h.db);
    expect(a.flaky).toEqual([expect.objectContaining({ caseId: 'SGN-01', flakyRuns: 1 })]);
    expect(a.mostFailing).toEqual([expect.objectContaining({ caseId: 'SGN-02', failures: 1 })]);
  });
});

describe('report files', () => {
  it('reads JUnit totals and flags a listing', () => {
    expect(
      junitSummary('<testsuites id="" name="" tests="81" failures="0" skipped="81" errors="0" time="0.16">'),
    ).toEqual({
      tests: 81,
      failures: 0,
      skipped: 81,
      errors: 0,
      time: 0.16,
    });
    const root = tempRepo({
      'reports/junit.xml': '<testsuites tests="3" failures="0" skipped="3" errors="0" time="0.1">',
    });
    roots.push(root);
    const junit = reportFiles(root, []).find((f) => f.kind === 'junit')!;
    expect(junit).toMatchObject({ available: true, runId: null });
    expect(junit.note).toMatch(/listing/);
    expect(reportFiles(root, []).find((f) => f.kind === 'playwright-html')).toMatchObject({
      available: false,
      url: null,
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Run control
// ---------------------------------------------------------------------------------------------------------------

const testOf = (title: string, tags: string[] = [], projects = ['chromium']): LinkedTest => ({
  title,
  file: 'tests/auth/sign-in.spec.ts',
  line: 1,
  projects,
  tags,
});
const caseOf = (id: string, status: string, tests: LinkedTest[]): TestCaseSummary =>
  ({
    id,
    title: id,
    status,
    priority: 'High',
    feature: 'auth/sign-in',
    linkedTests: tests,
  }) as unknown as TestCaseSummary;

const TESTS = [testOf('SGN-01 plain'), testOf('SGN-02 makes data', ['creates-data']), testOf('SGN-03 draft case')];
const CASES = [
  caseOf('SGN-01', 'Automated', [TESTS[0]]),
  caseOf('SGN-02', 'Approved', [TESTS[1]]),
  caseOf('SGN-03', 'Draft', [TESTS[2]]),
];
const PROJECTS = ['chromium', 'firefox'];

describe('run planning', () => {
  it('excludes data-changing tests unless allowed', () => {
    const plan = planRun(
      { project: 'chromium', caseIds: ['SGN-01', 'SGN-02'], allowDataChanges: false },
      CASES,
      PROJECTS,
      TESTS,
    );
    expect(plan.tests.map((t) => t.title)).toEqual(['SGN-01 plain']);
    expect(plan.excludedDataTests.map((t) => t.title)).toEqual(['SGN-02 makes data']);
    expect(plan.command).toContain('--grep-invert=@creates-data|@isolated');
    const allowed = planRun(
      { project: 'chromium', caseIds: ['SGN-01', 'SGN-02'], allowDataChanges: true },
      CASES,
      PROJECTS,
      TESTS,
    );
    expect(allowed.dataTests.map((t) => t.title)).toEqual(['SGN-02 makes data']);
    expect(allowed.command).not.toContain('grep-invert');
  });

  it('refuses unknown projects, unapproved cases, bad IDs and empty runs', () => {
    const plan = (body: unknown) => () => planRun(body, CASES, PROJECTS, TESTS);
    expect(plan({ project: 'chromium; rm -rf /', caseIds: ['SGN-01'] })).toThrow(/project must be one of/);
    expect(plan({ project: 'chromium', caseIds: ['SGN-03'] })).toThrow(/only Approved or Automated.*SGN-03 \(Draft\)/);
    expect(plan({ project: 'chromium', caseIds: ['SGN-01|.*'] })).toThrow(/not a case ID/);
    expect(plan({ project: 'chromium', caseIds: [] })).toThrow(/at least one case/);
    expect(plan({ project: 'firefox', caseIds: ['SGN-01'] })).toThrow(/nothing to run/);
    expect(plan({ project: 'chromium', caseIds: ['SGN-02'], allowDataChanges: false })).toThrow(/nothing to run/);
  });

  it("runs against the requirement's Application URL, and refuses cases that need different builds", () => {
    const withReq = (c: TestCaseSummary, requirement: string | null) => ({ ...c, requirement }) as TestCaseSummary;
    const urls: Record<string, string> = { 'REQ-2026-001': 'https://build-42.example.com' };
    const appUrlOf = (id: string) => urls[id] ?? null;
    const cases = [
      withReq(CASES[0], 'REQ-2026-001'),
      withReq(CASES[1], 'REQ-2026-002 — no URL set'),
      withReq(CASES[2], null),
    ];
    const one = planRun(
      { project: 'chromium', caseIds: ['SGN-01'], allowDataChanges: false },
      cases,
      PROJECTS,
      TESTS,
      appUrlOf,
    );
    expect(one.baseUrl).toBe('https://build-42.example.com');
    expect(one.warnings[0]).toMatch(/Runs against https:\/\/build-42\.example\.com/);
    // A requirement without a URL, or no lookup at all: .env's BASE_URL, as before.
    const dflt = planRun(
      { project: 'chromium', caseIds: ['SGN-02'], allowDataChanges: true },
      cases,
      PROJECTS,
      TESTS,
      appUrlOf,
    );
    expect(dflt.baseUrl).toBeNull();
    expect(plain().baseUrl).toBeNull();
    // One run has one BASE_URL.
    expect(() =>
      planRun(
        { project: 'chromium', caseIds: ['SGN-01', 'SGN-02'], allowDataChanges: true },
        cases,
        PROJECTS,
        TESTS,
        appUrlOf,
      ),
    ).toThrow(
      /different Application URLs; run them separately: .*build-42.*\(SGN-01\); BASE_URL from \.env \(SGN-02\)/,
    );
  });

  it('builds a fixed argument list', () => {
    expect(argsFor({ project: 'firefox', caseIds: ['AB-01', 'AB-02'], allowDataChanges: false })).toEqual([
      'test',
      '--project=firefox',
      '--no-deps',
      '--grep=(?:^|\\s)(?:AB-01|AB-02)(?![\\w-])',
      '--grep-invert=@creates-data|@isolated',
    ]);
  });
});

/** A stand-in for the Playwright CLI: prints lines and writes one Allure result, like a real run. */
const FAKE_CLI = `
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
console.log('Running 1 test using 1 worker');
console.log('args ' + JSON.stringify(args));
console.log('base ' + (process.env.BASE_URL || '(unset)'));
if (process.env.FAKE_SLOW) { setTimeout(() => {}, 60000); return; }
const dir = path.join(process.cwd(), 'allure-results');
fs.mkdirSync(dir, { recursive: true });
const now = Date.now();
fs.writeFileSync(path.join(dir, 'r1-result.json'), JSON.stringify({ uuid: 'r1', name: 'SGN-01 plain', historyId: 'h1', status: 'passed',
  statusDetails: {}, steps: [], attachments: [], parameters: [{ name: 'Project', value: 'chromium' }], labels: [],
  start: now - 1000, stop: now, fullName: 'auth/sign-in.spec.ts › S › SGN-01 plain' }));
console.log('  1 passed (1.0s)');
process.exit(0);
`;

function runnerSetup(opts: { enabled?: boolean; slow?: boolean } = {}) {
  const h = setup();
  const cli = path.join(h.root, 'fake-cli.cjs');
  fs.writeFileSync(cli, FAKE_CLI);
  const audits: string[] = [];
  const auditDetails: string[] = [];
  const runner = new TestRunner({
    db: h.db,
    root: h.root,
    ingestor: h.ingestor,
    env: { ...process.env, ...(opts.slow ? { FAKE_SLOW: '1' } : {}), DASHBOARD_TOKEN: 'should-not-pass-0123456789' },
    enabled: opts.enabled ?? true,
    disabledReason: opts.enabled === false ? 'off for the test' : null,
    git: () => Promise.resolve({ branch: 'feat/run', headSha: 'abc1234def' }),
    audit: (action, _s, state, detail) => {
      audits.push(`${action}:${state}`);
      auditDetails.push(detail ?? '');
    },
    command: { executable: process.execPath, prefixArgs: [cli] },
  });
  const done = () => new Promise<void>((resolve) => runner.on('update', (u) => u.status !== 'running' && resolve()));
  return { ...h, runner, audits, auditDetails, done };
}

const plain = () =>
  planRun({ project: 'chromium', caseIds: ['SGN-01'], allowDataChanges: false }, CASES, PROJECTS, TESTS);
const start = {
  project: 'chromium',
  caseIds: ['SGN-01'],
  allowDataChanges: false,
  confirm: true,
  confirmDataTests: [],
};

describe('test runner', () => {
  it('runs the fixed command, records the run with its git context, and audits it', async () => {
    const h = runnerSetup();
    const finished = h.done();
    const info = await h.runner.start(start, plain());
    expect(info).toMatchObject({ status: 'running', project: 'chromium', allowData: false });
    await finished;
    const s = h.runner.state();
    expect(s.active).toBeNull();
    expect(s.last).toMatchObject({ status: 'finished', exitCode: 0 });
    expect(s.last!.output.join('\n')).toContain('1 passed');
    expect(s.last!.output.join('\n')).toContain('"--no-deps"');
    const [run] = listRuns(h.db);
    expect(run).toMatchObject({ trigger: 'dashboard', branch: 'feat/run', commitSha: 'abc1234def', passed: 1 });
    expect(s.last!.runId).toBe(run.runId);
    expect(h.audits).toEqual(['tests.run.start:running', 'tests.run.end:finished']);
  });

  it("passes the plan's Application URL to Playwright as BASE_URL, and audits it", async () => {
    const h = runnerSetup();
    const finished = h.done();
    await h.runner.start(start, { ...plain(), baseUrl: 'https://build-42.example.com' });
    await finished;
    expect(h.runner.state().last!.output.join('\n')).toContain('base https://build-42.example.com');
    expect(h.auditDetails[0]).toContain('against https://build-42.example.com');
  });

  it("leaves the dashboard's BASE_URL alone when the plan has no Application URL", async () => {
    const h = runnerSetup();
    const finished = h.done();
    await h.runner.start(start, plain());
    await finished;
    const expected = process.env.BASE_URL || '(unset)';
    expect(h.runner.state().last!.output.join('\n')).toContain(`base ${expected}`);
    expect(h.auditDetails[0]).not.toContain('against');
  });

  it('refuses when disabled, unconfirmed, already running, or data tests are not confirmed exactly', async () => {
    await expect(runnerSetup({ enabled: false }).runner.start(start, plain())).rejects.toThrow(/off for the test/);
    const h = runnerSetup({ slow: true });
    await expect(h.runner.start({ ...start, confirm: false }, plain())).rejects.toThrow(/confirm must be true/);
    const dataPlan = planRun(
      { project: 'chromium', caseIds: ['SGN-02'], allowDataChanges: true },
      CASES,
      PROJECTS,
      TESTS,
    );
    await expect(h.runner.start({ ...start, caseIds: ['SGN-02'], allowDataChanges: true }, dataPlan)).rejects.toThrow(
      /exact list/,
    );
    await expect(
      h.runner.start(
        { ...start, caseIds: ['SGN-02'], allowDataChanges: true, confirmDataTests: ['SGN-02 makes data', 'extra'] },
        dataPlan,
      ),
    ).rejects.toThrow(/exact list/);

    const finished = h.done();
    await h.runner.start(start, plain());
    await expect(h.runner.start(start, plain())).rejects.toThrow(/still active/);
    h.runner.cancel();
    await finished;
    expect(h.runner.state().last).toMatchObject({ status: 'cancelled' });
    expect(h.audits).toContain('tests.run.cancel:cancelling');
  });

  it('refuses to start while another run is writing allure-results', async () => {
    const h = runnerSetup();
    h.write(res('x1', 'SGN-01 a', 'passed', 0)); // written just now
    await expect(h.runner.start(start, plain())).rejects.toThrow(/another test run/);
  });
});
