// v2 Phase 6: manual validation — the sampling policy, the 10% critical-flow sample with its reasons, assignment, an
// independent result (automation hidden until submitted) with evidence, reconciliation, decisions that never turn a
// failure into a pass, authorized exceptions, the release status, and the manual-validation lifecycle stages.
import { describe, expect, it } from 'vitest';
import type {
  ManualOverview,
  ManualPolicy,
  ManualSampleInfo,
  ManualScopeView,
  ManualTaskDetail,
  ManualTaskInfo,
  RequirementDetail,
  SuiteDetail,
} from '../shared/types.ts';
import { deriveStatus, requiredOf, selectSample, type Candidate } from '../server/manual/manual.ts';
import { approvedRequirement } from './code-helpers.ts';
import { stage, start, write } from './lifecycle-helpers.ts';

const SUITE = `# Raise a requisition

Requisition raising.

## Cases

### RQS-01 — Raise with one line
- **Status:** Automated
- **Priority:** High
- **Criticality:** Critical
- **Automated in:** tests/requisitions/raise.spec.ts
- **Approved:** Lead Person, 2026-12-01

**Steps:**
1. Raise a requisition with one line.

**Expected:**
- The total is shown.

### RQS-02 — Raise with two lines
- **Status:** Approved
- **Priority:** Medium
- **Criticality:** Critical
- **Approved:** Lead Person, 2026-12-01

**Steps:**
1. Raise a requisition with two lines.

**Expected:**
- Both lines are listed.

### RQS-03 — Cancel a draft
- **Status:** Approved
- **Priority:** Low
- **Criticality:** Critical
- **Approved:** Lead Person, 2026-12-01

**Steps:**
1. Cancel a draft.

**Expected:**
- The draft is gone.

### RQS-04 — Attach a file
- **Status:** Approved
- **Priority:** High
- **Criticality:** Normal
- **Approved:** Lead Person, 2026-12-01

**Steps:**
1. Attach a file.

**Expected:**
- The file is listed.

### RQS-05 — Draft critical case
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Approved:** —

**Steps:**
1. Something.

**Expected:**
- Something else.
`;

const SUITE_ID = 'requisitions/raise';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');

let seq = 0;
function recordRun(t: Awaited<ReturnType<typeof start>>, id: string, at: string, results: [string, string, string][]) {
  t.db
    .prepare(
      `INSERT INTO test_run (run_id, source, trigger, started_at, branch, commit_sha, total, passed, failed, projects_json, ingested_at)
       VALUES (?, 'local', 'local', ?, 'main', NULL, ?, 0, 0, '["chromium"]', ?)`,
    )
    .run(id, at, results.length, at);
  for (const [caseId, project, status] of results)
    t.db
      .prepare('INSERT INTO test_result (run_id, case_id, title, spec_file, project, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, caseId, `${caseId} test ${++seq}`, 'tests/requisitions/raise.spec.ts', project, status);
}

async function suiteSetup() {
  const t = await start({ files: { 'test-cases/requisitions/raise.md': SUITE } });
  const [lead, senior, tester] = [await t.login('lead'), await t.login('senior'), await t.login('tester')];
  return { t, lead, senior, tester };
}

describe('sampling (v2 Phase 6)', () => {
  const cand = (id: string, feature: string, priority: string, crit = 'Critical'): Candidate => ({
    id,
    title: id,
    feature,
    priority,
    criticality: crit,
    hash: id,
  });
  const policy = { percent: 10, perFeature: true, includeFailing: true, includeChanged: true };

  it('requires ceil(eligible × percent / 100) and records why each case was chosen', () => {
    expect(requiredOf(0, 10)).toBe(0);
    expect(requiredOf(1, 10)).toBe(1);
    expect(requiredOf(10, 10)).toBe(1);
    expect(requiredOf(11, 10)).toBe(2);
    const cands = [
      ...Array.from({ length: 15 }, (_, i) => cand(`A-${String(i + 1).padStart(2, '0')}`, 'a', i < 2 ? 'High' : 'Low')),
      ...Array.from({ length: 5 }, (_, i) => cand(`B-0${i + 1}`, 'b', 'Medium')),
    ];
    // 20 eligible → 2 required; one per feature gives A (High) and B; a failing case is always added.
    const s = selectSample(cands, policy, new Map([['A-10', 'chromium']]), new Set(['B-03']));
    expect(s.map((x) => x.id).sort()).toEqual(['A-10', 'B-03']);
    expect(s.find((x) => x.id === 'A-10')!.reasons).toEqual([
      'Failing in the latest automation run (chromium)',
      'Critical flow (Low priority)',
      'Covers feature a',
    ]);
    expect(s.find((x) => x.id === 'B-03')!.reasons).toEqual([
      'Affected by changed files',
      'Critical flow (Medium priority)',
      'Covers feature b',
    ]);
    // Without failing/changed signals: High priority first, then the fill by priority (Medium before Low).
    const plain = selectSample(cands, { ...policy, percent: 20 }, new Map(), null);
    expect(plain.map((x) => x.id)).toEqual(['A-01', 'A-02', 'B-01', 'B-02']);
    expect(plain[2].reasons).toContain('Covers feature b');
    expect(plain[3].reasons).toContain('Fills the 20% sample');
  });

  it('derives a status that never turns a failure into a pass', () => {
    const task = { assignee_user_id: 3, started_at: null };
    expect(deriveStatus({ assignee_user_id: null, started_at: null }, undefined, undefined, null)).toBe('pending');
    expect(deriveStatus(task, undefined, undefined, 'passed')).toBe('assigned');
    expect(deriveStatus({ ...task, started_at: 'x' }, undefined, undefined, null)).toBe('in_progress');
    const r = (outcome: 'passed' | 'failed' | 'blocked') => ({ result_id: 1, outcome });
    expect(deriveStatus(task, r('passed'), undefined, 'passed')).toBe('passed');
    expect(deriveStatus(task, r('passed'), undefined, null)).toBe('passed');
    expect(deriveStatus(task, r('passed'), undefined, 'failed')).toBe('mismatch');
    expect(deriveStatus(task, r('failed'), undefined, 'passed')).toBe('mismatch');
    expect(deriveStatus(task, r('failed'), undefined, 'failed')).toBe('failed');
    expect(deriveStatus(task, r('failed'), { kind: 'confirm_failure' }, 'passed')).toBe('failed');
    expect(deriveStatus(task, r('passed'), { kind: 'confirm_failure' }, 'failed')).toBe('failed');
    expect(deriveStatus(task, r('failed'), { kind: 'retest' }, 'passed')).toBe('in_progress');
    expect(deriveStatus(task, r('blocked'), undefined, 'passed')).toBe('blocked');
  });
});

describe('manual validation of a suite (v2 Phase 6)', () => {
  it('samples, assigns, hides automation, takes evidence, reconciles and blocks the release', async () => {
    const { t, lead, senior, tester } = await suiteSetup();
    recordRun(t, 'local:1', '2026-12-18T09:00:00Z', [['RQS-01', 'chromium', 'passed']]);
    const scope = `/api/manual/scope?kind=suite&id=${SUITE_ID}`;

    let v = await t.json<ManualScopeView>('GET', scope);
    expect(v.policy.policyId).toBeNull(); // built-in default: 10%, critical only
    expect(v.preview.eligible.map((c) => c.id)).toEqual(['RQS-01', 'RQS-02', 'RQS-03']); // not Normal, not Draft
    expect(v.preview.requiredCount).toBe(1);
    expect(v.preview.selected).toEqual([
      { id: 'RQS-01', reasons: ['High-priority critical flow', 'Covers feature requisitions'] },
    ]);
    expect(v.preview.notes.join(' ')).toMatch(/Change impact could not read/); // not a git repository
    expect(v.sample).toBeNull();
    expect(v.readiness.label).toBe('BLOCKED – APPROVAL PENDING'); // RQS-05 is a draft
    expect(v.readiness.blockers.map((b) => b.status)).toContain('blocked_manual_pending');
    expect(v.cannotSample).toBeNull();

    // Only a signed-in person with manual.assign calculates the sample.
    expect((await t.c('POST', '/api/manual/samples', { body: { scopeKind: 'suite', scopeId: SUITE_ID } })).status).toBe(
      401,
    );
    expect(
      (await t.c('POST', '/api/manual/samples', { cookie: tester, body: { scopeKind: 'suite', scopeId: SUITE_ID } }))
        .status,
    ).toBe(403);
    const sample = await t.json<ManualSampleInfo>('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'suite', scopeId: SUITE_ID },
    });
    expect(sample).toMatchObject({ eligibleCount: 3, requiredCount: 1, createdBy: 'Lead Person', lockedAt: null });
    expect(sample.tasks.map((x) => [x.caseId, x.status])).toEqual([['RQS-01', 'pending']]);
    const taskId = sample.tasks[0].taskId;
    // A second calculation needs a reason.
    expect(
      (await t.c('POST', '/api/manual/samples', { cookie: lead, body: { scopeKind: 'suite', scopeId: SUITE_ID } }))
        .status,
    ).toBe(409);

    // Assignment: by a lead, to an account that may perform it.
    expect(
      (await t.c('POST', `/api/manual/tasks/${taskId}/assign`, { cookie: tester, body: { userId: 3 } })).status,
    ).toBe(403);
    const assigned = await t.json<ManualTaskInfo>('POST', `/api/manual/tasks/${taskId}/assign`, {
      cookie: lead,
      body: { userId: 3 },
    });
    expect(assigned).toMatchObject({
      status: 'assigned',
      assignee: { name: 'Tester Person' },
      assignedBy: 'Lead Person',
    });
    expect(Date.parse(assigned.dueAt!)).toBeGreaterThan(Date.now() + 2 * 86_400_000); // 3 days by default

    // Independent validation: the tester does not see the automation result; the lead does.
    let mine = await t.json<ManualTaskDetail>('GET', `/api/manual/tasks/${taskId}`, { cookie: tester });
    expect(mine).toMatchObject({ automation: null, automationHidden: true });
    expect(mine.case.steps).toEqual(['Raise a requisition with one line.']);
    expect(mine.can).toMatchObject({ start: true, submit: true, attach: true, resolve: false, except: false });
    const leadView = await t.json<ManualTaskDetail>('GET', `/api/manual/tasks/${taskId}`, { cookie: lead });
    expect(leadView.automation?.status).toBe('passed');
    const suiteForTester = await t.json<SuiteDetail>('GET', `/api/suites/detail?id=${SUITE_ID}`, { cookie: tester });
    expect(suiteForTester.cases.find((c) => c.id === 'RQS-01')).toMatchObject({ latest: [], latestHidden: true });
    const suiteForLead = await t.json<SuiteDetail>('GET', `/api/suites/detail?id=${SUITE_ID}`, { cookie: lead });
    expect(suiteForLead.cases.find((c) => c.id === 'RQS-01')!.latest).toHaveLength(1);

    // Only the assignee works on it.
    expect((await t.c('POST', `/api/manual/tasks/${taskId}/start`, { cookie: senior, body: {} })).status).toBe(403);
    await t.json('POST', `/api/manual/tasks/${taskId}/start`, { cookie: tester, body: {} });
    const failedBody = {
      outcome: 'failed',
      actualResult: 'The total is missing.',
      environment: 'QA',
      defectRef: 'P2P-12',
    };
    expect(
      (await t.c('POST', `/api/manual/tasks/${taskId}/results`, { cookie: senior, body: failedBody })).status,
    ).toBe(403);
    // The policy requires evidence for a failed result.
    const noEvidence = await t.c('POST', `/api/manual/tasks/${taskId}/results`, { cookie: tester, body: failedBody });
    expect(noEvidence.status).toBe(409);
    expect(noEvidence.text).toMatch(/Attach evidence first/);

    // Evidence: checked type, content and size; stored outside the served files.
    const ev = (body: unknown) => t.c('POST', `/api/manual/tasks/${taskId}/evidence`, { cookie: tester, body });
    expect((await ev({ name: 'shot.exe', contentBase64: PNG })).status).toBe(415);
    expect((await ev({ name: 'shot.png', contentBase64: Buffer.from('not a png').toString('base64') })).status).toBe(
      415,
    );
    expect((await ev({ name: '../../etc/shot.png', contentBase64: 'not base64!' })).status).toBe(400);
    const evidence = JSON.parse((await ev({ name: '../../shot.png', contentBase64: PNG })).text) as {
      evidenceId: number;
    };
    expect(evidence.evidenceId).toBeGreaterThan(0);

    const submitted = await t.json<ManualTaskInfo>('POST', `/api/manual/tasks/${taskId}/results`, {
      cookie: tester,
      body: failedBody,
    });
    // Automation passed, the tester failed it: a mismatch, now visible to the tester too.
    expect(submitted).toMatchObject({ status: 'mismatch', automationHidden: false, evidenceCount: 1 });
    expect(submitted.latestResult).toMatchObject({ outcome: 'failed', tester: 'Tester Person', defectRef: 'P2P-12' });
    expect(submitted.latestResult!.automationAtSubmit?.status).toBe('passed');
    mine = await t.json<ManualTaskDetail>('GET', `/api/manual/tasks/${taskId}`, { cookie: tester });
    expect(mine.evidence[0]).toMatchObject({
      fileName: 'shot.png',
      mediaType: 'image/png',
      uploadedBy: 'Tester Person',
    });
    expect(mine.can.submit).toBe(false); // a new result needs a retest decision
    expect(
      (await t.c('POST', `/api/manual/tasks/${taskId}/results`, { cookie: tester, body: failedBody })).status,
    ).toBe(409);

    let suite = await t.json<SuiteDetail>('GET', `/api/suites/detail?id=${SUITE_ID}`, { cookie: lead });
    expect(suite.releaseReadiness.status).toBe('blocked_mismatch');
    expect(suite.releaseReadiness.label).toBe('BLOCKED – RESULT MISMATCH');
    expect(suite.manualValidation.sample).toMatchObject({ requiredCount: 1, progress: { mismatch: 1 } });
    expect(suite.manualValidation.sample!.lockedAt).not.toBeNull();

    // The lead confirms the failure (it stays a failure), with a reason.
    expect(
      (
        await t.c('POST', `/api/manual/tasks/${taskId}/resolve`, {
          cookie: tester,
          body: { kind: 'confirm_failure', reason: 'x' },
        })
      ).status,
    ).toBe(403);
    expect(
      (await t.c('POST', `/api/manual/tasks/${taskId}/resolve`, { cookie: lead, body: { kind: 'pass', reason: 'x' } }))
        .status,
    ).toBe(400);
    const confirmed = await t.json<ManualTaskInfo>('POST', `/api/manual/tasks/${taskId}/resolve`, {
      cookie: lead,
      body: { kind: 'confirm_failure', reason: 'The total is really missing; automation does not check it.' },
    });
    expect(confirmed.status).toBe('failed');
    suite = await t.json<SuiteDetail>('GET', `/api/suites/detail?id=${SUITE_ID}`, { cookie: lead });
    expect(suite.releaseReadiness.label).toBe('BLOCKED – MANUAL VALIDATION FAILED');

    // An exception: a Test Lead only, explicit, with a reason; the result stays failed.
    const exc = (cookie: string, body: unknown) =>
      t.c('POST', `/api/manual/tasks/${taskId}/exception`, { cookie, body });
    expect((await exc(senior, { authorize: true, reason: 'Known issue accepted for this release.' })).status).toBe(403);
    expect((await exc(lead, { reason: 'Known issue accepted for this release.' })).status).toBe(400);
    expect((await exc(lead, { authorize: true, reason: 'ok' })).status).toBe(400);
    const excepted = JSON.parse(
      (await exc(lead, { authorize: true, reason: 'Known issue accepted for this release.' })).text,
    ) as ManualTaskInfo;
    expect(excepted.status).toBe('failed');
    expect(excepted.exception).toMatchObject({ by: 'Lead Person', blocker: 'failed' });
    expect((await exc(lead, { authorize: true, reason: 'Known issue accepted for this release.' })).status).toBe(409);
    // The exception clears the manual blocker; the suite still blocks: RQS-05 is a draft, and RQS-02 to RQS-04 are
    // approved but never ran in automation. The scope page shows the same status as the suite.
    v = await t.json<ManualScopeView>('GET', scope, { cookie: lead });
    expect(v.readiness.exceptions).toHaveLength(1);
    expect(v.readiness.blockers.map((b) => b.status)).not.toContain('blocked_manual_failed');
    suite = await t.json<SuiteDetail>('GET', `/api/suites/detail?id=${SUITE_ID}`, { cookie: lead });
    expect(v.readiness.label).toBe(suite.releaseReadiness.label);
    expect(suite.releaseReadiness.label).toBe('BLOCKED – APPROVAL PENDING');
    expect(suite.releaseReadiness.blockers.map((b) => [b.status, b.detail])).toEqual([
      ['blocked_approval', '1 case(s) not approved: RQS-05'],
      ['blocked_automation_pending', 'Never run: RQS-02, RQS-03, RQS-04'],
    ]);

    // Evidence is a download for signed-in people only.
    expect((await t.c('GET', `/api/manual/evidence/${evidence.evidenceId}`)).status).toBe(401);
    const dl = await t.c('GET', `/api/manual/evidence/${evidence.evidenceId}`, { cookie: tester });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/attachment; filename="?shot.png"?/);
    expect(dl.headers['content-security-policy']).toMatch(/sandbox/);

    // Results, evidence, decisions and exceptions are append-only.
    expect(() => t.db.prepare("UPDATE manual_result SET outcome = 'passed'").run()).toThrow(/cannot be changed/);
    expect(() => t.db.prepare('DELETE FROM manual_evidence').run()).toThrow(/cannot be deleted/);
    expect(() => t.db.prepare('DELETE FROM manual_resolution').run()).toThrow(/cannot be deleted/);
    expect(() => t.db.prepare("UPDATE release_exception SET reason = 'x'").run()).toThrow(/cannot be changed/);
    expect(() => t.db.prepare('UPDATE manual_sample SET required_count = 0').run()).toThrow(/cannot be edited/);

    const actions = (
      t.db
        .prepare(
          "SELECT action FROM audit_event WHERE action LIKE 'manual.%' OR action LIKE 'release.%' ORDER BY audit_id",
        )
        .all() as {
        action: string;
      }[]
    ).map((a) => a.action);
    expect(actions).toEqual([
      'manual.sample',
      'manual.assign',
      'manual.start',
      'manual.evidence',
      'manual.result',
      'manual.confirm-failure',
      'release.exception',
    ]);

    const overview = await t.json<ManualOverview>('GET', '/api/manual', { cookie: tester });
    expect(overview.myTasks.map((x) => x.caseId)).toEqual(['RQS-01']);
    expect(overview.scopes[0]).toMatchObject({ scopeId: SUITE_ID, title: 'Raise a requisition' });
  });

  it('re-samples only with a reason after a policy change, keeping the old sample and its results', async () => {
    const { t, lead, tester } = await suiteSetup();
    const first = await t.json<ManualSampleInfo>('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'suite', scopeId: SUITE_ID },
    });
    const policy = {
      percent: 50,
      eligibility: 'critical_or_high',
      perFeature: true,
      includeFailing: true,
      includeChanged: false,
      dueDays: 5,
      evidenceRequired: 'always',
    };
    expect((await t.c('POST', '/api/manual/policy', { cookie: tester, body: { ...policy, reason: 'x' } })).status).toBe(
      403,
    );
    expect((await t.c('POST', '/api/manual/policy', { cookie: lead, body: policy })).status).toBe(400);
    expect(
      (await t.c('POST', '/api/manual/policy', { cookie: lead, body: { ...policy, percent: 0, reason: 'x' } })).status,
    ).toBe(400);
    const set = await t.json<ManualPolicy>('POST', '/api/manual/policy', {
      cookie: lead,
      body: { ...policy, reason: 'Few cases are marked Critical yet.' },
    });
    expect(set).toMatchObject({ percent: 50, eligibility: 'critical_or_high', setBy: 'Lead Person' });

    let v = await t.json<ManualScopeView>('GET', `/api/manual/scope?kind=suite&id=${SUITE_ID}`, { cookie: lead });
    expect(v.populationChanged).toBe(true); // RQS-04 (High) is eligible now
    expect(v.preview.requiredCount).toBe(2);
    expect(v.readiness.blockers.map((b) => b.detail).join(' ')).toMatch(/2 are required now/);

    const second = await t.json<ManualSampleInfo>('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'suite', scopeId: SUITE_ID, reason: 'Policy changed to include High priority.' },
    });
    expect(second).toMatchObject({ eligibleCount: 4, requiredCount: 2 });
    expect(second.tasks.map((x) => x.caseId)).toEqual(['RQS-01', 'RQS-04']);
    v = await t.json<ManualScopeView>('GET', `/api/manual/scope?kind=suite&id=${SUITE_ID}`, { cookie: lead });
    expect(v.previousSamples).toEqual([
      expect.objectContaining({ sampleId: first.sampleId, status: 'superseded', supersededBy: 'Lead Person' }),
    ]);
    // A superseded sample's tasks are closed.
    expect(
      (await t.c('POST', `/api/manual/tasks/${first.tasks[0].taskId}/assign`, { cookie: lead, body: { userId: 3 } }))
        .status,
    ).toBe(409);
    // "always": a passed result needs evidence too.
    const task = second.tasks[0].taskId;
    await t.json('POST', `/api/manual/tasks/${task}/assign`, { cookie: lead, body: { userId: 3 } });
    const r = await t.c('POST', `/api/manual/tasks/${task}/results`, {
      cookie: tester,
      body: { outcome: 'passed', actualResult: 'As expected.' },
    });
    expect(r.status).toBe(409);
  });
});

describe('manual validation lifecycle stages (v2 Phase 6)', () => {
  it('waits for CI, then completes Manual validation and Result reconciliation from the sample', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const tester = await t.login('tester');
    const { id, base } = await approvedRequirement(t, lead);
    // Before CI execution completed, no sample.
    const early = await t.c('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'requirement', scopeId: id },
    });
    expect(early.status).toBe(409);
    expect(early.text).toMatch(/CI execution has not completed/);

    // (The stages before are covered by their own tests: mark them done here.)
    t.db
      .prepare(
        `UPDATE lifecycle_stage SET status = 'completed', completed_at = '2026-12-18T00:00:00Z' WHERE req_id = ?
         AND stage_key IN ('automation', 'code_review', 'quality', 'build', 'ci_execution')`,
      )
      .run(id);
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'manual_validation').note).toMatch(/calculate the manual-validation sample/);

    const sample = await t.json<ManualSampleInfo>('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'requirement', scopeId: id },
    });
    expect(sample.tasks.map((x) => x.caseId)).toEqual(['RSE-01']); // the only Critical case
    const task = sample.tasks[0].taskId;
    await t.json('POST', `/api/manual/tasks/${task}/assign`, { cookie: lead, body: { userId: 3 } });
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'manual_validation').note).toBe('1 of 1 manual check(s) assigned');

    await t.json('POST', `/api/manual/tasks/${task}/results`, {
      cookie: tester,
      body: { outcome: 'passed', actualResult: 'The total is €20.00.' },
    });
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'manual_validation')).toMatchObject({ status: 'completed' });
    expect(stage(d, 'reconciliation')).toMatchObject({ status: 'completed' });
    expect(stage(d, 'reconciliation').note).toMatch(/agree for 1 case/);

    const v = await t.json<ManualScopeView>('GET', `/api/manual/scope?kind=requirement&id=${id}`, { cookie: lead });
    expect(v.readiness.blockers.map((b) => b.status)).not.toContain('blocked_manual_pending');
    expect(v.readiness.notes.join(' ')).toMatch(/final release approval is a separate decision/);
  });

  it('fails reconciliation on a mismatch', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const tester = await t.login('tester');
    const { id, base } = await approvedRequirement(t, lead);
    t.db
      .prepare(
        `UPDATE lifecycle_stage SET status = 'completed', completed_at = '2026-12-18T00:00:00Z' WHERE req_id = ?
         AND stage_key IN ('automation', 'code_review', 'quality', 'build', 'ci_execution')`,
      )
      .run(id);
    write(t.root, 'evidence.txt', 'unused'); // the repository may hold other files
    recordRun(t, 'local:2', '2026-12-18T09:00:00Z', [['RSE-01', 'chromium', 'failed']]);
    const sample = await t.json<ManualSampleInfo>('POST', '/api/manual/samples', {
      cookie: lead,
      body: { scopeKind: 'requirement', scopeId: id },
    });
    expect(sample.tasks[0].reasons[0]).toBe('Failing in the latest automation run (chromium)');
    const task = sample.tasks[0].taskId;
    await t.json('POST', `/api/manual/tasks/${task}/assign`, { cookie: lead, body: { userId: 3 } });
    await t.json('POST', `/api/manual/tasks/${task}/results`, {
      cookie: tester,
      body: { outcome: 'passed', actualResult: 'Works by hand.' },
    });
    const d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'manual_validation').status).toBe('completed');
    expect(stage(d, 'reconciliation')).toMatchObject({ status: 'failed', note: 'RSE-01 mismatch' });
  });
});
