// v2 Phase 4: the requirement's code changes, quality checks (with replaced commands), code review that stages exactly
// the reviewed content and never commits, the review rules and permissions, and the framework-rule scan.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AutomationView, CasesView, CodeChangesView, CodeFileDetail, RequirementDetail } from '../shared/types.ts';
import { frameworkFindings } from '../server/automation/quality.ts';
import { read, stage, write } from './lifecycle-helpers.ts';
import { git, qualityRun, setup, SPEC } from './code-helpers.ts';
import { tempRepo } from './helpers.ts';
import { dirs } from './lifecycle-helpers.ts';

describe('code changes and review (v2 Phase 4)', () => {
  it('lists the requirement’s code, needs a passing quality run, then stages exactly the reviewed bytes and never commits', async () => {
    const { t, lead, id } = await setup();
    const tester = await t.login('tester');
    const commits = git(t.root, 'rev-list', '--count', 'HEAD');

    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    let v = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    const spec = v.files.find((f) => f.path === 'tests/requisitions/raise.spec.ts')!;
    expect(spec).toMatchObject({
      changeType: 'added',
      caseIds: ['RSE-01', 'RSE-02'],
      reqIds: [id],
      review: 'pending',
      staged: false,
    });
    expect(spec.reviewer).toBe('Lead Person');
    expect(v.counts.toReview).toBeGreaterThanOrEqual(1);

    const decide = (cookie: string | undefined, body: object) =>
      t.c('POST', '/api/code-changes/decision', { cookie, body });
    const approve = { decision: 'approve', reqId: id, files: { [spec.path]: spec.contentHash } };
    expect((await decide(undefined, approve)).status).toBe(401);
    expect((await decide(tester, approve)).status).toBe(403);
    const early = await decide(lead, approve);
    expect(early.status).toBe(409);
    expect(early.text).toContain('quality checks');

    // An anonymous quality run is refused once accounts exist; the Tester cannot start one by default.
    expect((await t.c('POST', '/api/quality/runs', { body: { reqId: id } })).status).toBe(401);
    expect((await t.c('POST', '/api/quality/runs', { cookie: tester, body: { reqId: id } })).status).toBe(403);
    const run = await qualityRun(t, lead, id);
    expect(run.status).toBe('passed');
    expect(run.startedBy).toBe('Lead Person');
    expect(run.files.map((f) => f.path)).toContain(spec.path);
    expect(run.checks.map((c) => c.key)).toEqual([
      'typecheck',
      'lint',
      'discovery',
      'mapping',
      'duplicates',
      'framework',
    ]);

    // A hash for different content is stale.
    expect((await decide(lead, { ...approve, files: { [spec.path]: 'f'.repeat(64) } })).status).toBe(409);

    const ok = JSON.parse((await decide(lead, approve)).text) as { staged: string[] };
    expect(ok.staged).toEqual([spec.path]);
    expect(git(t.root, 'diff', '--cached', '--name-only')).toBe(spec.path);
    expect(git(t.root, 'show', `:${spec.path}`)).toBe(SPEC.trim());
    expect(git(t.root, 'rev-list', '--count', 'HEAD')).toBe(commits); // nothing committed

    v = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    expect(v.files.find((f) => f.path === spec.path)).toMatchObject({
      review: 'approved',
      staged: true,
      qualityRun: run.runId,
    });
    let d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation').status).toBe('completed');
    expect(stage(d, 'code_review').status).toBe('completed');
    expect(stage(d, 'quality').status).toBe('completed');

    // Changed after approval: the staged copy stays as approved, the file needs review again.
    write(t.root, spec.path, SPEC.replace('one line', 'a single line'));
    v = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    expect(v.files.find((f) => f.path === spec.path)!.review).toBe('changed_after_approval');
    expect(git(t.root, 'show', `:${spec.path}`)).toBe(SPEC.trim());
    d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'code_review').status).not.toBe('completed');

    const detail = await t.json<CodeFileDetail>('GET', `/api/code-changes/file?path=${encodeURIComponent(spec.path)}`);
    expect(detail.head).toBeNull();
    expect(detail.index).toBe(SPEC);
    expect(detail.working).toContain('a single line');
    expect(detail.reviews).toHaveLength(1);
    expect(detail.reviews[0]).toMatchObject({ decision: 'approve', by: 'Lead Person', qualityRun: run.runId });

    // Decisions are append-only.
    expect(() => t.db.prepare('DELETE FROM code_review_decision').run()).toThrow();
    expect(() => t.db.prepare("UPDATE code_review_decision SET decision = 'reject'").run()).toThrow();
    const audit = t.db
      .prepare("SELECT action, actor, subject FROM audit_event WHERE action LIKE 'code.%' OR action = 'quality.start'")
      .all();
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'quality.start', actor: 'Lead Person' }),
        expect.objectContaining({ action: 'code.approve', actor: 'Lead Person', subject: spec.path }),
      ]),
    );
  });

  it('records requested changes in the plan’s review history and sends the automation back', async () => {
    const { t, lead, id } = await setup();
    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    const run = await qualityRun(t, lead, id);
    expect(run.status).toBe('passed');
    let d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation').status).toBe('completed');

    const v = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    const spec = v.files.find((f) => f.path === 'tests/requisitions/raise.spec.ts')!;
    const body = { decision: 'request_changes', reqId: id, files: { [spec.path]: spec.contentHash } };
    expect((await t.c('POST', '/api/code-changes/decision', { cookie: lead, body })).status).toBe(400); // comment required
    await t.json('POST', '/api/code-changes/decision', {
      cookie: lead,
      body: { ...body, comment: 'Use the RaisePage fixture.' },
    });

    expect(read(t.root, `test-plans/${id}.md`)).toMatch(
      /Lead Person requested changes on code tests\/requisitions\/raise\.spec\.ts: Use the RaisePage fixture\./,
    );
    expect(git(t.root, 'diff', '--cached', '--name-only')).toBe(''); // nothing staged
    d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation').status).not.toBe('completed');
    expect((await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`)).files[0].review).toBe(
      'changes_requested',
    );
    expect(stage(d, 'automation').note).toMatch(/review notes on 1 file/);

    // Changing the file acts on the note: automation completes again and the new content waits for review.
    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC.replace('one line', 'one line via the fixture'));
    d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation').status).toBe('completed');
    expect(stage(d, 'code_review').status).toBe('waiting_approval');
  });

  it('refuses approval after a failed quality run, and runs one at a time', async () => {
    const flag = { on: true };
    let release = () => undefined as void;
    const gate = { p: Promise.resolve() };
    const { t, lead, id } = await setup({ failTypecheck: flag, hold: () => gate.p });
    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    const run = await qualityRun(t, lead, id);
    expect(run.status).toBe('failed');
    expect(run.checks.find((c) => c.key === 'typecheck')).toMatchObject({
      status: 'failed',
      summary: '1 type error(s).',
    });

    const v = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    const spec = v.files[0];
    const r = await t.c('POST', '/api/code-changes/decision', {
      cookie: lead,
      body: { decision: 'approve', reqId: id, files: { [spec.path]: spec.contentHash } },
    });
    expect(r.status).toBe(409);

    // A second start while one is running is refused.
    flag.on = false;
    gate.p = new Promise<void>((r) => (release = r));
    const first = await t.c('POST', '/api/quality/runs', { cookie: lead, body: {} });
    const second = await t.c('POST', '/api/quality/runs', { cookie: lead, body: {} });
    expect(first.status).toBe(202);
    expect(second.status).toBe(409);
    release();
  });

  it('takes a change request on an automated case back through automation, review and quality', async () => {
    const { t, lead, id, base } = await setup();
    write(t.root, 'tests/requisitions/raise.spec.ts', SPEC);
    await qualityRun(t, lead, id);
    const spec = (await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`)).files[0];
    await t.json('POST', '/api/code-changes/decision', {
      cookie: lead,
      body: { decision: 'approve', reqId: id, files: { [spec.path]: spec.contentHash } },
    });
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'quality').status).toBe('completed');

    const cases = await t.json<CasesView>('GET', `${base}/cases`);
    const rse1 = cases.cases.find((c) => c.id === 'RSE-01')!;
    const r = await t.c('POST', `${base}/change-requests`, {
      cookie: lead,
      body: {
        kind: 'case',
        artifactId: 'RSE-01',
        contentHash: rse1.contentHash,
        reason: 'VAT must be shown.',
        proposedContent: rse1.content.replace('The total is €20.00.', 'The total is €20.00 including VAT.'),
      },
    });
    expect(r.status).toBe(201);
    const crId = (JSON.parse(r.text) as { crId: number }).crId;
    const decided = await t.c('POST', `${base}/change-requests/${crId}/decision`, {
      cookie: lead,
      body: { decision: 'approve' },
    });
    expect(decided.status, decided.text).toBe(200);
    d = await t.json<RequirementDetail>('GET', base);
    for (const k of ['case_approval', 'automation', 'code_review', 'quality'])
      expect(stage(d, k).status, k).not.toBe('completed');
    expect(read(t.root, 'test-cases/requisitions/raise.md')).toContain('including VAT');
  });

  it('refuses paths outside tests/ and src/ and unchanged files', async () => {
    const { t, lead } = await setup();
    for (const p of ['../etc/passwd', '.env', 'tests/../.env', 'test-cases/requisitions/raise.md'])
      expect((await t.c('GET', `/api/code-changes/file?path=${encodeURIComponent(p)}`)).status).toBe(400);
    const r = await t.c('POST', '/api/code-changes/decision', {
      cookie: lead,
      body: { decision: 'approve', files: { 'src/pages/RaisePage.ts': 'a'.repeat(64) } },
    });
    expect(r.status).toBe(409);
    expect(r.text).toContain('nothing to review');
  });

  it('shows the requirement’s automation: commands, cases and their tests', async () => {
    const { t, id } = await setup();
    const v = await t.json<AutomationView>('GET', `/api/requirements/${id}/automation`);
    expect(v.command).toBe(`/automate-requirement ${id}`);
    expect(v.healCommand).toBe(`/heal-tests ${id}`);
    expect(v.cases.map((c) => [c.id, c.status, c.criticality])).toEqual([
      ['RSE-01', 'Approved', 'Critical'],
      ['RSE-02', 'Approved', 'Normal'],
    ]);
    expect(v.failures).toEqual([]);
    expect(v.failuresFromRun).toBeNull();
  });
});

describe('framework rules scan', () => {
  it('flags raw selectors, page objects built in specs, waits, missing case IDs and XPath', () => {
    const root = tempRepo({
      'tests/a/bad.spec.ts': [
        "import { test } from '@playwright/test';",
        "test('no id here', async ({ page }) => {",
        "  await page.getByRole('button').click();",
        '  const p = new LoginPage(page);',
        '  await page.waitForTimeout(500);',
        '});',
      ].join('\n'),
      'tests/a/good.spec.ts': SPEC,
      'src/pages/X.ts': "this.x = page.locator('//div');\n",
    });
    dirs.push(root);
    const f = frameworkFindings(root);
    const msgs = f.map((x) => `${x.file}:${x.line} ${x.message}`);
    expect(msgs.some((m) => m.startsWith('tests/a/bad.spec.ts:1 ') && m.includes('@fixtures'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('tests/a/bad.spec.ts:2 ') && m.includes('case ID'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('tests/a/bad.spec.ts:3 ') && m.includes('raw selector'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('tests/a/bad.spec.ts:4 ') && m.includes('fixture'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('tests/a/bad.spec.ts:5 ') && m.includes('waitForTimeout'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('src/pages/X.ts:1 ') && m.includes('XPath'))).toBe(true);
    expect(f.filter((x) => x.file === 'tests/a/good.spec.ts')).toEqual([]);
    expect(fs.existsSync(path.join(root, 'tests'))).toBe(true);
  });
});
