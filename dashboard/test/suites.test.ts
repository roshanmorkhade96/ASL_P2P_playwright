// v2 Phase 5: builds (executions grouped by the code they ran, triggers, unidentifiable runs), the Suite Control Center
// (suites by feature, cases, latest results, execution history), the code-review gate on dashboard runs, and the
// Build and CI execution lifecycle stages.
import { describe, expect, it } from 'vitest';
import type {
  BuildsView,
  CodeChangesView,
  LinkedTest,
  RequirementDetail,
  RunSummary,
  SuiteDetail,
  SuitesView,
} from '../shared/types.ts';
import { executionGate } from '../server/suites/suites.ts';
import { openDb } from '../server/db/index.ts';
import { git, qualityRun, setup, SPEC, type T } from './code-helpers.ts';
import { stage, write } from './lifecycle-helpers.ts';

const TESTS: LinkedTest[] = [
  {
    title: 'RSE-01 raise with one line',
    file: 'tests/requisitions/raise.spec.ts',
    line: 3,
    projects: ['chromium'],
    tags: [],
  },
  {
    title: 'RSE-02 quantity zero',
    file: 'tests/requisitions/raise.spec.ts',
    line: 7,
    projects: ['chromium'],
    tags: ['creates-data'],
  },
];

let seq = 0;
/** A recorded run, as the ingestor or the CI import writes it. */
function recordRun(
  t: T,
  run: {
    id: string;
    source?: 'local' | 'github-actions';
    trigger?: string;
    sha: string | null;
    at: string;
    dashboardRun?: string;
  },
  results: [caseId: string, project: string, status: string][],
) {
  const r = { source: 'local', trigger: 'local', ...run };
  t.db
    .prepare(
      `INSERT INTO test_run (run_id, source, trigger, started_at, branch, commit_sha, total, passed, failed, projects_json, dashboard_run_id, ingested_at)
       VALUES (?, ?, ?, ?, 'main', ?, ?, ?, ?, '["chromium"]', ?, ?)`,
    )
    .run(
      r.id,
      r.source,
      r.trigger,
      r.at,
      r.sha,
      results.length,
      results.filter((x) => x[2] === 'passed').length,
      results.filter((x) => x[2] === 'failed').length,
      r.dashboardRun ?? null,
      r.at,
    );
  for (const [caseId, project, status] of results)
    t.db
      .prepare('INSERT INTO test_result (run_id, case_id, title, spec_file, project, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(r.id, caseId, `${caseId} test ${++seq}`, 'tests/requisitions/raise.spec.ts', project, status);
}

describe('builds (v2 Phase 5)', () => {
  it('groups executions by the code they ran, names the trigger, and never guesses a missing commit', async () => {
    const { t } = await setup();
    const head = git(t.root, 'rev-parse', 'HEAD');
    t.db
      .prepare(
        `INSERT INTO ci_run (ci_run_id, name, workflow_path, event, head_sha, run_attempt, synced_at) VALUES (77, 'Daily regression', '.github/workflows/daily-regression.yml', 'schedule', ?, 1, '2026-12-18T00:00:00Z')`,
      )
      .run(head);
    recordRun(t, { id: 'gha:77:1', source: 'github-actions', trigger: 'ci', sha: head, at: '2026-12-18T09:00:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
    ]);
    recordRun(t, { id: 'local:a', sha: null, at: '2026-12-18T09:10:00Z' }, [['RSE-01', 'chromium', 'failed']]);
    t.db
      .prepare(
        `INSERT INTO dashboard_run (dashboard_run_id, requested_at, status, project, case_ids_json, args_json, code_state, code_fingerprint, changed_files_json, requested_by_user_id)
         VALUES ('dr-1', '2026-12-18T09:20:00Z', 'finished', 'chromium', '["RSE-01"]', '[]', 'uncommitted', 'abcdef123456', '["tests/x.spec.ts"]', 1)`,
      )
      .run();
    recordRun(t, { id: 'local:b', trigger: 'dashboard', sha: head, at: '2026-12-18T09:20:00Z', dashboardRun: 'dr-1' }, [
      ['RSE-01', 'chromium', 'passed'],
    ]);

    const v = await t.json<BuildsView>('GET', '/api/builds');
    expect(v.unidentifiedRuns).toBe(1);
    expect(v.builds).toHaveLength(2);
    const wip = v.builds.find((b) => b.codeState === 'uncommitted')!;
    const committed = v.builds.find((b) => b.codeState === 'committed')!;
    expect(committed).toMatchObject({
      buildId: head,
      buildNo: 1,
      commitSubject: 'baseline',
      commitAuthor: 'Test',
      branch: 'main',
    });
    expect(committed.executions[0]).toMatchObject({
      runId: 'gha:77:1',
      triggerKind: 'scheduled',
      triggerLabel: 'Scheduled (cron)',
      workflowName: 'Daily regression',
    });
    expect(wip).toMatchObject({ buildId: `${head}+wip-abcdef123456`, buildNo: 2, changedFiles: ['tests/x.spec.ts'] });
    expect(wip.executions[0]).toMatchObject({ triggerKind: 'dashboard', requestedBy: 'Lead Person' });
    expect(wip.appVersion).toBeNull(); // Phase 7 records it; never invented

    const runs = await t.json<RunSummary[]>('GET', '/api/test-runs');
    expect(runs.find((r) => r.runId === 'local:a')).toMatchObject({ buildId: null, buildNo: null });
    expect(runs.find((r) => r.runId === 'local:b')).toMatchObject({ buildNo: 2, buildCodeState: 'uncommitted' });

    expect((await t.c('GET', `/api/builds/${encodeURIComponent(head)}`)).status).toBe(200);
    expect((await t.c('GET', '/api/builds/not-a-build')).status).toBe(400);
    expect((await t.c('GET', `/api/builds/${'f'.repeat(40)}`)).status).toBe(404);
  });
});

describe('Suite Control Center (v2 Phase 5)', () => {
  it('lists suites by feature and shows cases, owners, latest results and execution history', async () => {
    const { t, id } = await setup({ tests: TESTS, projects: ['chromium'] });
    const head = git(t.root, 'rev-parse', 'HEAD');
    recordRun(t, { id: 'gha:1:1', source: 'github-actions', trigger: 'ci', sha: head, at: '2026-12-18T08:00:00Z' }, [
      ['RSE-01', 'chromium', 'failed'],
    ]);
    recordRun(t, { id: 'local:2', trigger: 'dashboard', sha: head, at: '2026-12-18T09:00:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
      ['RSE-02', 'chromium', 'skipped'],
    ]);

    const v = await t.json<SuitesView>('GET', '/api/suites');
    expect(v.project).toBe('ASL P2P');
    const suite = v.features.find((f) => f.feature === 'requisitions')!.suites[0];
    expect(suite).toMatchObject({
      suiteId: 'requisitions/raise',
      name: `Raise (requirement REQ-2026-001)`,
      approvalState: 'awaiting_approval', // OTH-01 is Draft
      executionState: 'partial',
      counts: { passed: 1, failed: 0, skipped: 1, total: 2 },
      owners: ['Lead Person'],
    });
    expect(suite.totals).toMatchObject({ cases: 3, approved: 2, automated: 0, critical: 1, draft: 1, runnable: 2 });
    expect(suite.lastExecution).toMatchObject({ runId: 'local:2', buildNo: 1, triggerLabel: 'Dashboard (Run tests)' });

    const d = await t.json<SuiteDetail>('GET', '/api/suites/detail?id=requisitions%2Fraise');
    const rse1 = d.cases.find((c) => c.id === 'RSE-01')!;
    expect(rse1).toMatchObject({
      requirement: id,
      criticality: 'Critical',
      version: 1,
      owner: 'Lead Person',
      runnable: true,
      changesData: false,
      specFiles: ['tests/requisitions/raise.spec.ts'],
    });
    expect(rse1.latest).toEqual([
      expect.objectContaining({ project: 'chromium', status: 'passed', runId: 'local:2', buildNo: 1 }),
    ]);
    expect(d.cases.find((c) => c.id === 'RSE-02')).toMatchObject({ changesData: true, runnable: true });
    expect(d.cases.find((c) => c.id === 'OTH-01')).toMatchObject({ runnable: false, latest: [] });
    expect(d.history.map((h) => [h.runId, h.suiteCounts.passed, h.suiteCounts.failed])).toEqual([
      ['local:2', 1, 0],
      ['gha:1:1', 0, 1],
    ]);
    // RSE-01 is an approved Critical case: one manual check is required and none is sampled yet (Phase 6).
    expect(d.manualValidation).toMatchObject({ eligibleNow: 1, requiredNow: 1, sample: null });
    expect(d.releaseReadiness.blockers.map((b) => b.status)).toContain('blocked_manual_pending');
    expect(d.fileAuthors.createdBy).toBeNull(); // the case file is not committed in this repository yet
    expect(d.uncommitted).toBe(true);

    expect((await t.c('GET', '/api/suites/detail?id=..%2Fetc')).status).toBe(400);
    expect((await t.c('GET', '/api/suites/detail?id=nope%2Fnone')).status).toBe(404);
  });
});

describe('code-review gate on dashboard runs (v2 Phase 5)', () => {
  it('refuses to run unreviewed code once accounts exist, and only warns before that', async () => {
    const { t, lead } = await setup({ tests: TESTS, projects: ['chromium'] });
    const body = { project: 'chromium', caseIds: ['RSE-01'], allowDataChanges: false };
    // The case files and plan are not code: they do not block.
    const ok = await t.c('POST', '/api/runner/plan', { cookie: lead, body });
    expect(ok.status, ok.text).toBe(200);

    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    const r = await t.c('POST', '/api/runner/plan', { cookie: lead, body });
    expect(r.status).toBe(409);
    expect(r.text).toContain('Code must be reviewed before it runs');
    const start = await t.c('POST', '/api/runner/start', {
      cookie: lead,
      body: { ...body, confirm: true, confirmDataTests: [] },
    });
    expect(start.status).toBe(409);
    const d = await t.json<SuiteDetail>('GET', '/api/suites/detail?id=requisitions%2Fraise');
    expect(d.executionGate).toEqual({
      enforced: true,
      unreviewed: [{ path: 'tests/requisitions/raise.spec.ts', review: 'pending' }],
    });

    // Without accounts (v1's single-user mode) the gate is reported, not enforced.
    const { db } = openDb(':memory:');
    expect(executionGate(db, t.root)).toMatchObject({
      enforced: false,
      unreviewed: [expect.objectContaining({ path: 'tests/requisitions/raise.spec.ts' })],
    });
  });
});

describe('Build and CI execution stages (v2 Phase 5)', () => {
  it('completes Build once the reviewed code is committed, and CI execution once CI passed every case on it', async () => {
    const { t, lead, id, base } = await setup({ tests: TESTS, projects: ['chromium'] });
    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    await qualityRun(t, lead, id);
    const spec = (await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`)).files[0];
    await t.json('POST', '/api/code-changes/decision', {
      cookie: lead,
      body: { decision: 'approve', reqId: id, files: { [spec.path]: spec.contentHash } },
    });
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'quality').status).toBe('completed');
    expect(stage(d, 'build').status).toBe('pending');
    expect(stage(d, 'build').note).toMatch(/Commit the 1 reviewed file/);

    git(t.root, 'commit', '-q', '-m', 'RSE automation'); // a person commits; the dashboard never does
    const head = git(t.root, 'rev-parse', 'HEAD');
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'build')).toMatchObject({ status: 'completed' });
    expect(stage(d, 'build').note).toContain(head.slice(0, 7));
    expect(stage(d, 'ci_execution').note).toMatch(/Waiting for a CI run/);

    // A local run does not count as CI; a CI run on an older commit does not either.
    recordRun(t, { id: 'local:x', sha: head, at: '2026-12-18T10:00:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
      ['RSE-02', 'chromium', 'passed'],
    ]);
    const older = git(t.root, 'rev-parse', 'HEAD~1');
    recordRun(t, { id: 'gha:5:1', source: 'github-actions', trigger: 'ci', sha: older, at: '2026-12-18T10:05:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
      ['RSE-02', 'chromium', 'passed'],
    ]);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'ci_execution').status).toBe('pending');

    recordRun(t, { id: 'gha:6:1', source: 'github-actions', trigger: 'ci', sha: head, at: '2026-12-18T11:00:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
      ['RSE-02', 'chromium', 'failed'],
    ]);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'ci_execution')).toMatchObject({ status: 'failed' });
    expect(stage(d, 'ci_execution').note).toMatch(/1 case\(s\) failed in CI: RSE-02/);

    recordRun(t, { id: 'gha:7:1', source: 'github-actions', trigger: 'ci', sha: head, at: '2026-12-18T12:00:00Z' }, [
      ['RSE-01', 'chromium', 'passed'],
      ['RSE-02', 'chromium', 'passed'],
    ]);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'ci_execution').status).toBe('completed');
  });
});
