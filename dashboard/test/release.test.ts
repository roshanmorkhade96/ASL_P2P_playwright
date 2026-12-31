// v2 Phase 8: final release approval (separate from technical readiness, only when READY, tied to the build, append-only,
// Test Lead only) and the executive overview (KPIs, overall release status, feature health, quality analytics).
import { describe, expect, it } from 'vitest';
import type { ExecutiveOverview, ReleaseApprovalInfo, ReleaseReadiness, RequirementDetail } from '../shared/types.ts';
import { approvalState } from '../server/release/release.ts';
import { created, stage, start } from './lifecycle-helpers.ts';

const SUITE = `# Raise a requisition

Requisition raising.

## Cases

### RQS-01 — Raise with one line
- **Status:** Automated
- **Priority:** High
- **Criticality:** Normal
- **Automated in:** tests/requisitions/raise.spec.ts
- **Approved:** Lead Person, 2026-12-01

### RQS-02 — Raise with two lines
- **Status:** Approved
- **Priority:** Medium
- **Approved:** Lead Person, 2026-12-01

### RQS-03 — Not approved yet
- **Status:** Draft
- **Priority:** Low
`;
const APPROVED_SUITE = SUITE.replace('- **Status:** Draft', '- **Status:** Deprecated');
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

type T = Awaited<ReturnType<typeof start>>;
function recordRun(t: T, id: string, at: string, sha: string, results: [string, string][], source = 'local') {
  t.db
    .prepare(
      `INSERT INTO test_run (run_id, source, trigger, started_at, branch, commit_sha, total, passed, failed, projects_json, ingested_at)
       VALUES (?, ?, ?, ?, 'main', ?, ?, 0, 0, '["chromium"]', ?)`,
    )
    .run(id, source, source === 'github-actions' ? 'ci' : 'local', at, sha, results.length, at);
  for (const [caseId, status] of results)
    t.db
      .prepare('INSERT INTO test_result (run_id, case_id, title, spec_file, project, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, caseId, `${caseId} test`, 'tests/requisitions/raise.spec.ts', 'chromium', status);
}

async function setup(suite = SUITE) {
  const t = await start({ files: { 'test-cases/requisitions/raise.md': suite } });
  return { t, lead: await t.login('lead'), senior: await t.login('senior'), tester: await t.login('tester') };
}
const info = (t: T, cookie?: string) =>
  t.json<ReleaseApprovalInfo>('GET', '/api/release?kind=suite&id=requisitions/raise', { cookie });
const decideReq = (t: T, cookie: string | undefined, body: Record<string, unknown>) =>
  t.c('POST', '/api/release/decisions', {
    cookie,
    body: { scopeKind: 'suite', scopeId: 'requisitions/raise', ...body },
  });

describe('final release approval (v2 Phase 8)', () => {
  it('cannot be approved until the suite is technically READY, and never by a passing run alone', async () => {
    const { t, lead } = await setup();
    recordRun(t, 'local:1', '2026-12-18T08:00:00Z', SHA_A, [
      ['RQS-01', 'passed'],
      ['RQS-02', 'passed'],
    ]);
    const i = await info(t, lead);
    expect(i.readiness.label).toBe('BLOCKED – APPROVAL PENDING'); // RQS-03 is a Draft
    expect(i).toMatchObject({ state: 'not_ready', label: 'NOT READY FOR RELEASE APPROVAL', current: null });
    expect(i.can).toEqual({ approve: false, reject: true });
    expect(i.readiness.notes.join(' ')).toMatch(/final release approval is a separate decision/);
    const r = await decideReq(t, lead, { decision: 'approve', confirm: true });
    expect(r.status).toBe(409);
    expect(r.text).toMatch(/Not ready for release: BLOCKED – APPROVAL PENDING/);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM release_decision').get()).toEqual({ n: 0 });
  });

  it('is recorded by a Test Lead only, with explicit confirmation, for the build it was given on', async () => {
    const { t, lead, senior, tester } = await setup(APPROVED_SUITE);
    recordRun(t, 'local:1', '2026-12-18T08:00:00Z', SHA_A, [
      ['RQS-01', 'passed'],
      ['RQS-02', 'passed'],
    ]);
    const before = await info(t, lead);
    expect(before).toMatchObject({ state: 'pending', label: 'RELEASE APPROVAL PENDING', build: { ref: SHA_A, no: 1 } });
    expect(before.readiness.label).toBe('READY FOR RELEASE');
    expect(before.can).toEqual({ approve: true, reject: true });
    expect((await info(t, tester)).lockedReason).toMatch(/Only a Test Lead/);
    expect((await info(t)).lockedReason).toMatch(/Sign in/);

    expect((await decideReq(t, undefined, { decision: 'approve', confirm: true })).status).toBe(401);
    expect((await decideReq(t, tester, { decision: 'approve', confirm: true })).status).toBe(403);
    expect((await decideReq(t, senior, { decision: 'approve', confirm: true })).status).toBe(403);
    expect((await decideReq(t, lead, { decision: 'approve' })).status).toBe(400); // no confirmation
    expect((await decideReq(t, lead, { decision: 'ship it', confirm: true })).status).toBe(400);

    const ok = await decideReq(t, lead, { decision: 'approve', confirm: true, reason: 'Checked with the PO.' });
    expect(ok.status).toBe(200);
    const after = JSON.parse(ok.text) as ReleaseApprovalInfo;
    expect(after).toMatchObject({ state: 'approved', label: 'RELEASE APPROVED' });
    expect(after.current).toMatchObject({
      decision: 'approved',
      decidedBy: 'Lead Person',
      buildRef: SHA_A,
      buildNo: 1,
      readinessLabel: 'READY FOR RELEASE',
      reason: 'Checked with the PO.',
    });
    expect(after.can.approve).toBe(false);
    expect((await decideReq(t, lead, { decision: 'approve', confirm: true })).text).toMatch(/Already approved/);
    expect(
      t.db.prepare(`SELECT action, actor, subject, new_state FROM audit_event WHERE action LIKE 'release.%'`).all(),
    ).toEqual([
      { action: 'release.approved', actor: 'Lead Person', subject: 'suite:requisitions/raise', new_state: 'approved' },
    ]);
    // Append-only.
    expect(() => t.db.prepare(`UPDATE release_decision SET decision = 'rejected'`).run()).toThrow(/cannot be changed/);
    expect(() => t.db.prepare('DELETE FROM release_decision').run()).toThrow(/cannot be deleted/);

    // A newer build that fails: the approval is no longer current, and says why.
    recordRun(t, 'local:2', '2026-12-18T10:00:00Z', SHA_B, [
      ['RQS-01', 'failed'],
      ['RQS-02', 'passed'],
    ]);
    const stale = await info(t, lead);
    expect(stale).toMatchObject({ state: 'outdated', label: 'RELEASE APPROVAL OUTDATED' });
    expect(stale.detail).toMatch(/build #1 .*build #2/);
    expect(stale.readiness.label).toBe('BLOCKED – AUTOMATION FAILED');
    expect(stale.can.approve).toBe(false);
    expect((await decideReq(t, lead, { decision: 'reject', reason: 'short' })).status).toBe(400);
    const rej = JSON.parse(
      (await decideReq(t, lead, { decision: 'reject', reason: 'RQS-01 fails on build #2.' })).text,
    ) as ReleaseApprovalInfo;
    expect(rej).toMatchObject({ state: 'rejected', current: { decision: 'rejected', buildNo: 2 } });
    expect(rej.history.map((h) => h.decision)).toEqual(['rejected', 'approved']);
  });

  it('derives the approval state from the latest decision, the build and the readiness', () => {
    const ready: ReleaseReadiness = {
      status: 'ready',
      label: 'READY FOR RELEASE',
      blockers: [],
      exceptions: [],
      notes: [],
    };
    const blocked: ReleaseReadiness = { ...ready, status: 'blocked_mismatch', label: 'BLOCKED – RESULT MISMATCH' };
    const d = {
      decisionId: 1,
      scopeKind: 'suite' as const,
      scopeId: 'a/b',
      decision: 'approved' as const,
      buildRef: SHA_A,
      buildNo: 1,
      readinessStatus: 'ready' as const,
      readinessLabel: 'READY FOR RELEASE',
      blockers: [],
      exceptionCount: 0,
      reason: null,
      decidedBy: 'Lead Person',
      decidedAt: '2026-12-18T00:00:00Z',
    };
    const b1 = { ref: SHA_A, no: 1 };
    expect(approvalState(null, ready, b1).state).toBe('pending');
    expect(approvalState(null, blocked, b1).state).toBe('not_ready');
    expect(approvalState(d, ready, b1).state).toBe('approved');
    expect(approvalState(d, blocked, b1).state).toBe('outdated');
    expect(approvalState(d, ready, { ref: SHA_B, no: 2 }).state).toBe('outdated');
    expect(approvalState({ ...d, decision: 'rejected' }, ready, b1).state).toBe('rejected');
    expect(approvalState({ ...d, decision: 'rejected' }, ready, { ref: SHA_B, no: 2 }).state).toBe('pending');
  });

  it('moves the requirement through its final stage only by a recorded decision', async () => {
    const { t, lead } = await setup(APPROVED_SUITE);
    const req = await created(t, lead);
    const id = req.reqId;
    // Earlier stages are covered by their own tests: mark them done to reach the last one.
    t.db
      .prepare(`UPDATE lifecycle_stage SET status = 'completed' WHERE req_id = ? AND stage_key NOT IN ('release')`)
      .run(id);
    let d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`, { cookie: lead });
    expect(stage(d, 'release')).toMatchObject({ status: 'waiting_approval' });
    const rel = await t.json<ReleaseApprovalInfo>('GET', `/api/release?kind=requirement&id=${id}`, { cookie: lead });
    expect(rel.state).toBe('pending');
    const r = await t.c('POST', '/api/release/decisions', {
      cookie: lead,
      body: { scopeKind: 'requirement', scopeId: id, decision: 'approve', confirm: true },
    });
    expect(r.status).toBe(200);
    d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`, { cookie: lead });
    expect(stage(d, 'release')).toMatchObject({ status: 'completed' });
    expect(stage(d, 'release').note).toMatch(/Release approved by Lead Person/);
    const locked = await t.json<ReleaseApprovalInfo>('GET', `/api/release?kind=requirement&id=${id}`, { cookie: lead });
    expect(locked.lockedReason).toMatch(/release stage of this requirement is complete/);
    expect(locked.can).toEqual({ approve: false, reject: false });
  });

  it('validates the scope', async () => {
    const { t, lead } = await setup();
    expect((await t.c('GET', '/api/release?kind=build&id=x')).status).toBe(400);
    expect((await t.c('GET', '/api/release?kind=suite&id=../etc')).status).toBe(400);
    expect((await t.c('GET', '/api/release?kind=suite&id=nope/none')).status).toBe(404);
    expect((await t.c('GET', '/api/release?kind=requirement&id=REQ-2026-999')).status).toBe(404);
    expect(
      (await t.c('POST', '/api/release/decisions', { cookie: lead, body: { scopeKind: 'suite', scopeId: 'x' } }))
        .status,
    ).toBe(400);
  });
});

describe('executive overview (v2 Phase 8)', () => {
  it('aggregates cases, latest results, CI, readiness and approvals from the records', async () => {
    const { t, lead } = await setup(APPROVED_SUITE);
    recordRun(t, 'local:1', '2026-12-17T08:00:00Z', SHA_A, [
      ['RQS-01', 'failed'],
      ['RQS-02', 'passed'],
    ]);
    recordRun(
      t,
      'gha:9:1',
      '2026-12-18T08:00:00Z',
      SHA_A,
      [
        ['RQS-01', 'passed'],
        ['RQS-02', 'passed'],
      ],
      'github-actions',
    );
    let e = await t.json<ExecutiveOverview>('GET', '/api/executive');
    expect(e.kpis).toMatchObject({
      features: 1,
      suites: 1,
      cases: 2,
      approved: 2,
      passed: 2,
      failed: 0,
      readySuites: 1,
      approvedSuites: 0,
    });
    expect(e.release).toMatchObject({ status: 'ready', label: 'READY FOR RELEASE', readySuites: 1, approvedSuites: 0 });
    expect(e.release.note).toMatch(/never approve a release/);
    const [f] = e.features;
    expect(f).toMatchObject({
      feature: 'requisitions',
      suiteIds: ['requisitions/raise'],
      total: 2,
      passed: 2,
      failed: 0,
      passPct: 100,
      flaky: 1, // RQS-01 failed, then passed
      status: 'pass',
      lastCi: { runId: 'gha:9:1', passed: 2, failed: 0 },
      readiness: { status: 'ready', readySuites: 1, suites: 1 },
    });
    expect(e.quality).toMatchObject({ flakyTests: 1, runsConsidered: 2 });
    expect(e.trends.map((b) => b.buildNo)).toEqual([1]);

    await decideReq(t, lead, { decision: 'approve', confirm: true });
    e = await t.json<ExecutiveOverview>('GET', '/api/executive');
    expect(e.kpis.approvedSuites).toBe(1);
    expect(e.release.approvals).toEqual([
      expect.objectContaining({
        scopeKind: 'suite',
        scopeId: 'requisitions/raise',
        state: 'approved',
        decidedBy: 'Lead Person',
      }),
    ]);
  });

  it('names the blockers per suite and never shows ready while one is blocked', async () => {
    const { t } = await setup();
    const e = await t.json<ExecutiveOverview>('GET', '/api/executive');
    expect(e.release.status).not.toBe('ready');
    expect(e.release.blockers.map((b) => [b.label, b.suites])).toEqual([
      ['BLOCKED – APPROVAL PENDING', ['requisitions/raise']],
      ['BLOCKED – AUTOMATION PENDING', ['requisitions/raise']],
    ]);
    expect(e.features[0]).toMatchObject({ status: 'not_run', lastCi: null, automationCoverage: 50 });
  });
});
