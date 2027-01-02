// v2 Phase 2: analysis approval → planner run → plan review (rework, approval, lock) → case writer run → case review.
// Runs against a throwaway repository; agent runs come from real hook records through the collector.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CasesView, PlanView, RequirementDetail, TimelineStage } from '../shared/types.ts';
import {
  appendReview,
  caseHash,
  findCaseBlock,
  parsePlan,
  setCaseFields,
  setPlanFields,
} from '../server/lifecycle/files.ts';
import { tempRepo } from './helpers.ts';
import { CASES, created, dirs, PLAN, read, stage, start, write } from './lifecycle-helpers.ts';

describe('plan and case files', () => {
  it('parses the plan checklist and locks content, not the Status line or review history', () => {
    const p = parsePlan(PLAN());
    expect(p.status).toBe('Draft');
    expect(p.sections.every((s) => s.present)).toBe(true);
    expect(p.scenarios).toBe(2);
    const approved = appendReview(
      setPlanFields(PLAN(), 'Approved', 'Lead Person, 2026-12-18'),
      '2026-12-18 — approved',
    );
    expect(parsePlan(approved)).toMatchObject({
      status: 'Approved',
      approved: 'Lead Person, 2026-12-18',
      hash: p.hash,
    });
    expect(parsePlan(approved).reviewHistory).toEqual(['2026-12-18 — approved']);
    expect(parsePlan(PLAN('second')).hash).not.toBe(p.hash);
  });

  it('changes only one case block and keeps CRLF line endings', () => {
    const crlf = CASES.replace(/\n/g, '\r\n');
    const out = setCaseFields(crlf, 'RSE-02', 'Approved', 'Lead Person, 2026-12-18');
    expect(out).toContain('\r\n');
    expect(out).not.toMatch(/[^\r]\n/);
    const b1 = findCaseBlock(out, 'RSE-01')!;
    const b2 = findCaseBlock(out, 'RSE-02')!;
    expect(b1.lines.join('\n')).toContain('**Status:** Draft');
    expect(b2.lines.join('\n')).toContain('**Status:** Approved');
    expect(b2.lines.join('\n')).toContain('**Approved:** Lead Person, 2026-12-18');
    expect(caseHash(b2.lines)).toBe(caseHash(findCaseBlock(CASES, 'RSE-02')!.lines));
  });
});

describe('requirement lifecycle (v2 Phase 2)', () => {
  it('runs analysis → plan → cases with real agent runs, rework, approval and locks', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const senior = await t.login('senior');
    const tester = await t.login('tester');
    const d0 = await created(t, lead);
    const id = d0.reqId;
    const base = `/api/requirements/${id}`;

    // --- analysis: Test Lead only, on the current version; writes the snapshot planning reads
    expect((await t.c('POST', `${base}/analysis`, { cookie: tester, body: { version: 1 } })).status).toBe(403);
    expect((await t.c('POST', `${base}/analysis`, { cookie: lead, body: { version: 2 } })).status).toBe(409);
    await t.json('POST', `${base}/analysis`, {
      cookie: lead,
      body: { version: 1, clarifications: 'Currency is EUR.' },
    });
    const snap = read(t.root, `requirements/${id}.md`);
    expect(snap).toContain('Requester raises a requisition');
    expect(snap).toContain('Currency is EUR.');
    expect(snap).toMatch(/Analysis approved:\*\* Lead Person, \d{4}-\d{2}-\d{2}/);
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'analysis').status).toBe('completed');
    expect(stage(d, 'planning')).toMatchObject({
      status: 'pending',
      note: `Run /plan-requirement ${id} in Claude Code`,
    });

    // --- planner running (real hook records, linked by REQ-ID), then finished with a plan file
    t.agentRun('/plan-requirement', id, false);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning').status).toBe('running');
    write(t.root, `test-plans/${id}.md`, PLAN());
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning').status).toBe('running'); // the run has not finished yet
    t.agentRun('/plan-requirement', id, true); // a second, finished session (the first is still open)
    t.db.prepare("UPDATE workflow SET status = 'completed' WHERE req_id = ?").run(id);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning').status).toBe('completed');
    expect(stage(d, 'plan_approval').status).toBe('waiting_approval');

    let plan = await t.json<PlanView>('GET', `${base}/plan`);
    expect(plan).toMatchObject({ exists: true, status: 'Draft', version: 1, scenarios: 2 });
    expect(plan.sections.filter((s) => s.present)).toHaveLength(13);
    expect(plan.runs[0].executions[0]?.agentName).toBe('playwright-test-planner');
    expect(plan.runs.flatMap((r) => r.files.map((f) => f.path))).toContain(`test-plans/${id}.md`);

    // --- review: stale hash refused; Senior QA may comment but not decide; request changes sends it back
    expect(
      (await t.c('POST', `${base}/plan/decision`, { cookie: lead, body: { decision: 'approve', contentHash: 'old' } }))
        .status,
    ).toBe(409);
    expect(
      (
        await t.c('POST', `${base}/plan/decision`, {
          cookie: senior,
          body: { decision: 'approve', contentHash: plan.contentHash },
        })
      ).status,
    ).toBe(403);
    await t.json('POST', `${base}/plan/decision`, {
      cookie: senior,
      body: { decision: 'comment', comment: 'Add a negative case.', contentHash: plan.contentHash },
    });
    expect(
      (
        await t.c('POST', `${base}/plan/decision`, {
          cookie: lead,
          body: { decision: 'request_changes', contentHash: plan.contentHash },
        })
      ).status,
    ).toBe(400); // needs a comment
    await t.json('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'request_changes', comment: 'Cover quantity above 999.', contentHash: plan.contentHash },
    });
    expect(read(t.root, `test-plans/${id}.md`)).toMatch(/\*\*Status:\*\* Changes requested/);
    expect(read(t.root, `test-plans/${id}.md`)).toMatch(
      /Lead Person requested changes on plan version 1: Cover quantity above 999\./,
    );
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning')).toMatchObject({ status: 'pending' });
    expect(stage(d, 'plan_approval').status).toBe('pending');

    // --- the planner writes version 2 (keeping the review history); it goes back for approval
    const history = read(t.root, `test-plans/${id}.md`).split('## Review history')[1];
    write(t.root, `test-plans/${id}.md`, `${PLAN('second')}\n## Review history${history}`);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'plan_approval').status).toBe('waiting_approval');
    plan = await t.json<PlanView>('GET', `${base}/plan`);
    expect(plan.version).toBe(2);
    expect(plan.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(plan.reviewHistory.length).toBe(2);
    await t.json('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'approve', contentHash: plan.contentHash },
    });
    const approvedText = read(t.root, `test-plans/${id}.md`);
    expect(approvedText).toMatch(/\*\*Status:\*\* Approved/);
    expect(approvedText).toMatch(/\*\*Approved:\*\* Lead Person, \d{4}-\d{2}-\d{2}/);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'plan_approval').status).toBe('completed');
    expect(stage(d, 'case_generation').note).toBe(`Run /write-cases ${id} in Claude Code`);

    // --- the approved plan is locked: an edit blocks case generation until restored
    write(t.root, `test-plans/${id}.md`, approvedText.replace('Automate S-01', 'Automate only S-01'));
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_generation').status).toBe('blocked');
    expect((await t.json<PlanView>('GET', `${base}/plan`)).changedAfterApproval).toBe(true);
    write(t.root, `test-plans/${id}.md`, approvedText);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_generation').status).toBe('pending');

    // --- case writer: cases that name the requirement appear; the other requirement's case does not
    write(t.root, 'test-cases/requisitions/raise.md', CASES);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_generation').status).toBe('completed');
    expect(stage(d, 'case_approval').status).toBe('waiting_approval');
    let cases = await t.json<CasesView>('GET', `${base}/cases`);
    expect(cases.cases.map((x) => [x.id, x.criticality])).toEqual([
      ['RSE-01', 'Critical'],
      ['RSE-02', 'Normal'],
    ]);
    const hash = Object.fromEntries(cases.cases.map((x) => [x.id, x.contentHash]));

    // --- bulk review: a tester cannot; a stale hash changes nothing; approve one, reject the other
    expect(
      (await t.c('POST', `${base}/cases/decision`, { cookie: tester, body: { decision: 'approve', cases: hash } }))
        .status,
    ).toBe(403);
    const before = read(t.root, 'test-cases/requisitions/raise.md');
    expect(
      (
        await t.c('POST', `${base}/cases/decision`, {
          cookie: lead,
          body: { decision: 'approve', cases: { ...hash, 'RSE-02': 'stale' } },
        })
      ).status,
    ).toBe(409);
    expect(read(t.root, 'test-cases/requisitions/raise.md')).toBe(before);
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'request_changes', comment: 'Say which error text.', cases: { 'RSE-02': hash['RSE-02'] } },
    });
    expect(read(t.root, `test-plans/${id}.md`)).toContain(
      'requested changes on case RSE-02 (version 1): Say which error text.',
    );
    expect((await t.json<PlanView>('GET', `${base}/plan`)).changedAfterApproval).toBe(false); // review history is not plan content
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': hash['RSE-01'] } },
    });
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval')).toMatchObject({ status: 'waiting_approval', note: '1 of 2 case(s) to review' });
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'reject', comment: 'Covered elsewhere.', cases: { 'RSE-02': hash['RSE-02'] } },
    });
    const file = read(t.root, 'test-cases/requisitions/raise.md');
    expect(findCaseBlock(file, 'RSE-01')!.lines.join('\n')).toMatch(
      /Status:\*\* Approved[\s\S]*Approved:\*\* Lead Person, \d{4}/,
    );
    expect(findCaseBlock(file, 'RSE-02')!.lines.join('\n')).toContain('**Status:** Deprecated');
    expect(findCaseBlock(file, 'OTH-01')!.lines.join('\n')).toContain('**Status:** Draft');
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval')).toMatchObject({ status: 'completed', note: '1 approved, 1 rejected' });

    // --- an approved case edited afterwards is flagged
    fs.writeFileSync(
      path.join(t.root, 'test-cases/requisitions/raise.md'),
      file.replace('The total is €20.00.', 'The total is €21.00.'),
    );
    cases = await t.json<CasesView>('GET', `${base}/cases`);
    expect(cases.cases.find((x) => x.id === 'RSE-01')).toMatchObject({
      changedAfterApproval: true,
      settled: false,
      version: 2,
    });
    expect(cases.counts.changedAfterApproval).toBe(1);

    // --- timeline and audit
    const tl = await t.json<TimelineStage[]>('GET', `${base}/timeline`);
    expect(tl.find((s) => s.key === 'planning')!.runs.length).toBe(2);
    expect(tl.find((s) => s.key === 'plan_approval')!.decisions.map((x) => x.decision)).toEqual([
      'approve',
      'request_changes',
      'comment',
    ]);
    expect(tl.find((s) => s.key === 'case_approval')!.artifacts).toEqual(['test-cases/requisitions/raise.md']);
    const actions = (
      t.db.prepare('SELECT action FROM audit_event WHERE workflow_id = ? ORDER BY audit_id').all(id) as {
        action: string;
      }[]
    ).map((a) => a.action);
    expect(actions).toEqual([
      'requirement.create',
      'analysis.approve',
      'plan.comment',
      'plan.request_changes',
      'plan.approve',
      'case.request_changes',
      'case.approve',
      'case.reject',
    ]);
    expect(() => t.db.exec('DELETE FROM review_decision')).toThrow(/cannot be deleted/);
  });

  it('records the REQ-ID of /plan-requirement and /write-cases from the real hook', async () => {
    const { spawnSync } = await import('node:child_process');
    const hook = path.resolve(import.meta.dirname, '../../.claude/hooks/agent-events.mjs');
    const root = tempRepo({ '.git/HEAD': 'ref: refs/heads/main\n' });
    dirs.push(root);
    const spool = path.join(root, '.dashboard', 'events');
    for (const prompt of [
      '/plan-requirement REQ-2026-001',
      '/write-cases REQ-2026-001 please',
      '/plan-requirement not-an-id',
    ])
      spawnSync(process.execPath, [hook], {
        input: JSON.stringify({ session_id: 's', hook_event_name: 'UserPromptSubmit', prompt }),
        env: { ...process.env, QA_DASHBOARD_ROOT: root, QA_DASHBOARD_SPOOL: spool },
        encoding: 'utf8',
      });
    const recs = fs
      .readdirSync(spool)
      .flatMap((f) => fs.readFileSync(path.join(spool, f), 'utf8').split('\n').filter(Boolean))
      .map((l) => JSON.parse(l) as { data: Record<string, unknown> });
    expect(recs.map((r) => [r.data.command, r.data.reqId ?? null])).toEqual([
      ['/plan-requirement', 'REQ-2026-001'],
      ['/write-cases', 'REQ-2026-001'],
      ['/plan-requirement', null],
    ]);
  });

  it('refuses decisions out of order', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const id = (await created(t, lead)).reqId;
    const base = `/api/requirements/${id}`;
    expect(
      (await t.c('POST', `${base}/plan/decision`, { cookie: lead, body: { decision: 'approve', contentHash: 'x' } }))
        .status,
    ).toBe(404);
    write(t.root, `test-plans/${id}.md`, PLAN());
    const plan = await t.json<PlanView>('GET', `${base}/plan`);
    const r = await t.c('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'approve', contentHash: plan.contentHash },
    });
    expect(r.status).toBe(409);
    expect(r.text).toMatch(/not waiting for approval/);
    expect(
      (
        await t.c('POST', `${base}/cases/decision`, {
          cookie: lead,
          body: { decision: 'approve', cases: { 'RSE-01': 'x' } },
        })
      ).status,
    ).toBe(409);
  });
});

describe('scope lock (partial case approval)', () => {
  /** Walk a fresh requirement to case_approval = waiting_approval, with CASES on disk. Returns helpers + the content hash for RSE-01. */
  async function toCaseApproval() {
    const t = await start();
    const lead = await t.login('lead');
    const senior = await t.login('senior');
    const tester = await t.login('tester');
    const id = (await created(t, lead)).reqId;
    const base = `/api/requirements/${id}`;
    await t.json('POST', `${base}/analysis`, { cookie: lead, body: { version: 1 } });
    write(t.root, `test-plans/${id}.md`, PLAN());
    t.agentRun('/plan-requirement', id, true);
    t.db.prepare("UPDATE workflow SET status = 'completed' WHERE req_id = ?").run(id);
    const plan = await t.json<PlanView>('GET', `${base}/plan`);
    await t.json('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'approve', contentHash: plan.contentHash },
    });
    write(t.root, 'test-cases/requisitions/raise.md', CASES);
    const cases = await t.json<CasesView>('GET', `${base}/cases`);
    return {
      t,
      lead,
      senior,
      tester,
      id,
      base,
      hash: Object.fromEntries(cases.cases.map((x) => [x.id, x.contentHash])),
    };
  }

  it('lets the Test Lead lock the scope, completing case_approval with Drafts still open', async () => {
    const { t, lead, id, base, hash } = await toCaseApproval();
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval').status).toBe('waiting_approval');

    // Refused before any case is approved.
    expect((await t.c('POST', `${base}/cases/lock-scope`, { cookie: lead, body: {} })).status).toBe(409);

    // Approve RSE-01 only; RSE-02 stays Draft.
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': hash['RSE-01'] } },
    });
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval')).toMatchObject({
      status: 'waiting_approval',
      note: '1 of 2 case(s) to review',
    });

    // Lock scope: case_approval completes and automation note updates, although RSE-02 is still Draft.
    const locked = await t.json<CasesView>('POST', `${base}/cases/lock-scope`, { cookie: lead, body: {} });
    expect(locked.scopeLock).toMatchObject({ lockedBy: 'Lead Person' });
    expect(locked.scopeLock?.lockedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval')).toMatchObject({
      status: 'completed',
      note: '1 approved (scope locked), 1 deferred as Draft',
    });
    expect(stage(d, 'automation').note).toBe(`Run /automate-requirement ${id} in Claude Code`);

    // RSE-02 stays Draft on disk (not deprecated).
    const raise = read(t.root, 'test-cases/requisitions/raise.md');
    expect(raise).toContain('### RSE-02');
    expect(raise.split('### RSE-02')[1]).toMatch(/\*\*Status:\*\* Draft/);

    // Re-locking is refused.
    expect((await t.c('POST', `${base}/cases/lock-scope`, { cookie: lead, body: {} })).status).toBe(409);
  });

  it('refuses the lock for a tester role; a senior QA with case.decide permission may lock', async () => {
    const { t, lead, senior, tester, base, hash } = await toCaseApproval();
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': hash['RSE-01'] } },
    });
    expect((await t.c('POST', `${base}/cases/lock-scope`, { cookie: tester, body: {} })).status).toBe(403);
    // Senior QA does not have case.decide by default; this records the current permission model.
    expect((await t.c('POST', `${base}/cases/lock-scope`, { cookie: senior, body: {} })).status).toBe(403);
  });

  it('records a scope.lock audit event', async () => {
    const { t, lead, id, base, hash } = await toCaseApproval();
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': hash['RSE-01'] } },
    });
    await t.json('POST', `${base}/cases/lock-scope`, { cookie: lead, body: {} });
    const audit = t.db
      .prepare("SELECT action, detail FROM audit_event WHERE workflow_id = ? AND action = 'scope.lock'")
      .all(id) as { action: string; detail: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0].detail).toBe('1 approved, 1 deferred as Draft');
  });

  it('starts a new iteration: reopens case_approval through release when Draft cases remain', async () => {
    const { t, lead, id, base, hash } = await toCaseApproval();
    // Lock the first batch (RSE-01 approved, RSE-02 deferred as Draft).
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: { 'RSE-01': hash['RSE-01'] } },
    });
    await t.json('POST', `${base}/cases/lock-scope`, { cookie: lead, body: {} });
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval').status).toBe('completed');

    // A tester is refused; the Test Lead starts a new iteration.
    const tester = await t.login('tester');
    expect((await t.c('POST', `${base}/cases/unlock-scope`, { cookie: tester, body: {} })).status).toBe(403);
    const after = await t.json<CasesView>('POST', `${base}/cases/unlock-scope`, { cookie: lead, body: {} });
    expect(after.scopeLock).toBeNull();
    expect(after.stageStatus).toBe('waiting_approval');
    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'case_approval').status).toBe('waiting_approval');
    for (const k of [
      'automation',
      'code_review',
      'quality',
      'build',
      'ci_execution',
      'manual_validation',
      'reconciliation',
      'release',
    ]) {
      expect(stage(d, k).status).toBe('pending');
    }
    const audit = t.db
      .prepare("SELECT action, detail FROM audit_event WHERE workflow_id = ? AND action = 'scope.iterate'")
      .all(id) as { action: string; detail: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0].detail).toBe('1 Draft case(s) available for the next batch');
  });

  it('refuses iteration when there are no Drafts left to approve', async () => {
    const { t, lead, base, hash } = await toCaseApproval();
    // Approve both RSE-01 and RSE-02; no Drafts remain.
    await t.json('POST', `${base}/cases/decision`, {
      cookie: lead,
      body: { decision: 'approve', cases: hash },
    });
    const r = await t.c('POST', `${base}/cases/unlock-scope`, { cookie: lead, body: {} });
    expect(r.status).toBe(409);
    expect(r.text).toMatch(/no draft cases left/i);
  });
});

describe('planning stage after a change request', () => {
  // A /plan-requirement run that writes the plan and stops at its gate is recorded `needs_human`, which
  // linkedRuns() reports as "failed". When a change request sends planning back to pending, that run must not
  // re-fail the stage: it is the run that produced the very plan under review.
  it('stays pending when the last planner run only stopped for a person', async () => {
    const t = await start();
    const lead = await t.login('lead');
    const d0 = await created(t, lead);
    const id = d0.reqId;
    const base = `/api/requirements/${id}`;

    await t.json('POST', `${base}/analysis`, { cookie: lead, body: { version: 1 } });
    t.agentRun('/plan-requirement', id, true);
    t.db.prepare("UPDATE workflow SET status = 'completed' WHERE req_id = ?").run(id);
    write(t.root, `test-plans/${id}.md`, PLAN());
    let d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning').status).toBe('completed');

    // The dashboard's own record of that run: it stopped for a person, before the plan was first seen.
    const firstSeen = (
      t.db.prepare('SELECT first_seen_at AS a FROM plan_version WHERE req_id = ? AND version = 1').get(id) as {
        a: string;
      }
    ).a;
    const before = new Date(Date.parse(firstSeen) - 60_000).toISOString();
    t.db
      .prepare(
        `INSERT INTO agent_run (agent_run_id, session_id, req_id, command, status, requested_by, requested_at,
           started_at, ended_at, stage_key) VALUES (?, ?, ?, '/plan-requirement', 'needs_human', 1, ?, ?, ?, 'planning')`,
      )
      .run('ar-test-1', 'sess-test-1', id, before, before, firstSeen);

    const plan = await t.json<PlanView>('GET', `${base}/plan`);
    await t.json('POST', `${base}/plan/decision`, {
      cookie: lead,
      body: { decision: 'approve', contentHash: plan.contentHash },
    });

    // The real path: a change request on the approved plan sends planning back to pending.
    const { crId } = await t.json<{ crId: number }>('POST', `${base}/change-requests`, {
      cookie: lead,
      body: { kind: 'plan', artifactId: id, contentHash: plan.contentHash, reason: 'Cases approved after this plan.' },
    });
    await t.json('POST', `${base}/change-requests/${crId}/decision`, {
      cookie: lead,
      body: { decision: 'approve', comment: 'Replanning.' },
    });

    d = await t.json<RequirementDetail>('GET', base);
    expect(stage(d, 'planning').status).toBe('pending');
    expect(stage(d, 'planning').note).not.toMatch(/needs a person/);
  });
});
