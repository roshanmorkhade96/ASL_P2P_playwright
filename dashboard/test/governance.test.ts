// v2 Phase 3: role permissions (defaults, Test Lead changes, limits), v1 actions behind sign-in once accounts exist,
// change requests on approved cases and plans (new versions, re-approval, old versions kept), and the approval audit.
import { describe, expect, it } from 'vitest';
import type {
  CasesView,
  ChangeRequestsView,
  GovernanceDecision,
  PermissionMatrix,
  PlanView,
  RequirementDetail,
  AuthState,
} from '../shared/types.ts';
import { findCaseBlock } from '../server/lifecycle/files.ts';
import { CASES, created, PLAN, read, stage, start, write } from './lifecycle-helpers.ts';

type T = Awaited<ReturnType<typeof start>>;

/** A requirement whose plan and both cases are approved. */
async function approvedRequirement(t: T, lead: string) {
  const id = (await created(t, lead)).reqId;
  const base = `/api/requirements/${id}`;
  await t.json('POST', `${base}/analysis`, { cookie: lead, body: { version: 1 } });
  write(t.root, `test-plans/${id}.md`, PLAN());
  const plan = await t.json<PlanView>('GET', `${base}/plan`);
  await t.json('POST', `${base}/plan/decision`, {
    cookie: lead,
    body: { decision: 'approve', contentHash: plan.contentHash },
  });
  write(t.root, 'test-cases/requisitions/raise.md', CASES);
  const cases = await t.json<CasesView>('GET', `${base}/cases`);
  await t.json('POST', `${base}/cases/decision`, {
    cookie: lead,
    body: { decision: 'approve', cases: Object.fromEntries(cases.cases.map((c) => [c.id, c.contentHash])) },
  });
  const d = await t.json<RequirementDetail>('GET', base);
  expect(stage(d, 'case_approval').status).toBe('completed');
  return { id, base };
}

describe('role permissions (v2 Phase 3)', () => {
  it('follows the defaults, lets a Test Lead change them with a reason, and keeps the limits', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const tester = await t.login('tester');
    const me = await t.json<AuthState>('GET', '/api/auth/me', { cookie: tester });
    expect(me.user!.permissions).toEqual(expect.arrayContaining(['change.request', 'runs.start']));
    expect(me.user!.permissions).not.toContain('review.comment');
    expect(me.user!.permissions).not.toContain('case.decide');

    const m = await t.json<PermissionMatrix>('GET', '/api/governance/permissions');
    expect(m.people).toBeNull(); // names only to signed-in people
    const cell = (mx: PermissionMatrix, p: string, r: 'test_lead' | 'senior_qa' | 'tester') =>
      mx.permissions.find((x) => x.key === p)!.roles[r];
    expect(cell(m, 'case.decide', 'test_lead')).toMatchObject({ granted: true, changeable: false });
    expect(cell(m, 'case.decide', 'tester')).toMatchObject({ granted: false, changeable: false });
    expect(cell(m, 'review.comment', 'tester')).toMatchObject({ granted: false, changeable: true });

    const change = (cookie: string, body: object) => t.c('POST', '/api/governance/permissions', { cookie, body });
    expect(
      (await change(tester, { role: 'tester', permission: 'review.comment', granted: true, reason: 'x' })).status,
    ).toBe(403);
    expect((await change(lead, { role: 'tester', permission: 'review.comment', granted: true })).status).toBe(400);
    expect((await change(lead, { role: 'tester', permission: 'case.decide', granted: true, reason: 'x' })).status).toBe(
      409,
    );
    expect(
      (await change(lead, { role: 'test_lead', permission: 'case.decide', granted: false, reason: 'x' })).status,
    ).toBe(400);
    expect((await change(lead, { role: 'tester', permission: 'nope', granted: true, reason: 'x' })).status).toBe(400);

    await t.json('POST', '/api/governance/permissions', {
      cookie: lead,
      body: {
        role: 'tester',
        permission: 'review.comment',
        granted: true,
        reason: 'Testers comment on cases this sprint.',
      },
    });
    await t.json('POST', '/api/governance/permissions', {
      cookie: lead,
      body: { role: 'tester', permission: 'runs.start', granted: false, reason: 'Shared demo data freeze.' },
    });
    const after = await t.json<AuthState>('GET', '/api/auth/me', { cookie: tester });
    expect(after.user!.permissions).toContain('review.comment');
    expect(after.user!.permissions).not.toContain('runs.start');
    const m2 = await t.json<PermissionMatrix>('GET', '/api/governance/permissions', { cookie: lead });
    expect(m2.people!.map((p) => p.displayName).sort()).toEqual(['Lead Person', 'Senior Person', 'Tester Person']);
    expect(m2.history.map((h) => [h.role, h.permission, h.granted, h.by])).toEqual([
      ['tester', 'runs.start', false, 'Lead Person'],
      ['tester', 'review.comment', true, 'Lead Person'],
    ]);
    expect(cell(m2, 'review.comment', 'tester').changed?.reason).toBe('Testers comment on cases this sprint.');

    // back to the default: the override row goes, the history stays
    await t.json('POST', '/api/governance/permissions', {
      cookie: lead,
      body: { role: 'tester', permission: 'runs.start', granted: true, reason: 'Freeze over.' },
    });
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM role_permission WHERE permission = 'runs.start'").get()).toEqual({
      n: 0,
    });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM permission_change').get()).toEqual({ n: 3 });
    expect(() => t.db.exec('DELETE FROM permission_change')).toThrow(/cannot be deleted/);
    // a grant stored outside the allowed roles is ignored, never honoured
    t.db
      .prepare(
        "INSERT INTO role_permission (role, permission, granted, changed_by, changed_at, reason) VALUES ('tester', 'case.decide', 1, 1, 'x', 'x')",
      )
      .run();
    expect((await t.json<AuthState>('GET', '/api/auth/me', { cookie: tester })).user!.permissions).not.toContain(
      'case.decide',
    );
  });

  it('puts the v1 actions behind sign-in once accounts exist, and audits the person', async () => {
    const t = await start();
    const tester = await t.login('tester');
    const senior = await t.login('senior');
    expect((await t.c('POST', '/api/runner/cancel', { body: {} })).status).toBe(401);
    expect((await t.c('POST', '/api/github/sync', { body: {} })).status).toBe(401);
    expect((await t.c('POST', '/api/integrations/jira/check', { cookie: tester, body: {} })).status).toBe(403);
    expect((await t.c('POST', '/api/ci/import', { cookie: tester, body: {} })).status).toBe(403);
    const r = await t.c('POST', '/api/integrations/jira/check', { cookie: senior, body: {} });
    expect([401, 403]).not.toContain(r.status);
    const row = t.db
      .prepare("SELECT actor, actor_user_id FROM audit_event WHERE action = 'integration.check' ORDER BY audit_id DESC")
      .get() as { actor: string; actor_user_id: number };
    expect(row.actor).toBe('Senior Person');
    expect(row.actor_user_id).toBeGreaterThan(0);
  });
});

describe('change requests (v2 Phase 3)', () => {
  it('changes an approved case only through an approved request, as a new version that needs approval again', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const senior = await t.login('senior');
    const tester = await t.login('tester');
    const { id, base } = await approvedRequirement(t, lead);
    const cases = await t.json<CasesView>('GET', `${base}/cases`);
    const rse1 = cases.cases.find((c) => c.id === 'RSE-01')!;
    expect(rse1).toMatchObject({ status: 'Approved', settled: true, version: 1 });
    const proposal = rse1.content.replace('The total is €20.00.', 'The total is €20.00 including VAT.');
    const raise = (cookie: string, body: object) =>
      t.c('POST', `${base}/change-requests`, {
        cookie,
        body: { kind: 'case', artifactId: 'RSE-01', contentHash: rse1.contentHash, ...body },
      });

    // --- validation
    expect((await t.c('POST', `${base}/change-requests`, { body: { kind: 'case' } })).status).toBe(401);
    expect((await raise(tester, { reason: '' })).status).toBe(400);
    expect((await raise(tester, { reason: 'x', contentHash: 'old' })).status).toBe(409);
    expect(
      (await raise(tester, { reason: 'x', proposedContent: proposal.replace('### RSE-01', '### RSE-09') })).status,
    ).toBe(400);
    expect((await raise(tester, { reason: 'x', proposedContent: `${proposal}\n- **Status:** Approved` })).status).toBe(
      400,
    );
    expect((await raise(tester, { reason: 'x', proposedContent: rse1.content })).status).toBe(400); // no change

    // --- a tester raises it; only a Test Lead decides
    const before = read(t.root, 'test-cases/requisitions/raise.md');
    const r = await raise(tester, { reason: 'VAT must be shown.', proposedContent: proposal });
    expect(r.status).toBe(201);
    const crId = (JSON.parse(r.text) as { crId: number }).crId;
    expect(read(t.root, 'test-cases/requisitions/raise.md')).toBe(before); // nothing changes until approved
    let v = await t.json<ChangeRequestsView>('GET', `${base}/change-requests`);
    expect(v.requests[0]).toMatchObject({
      crId,
      status: 'open',
      requestedBy: 'Tester Person',
      requestedByRole: 'tester',
      baseVersion: 1,
      outdated: false,
      baseContent: rse1.content,
    });
    const decide = (cookie: string, body: object, cr = crId) =>
      t.c('POST', `${base}/change-requests/${cr}/decision`, { cookie, body });
    expect((await decide(tester, { decision: 'approve' })).status).toBe(403);
    expect((await decide(senior, { decision: 'approve' })).status).toBe(403);
    expect((await decide(lead, { decision: 'reject' })).status).toBe(400); // a reason is required
    expect((await t.c('POST', `${base}/change-requests/${crId}/withdraw`, { cookie: lead, body: {} })).status).toBe(
      403,
    );

    await t.json('POST', `${base}/change-requests/${crId}/decision`, {
      cookie: lead,
      body: { decision: 'approve', comment: 'Agreed.' },
    });
    const file = read(t.root, 'test-cases/requisitions/raise.md');
    const block = findCaseBlock(file, 'RSE-01')!.lines.join('\n');
    expect(block).toContain('The total is €20.00 including VAT.');
    expect(block).toContain('**Status:** Needs-update');
    expect(block).not.toContain('**Approved:**');
    expect(findCaseBlock(file, 'RSE-02')!.lines.join('\n')).toContain('**Status:** Approved'); // untouched
    expect(file.indexOf('### RSE-02')).toBeGreaterThan(file.indexOf('including VAT')); // order kept
    expect(read(t.root, `test-plans/${id}.md`)).toMatch(
      /Lead Person approved change request CR-\d+ from Tester Person on case RSE-01/,
    );

    v = await t.json<ChangeRequestsView>('GET', `${base}/change-requests`);
    expect(v.requests[0]).toMatchObject({ status: 'approved', decidedBy: 'Lead Person', resultVersion: 2 });
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval').status).toBe('waiting_approval');
    const versions = await t.json<{ version: number; content: string }[]>('GET', `${base}/cases/RSE-01/versions`);
    expect(versions.map((x) => x.version)).toEqual([2, 1]);
    expect(versions[1].content).toBe(rse1.content); // the old version stays readable

    // a decided request is final, in the API and in the database
    expect((await decide(lead, { decision: 'reject', comment: 'x' })).status).toBe(409);
    expect(() => t.db.exec(`UPDATE change_request SET reason = 'edited' WHERE cr_id = ${crId}`)).toThrow(
      /cannot be edited/,
    );
    expect(() => t.db.exec('DELETE FROM change_request')).toThrow(/cannot be deleted/);

    // --- the new version is approved like any other
    const now = (await t.json<CasesView>('GET', `${base}/cases`)).cases.find((c) => c.id === 'RSE-01')!;
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': now.contentHash } },
    });
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval').status).toBe('completed');

    // --- withdraw, and a request on a version that has since changed
    const again = (await t.json<CasesView>('GET', `${base}/cases`)).cases.find((c) => c.id === 'RSE-02')!;
    const raise2 = async () =>
      (
        JSON.parse(
          (
            await t.c('POST', `${base}/change-requests`, {
              cookie: tester,
              body: { kind: 'case', artifactId: 'RSE-02', contentHash: again.contentHash, reason: 'Name the error.' },
            })
          ).text,
        ) as { crId: number }
      ).crId;
    const w = await raise2();
    await t.json('POST', `${base}/change-requests/${w}/withdraw`, { cookie: tester, body: {} });
    const o = await raise2();
    write(
      t.root,
      'test-cases/requisitions/raise.md',
      read(t.root, 'test-cases/requisitions/raise.md').replace('An error is shown.', 'An error is shown at once.'),
    );
    v = await t.json<ChangeRequestsView>('GET', `${base}/change-requests`);
    expect(v.requests.find((x) => x.crId === o)!.outdated).toBe(true);
    expect(v.counts).toMatchObject({ open: 1, approved: 1, withdrawn: 1 });
    const refused = await decide(lead, { decision: 'approve' }, o);
    expect(refused.status).toBe(409);
    expect(refused.text).toMatch(/changed after CR-/);

    // --- the approval audit lists people's decisions
    const audit = await t.json<GovernanceDecision[]>('GET', `/api/governance/approvals?reqId=${id}`);
    expect(audit.filter((a) => a.kind === 'change_request').map((a) => a.action)).toEqual(
      expect.arrayContaining(['change request approved', 'change request withdrawn']),
    );
    expect(audit.some((a) => a.kind === 'review' && a.action === 'case approve' && a.subject === 'RSE-01')).toBe(true);
    const actions = (
      t.db.prepare("SELECT action FROM audit_event WHERE action LIKE 'change.%' ORDER BY audit_id").all() as {
        action: string;
      }[]
    ).map((a) => a.action);
    expect(actions).toEqual([
      'change.request',
      'change.approve',
      'change.request',
      'change.withdraw',
      'change.request',
    ]);
  });

  it('sends an approved plan back for rework, and makes case generation wait for a new case writer run', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const senior = await t.login('senior');
    const { id, base } = await approvedRequirement(t, lead);
    const plan = await t.json<PlanView>('GET', `${base}/plan`);
    expect(plan.status).toBe('Approved');
    const r = await t.c('POST', `${base}/change-requests`, {
      cookie: senior,
      body: { kind: 'plan', artifactId: id, contentHash: plan.contentHash, reason: 'Add a scenario for quantity 999.' },
    });
    expect(r.status).toBe(201);
    const crId = (JSON.parse(r.text) as { crId: number }).crId;
    await t.json('POST', `${base}/change-requests/${crId}/decision`, { cookie: lead, body: { decision: 'approve' } });

    const text = read(t.root, `test-plans/${id}.md`);
    expect(text).toMatch(/\*\*Status:\*\* Changes requested/);
    expect(text).not.toMatch(/\*\*Approved:\*\* Lead/);
    expect(text).toContain(
      `approved change request CR-${crId} from Senior Person on the plan (version 1): Add a scenario for quantity 999.`,
    );
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning')).toMatchObject({
      status: 'pending',
      note: `CR-${crId} approved: run /plan-requirement ${id} again`,
    });
    expect(stage(d, 'case_generation').status).toBe('pending');
    expect(stage(d, 'case_approval').status).toBe('pending');

    // the planner writes version 2; it is approved
    const history = text.split('## Review history')[1];
    write(t.root, `test-plans/${id}.md`, `${PLAN('with quantity 999')}\n## Review history${history}`);
    const p2 = await t.json<PlanView>('GET', `${base}/plan`);
    expect(p2.version).toBe(2);
    await t.json('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'approve', contentHash: p2.contentHash },
    });

    // the cases were written from version 1: case generation waits for new case versions or a /write-cases run
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_generation')).toMatchObject({
      status: 'pending',
      note: `The plan changed after these cases were written: run /write-cases ${id} again`,
    });
    write(
      t.root,
      'test-cases/requisitions/raise.md',
      read(t.root, 'test-cases/requisitions/raise.md').replace(
        '1. Enter quantity 0.',
        '1. Enter quantity 0, then 999.',
      ),
    );
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_generation').status).toBe('completed');
    expect(stage(d, 'case_approval').status).toBe('waiting_approval');
    expect(t.db.prepare('SELECT cases_stale_since AS s FROM requirement WHERE req_id = ?').get(id)).toEqual({
      s: null,
    });
  });

  it('writes a proposed plan as a new Draft version and keeps the review history', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const { id, base } = await approvedRequirement(t, lead);
    const plan = await t.json<PlanView>('GET', `${base}/plan`);
    const current = (await t.json<{ content: string }>('GET', `${base}/plan/versions/${plan.version}`)).content;
    const proposal = current.replace(
      '- Automate S-01 and S-02.',
      '- Automate S-01 and S-02.\n- Run S-01 in every browser.',
    );
    expect(
      (
        await t.c('POST', `${base}/change-requests`, {
          cookie: lead,
          body: {
            kind: 'plan',
            artifactId: id,
            contentHash: plan.contentHash,
            reason: 'x',
            proposedContent: `${proposal}\n\n## Review history\n- x`,
          },
        })
      ).status,
    ).toBe(400);
    const r = await t.json<{ crId: number }>('POST', `${base}/change-requests`, {
      cookie: lead,
      body: {
        kind: 'plan',
        artifactId: id,
        contentHash: plan.contentHash,
        reason: 'Cross-browser.',
        proposedContent: proposal,
      },
    });
    await t.json('POST', `${base}/change-requests/${r.crId}/decision`, { cookie: lead, body: { decision: 'approve' } });
    const text = read(t.root, `test-plans/${id}.md`);
    expect(text).toContain('- Run S-01 in every browser.');
    expect(text).toMatch(/- \*\*Requirement:\*\* REQ-[\s\S]*- \*\*Status:\*\* Draft\n\n## Analysis/);
    expect(text).toMatch(/## Review history\n\n- .*approved plan version 1\n- .*approved change request CR-/);
    const p2 = await t.json<PlanView>('GET', `${base}/plan`);
    expect(p2).toMatchObject({ version: 2, status: 'Draft' });
    const v = await t.json<ChangeRequestsView>('GET', `${base}/change-requests`);
    expect(v.requests[0].resultVersion).toBe(2);
    const d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'plan_approval').status).toBe('waiting_approval');
  });
});
