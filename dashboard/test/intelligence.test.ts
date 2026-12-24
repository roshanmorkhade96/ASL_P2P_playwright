// v2 Phase 9: defect traceability (links people make, gaps), richer failure and flaky analysis, notifications (once per
// occurrence, channels off by default, never repeated) and release history.
import { describe, expect, it, vi } from 'vitest';
import type { DefectsView, FailureIntelligence, NotificationsView, ReleaseHistory } from '../shared/types.ts';
import { classify } from '../server/failures/classify.ts';
import { refreshSignatures } from '../server/failures/store.ts';
import { normaliseDefectRef } from '../server/defects/defects.ts';
import { recentChanges } from '../server/executive/changes.ts';
import { scanNotifications, type NotificationSenders } from '../server/notifications/notifications.ts';
import { created, start } from './lifecycle-helpers.ts';

const CASES = `# Raise a requisition

Requirement: REQ-01

## Cases

### RQS-01 — Raise with one line
- **Status:** Automated
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-01
- **Automated in:** tests/requisitions/raise.spec.ts
- **Approved:** Lead Person, 2026-12-01

### RQS-02 — Raise with two lines
- **Status:** Automated
- **Priority:** Medium
- **Requirement:** REQ-01
- **Automated in:** tests/requisitions/raise.spec.ts
- **Approved:** Lead Person, 2026-12-01

### RQS-03 — No requirement named
- **Status:** Draft
- **Priority:** Low
`;
const FILES = {
  'test-cases/requisitions/raise.md': CASES,
  'requirements/REQ-01-pack.md': '# REQ-01 pack\n\n## Raise\n',
  'requirements/REQ-02-reports.md': '# REQ-02 reports\n\n## Reports\n',
};

type T = Awaited<ReturnType<typeof start>>;
function recordRun(
  t: T,
  id: string,
  at: string,
  results: [string, string, string?][],
  opts: { source?: string; project?: string } = {},
) {
  const failed = results.filter((r) => r[1] !== 'passed').length;
  t.db
    .prepare(
      `INSERT INTO test_run (run_id, source, trigger, started_at, branch, total, passed, failed, ingested_at)
       VALUES (?, ?, 'local', ?, 'main', ?, ?, ?, ?)`,
    )
    .run(id, opts.source ?? 'local', at, results.length, results.length - failed, failed, at);
  for (const [caseId, status, message] of results)
    t.db
      .prepare(
        `INSERT INTO test_result (run_id, case_id, title, spec_file, project, status, error_message)
         VALUES (?, ?, ?, 'tests/requisitions/raise.spec.ts', ?, ?, ?)`,
      )
      .run(id, caseId, `${caseId} test`, opts.project ?? 'chromium', status, message ?? null);
  refreshSignatures(t.db);
}
const LOCATOR = "Error: locator.click: strict mode violation: getByRole('button', { name: 'Submit' }) resolved to 2";

describe('failure categories (Phase 9)', () => {
  it('recognises missing shared demo data as a test-data failure, with the rule that matched', () => {
    const c = classify('Error: No record link found for "Office chairs" (href: null)', null);
    expect(c.category).toBe('test-data');
    expect(c.rule).toMatch(/shared demo data/);
    expect(classify('expect(locator).toHaveText(expected)', null).category).toBe('assertion');
  });

  it('accepts only a Jira key or an http(s) URL as a defect reference', () => {
    expect(normaliseDefectRef(' p2p-42 ')).toBe('P2P-42');
    expect(normaliseDefectRef('https://tracker.example/bug/7')).toBe('https://tracker.example/bug/7');
    expect(normaliseDefectRef('javascript:alert(1)')).toBeNull();
    expect(normaliseDefectRef('fix it')).toBeNull();
  });
});

describe('defect traceability (Phase 9)', () => {
  it('links a failure to a defect only for a signed-in person, once, and audits it; nothing is changed or deleted', async () => {
    const t = await start({ files: FILES });
    recordRun(t, 'local:1', '2026-12-18T08:00:00Z', [
      ['RQS-01', 'failed', LOCATOR],
      ['RQS-02', 'passed'],
    ]);
    const tester = await t.login('tester');
    const fi = await t.json<FailureIntelligence>('GET', '/api/failures');
    const g = fi.groups[0];
    expect(g).toMatchObject({ category: 'locator', features: ['requisitions'], defects: [], alsoPasses: false });
    expect(g.suggestion).toMatch(/page object/);

    const body = { targetKind: 'signature', signatureId: g.signatureId, defectRef: 'p2p-42', note: 'Submit doubled' };
    expect((await t.c('POST', '/api/defects/links', { body })).status).toBe(401);
    expect(
      (await t.c('POST', '/api/defects/links', { cookie: tester, body: { ...body, defectRef: 'nope' } })).status,
    ).toBe(400);
    expect(
      (
        await t.c('POST', '/api/defects/links', {
          cookie: tester,
          body: { targetKind: 'case', caseId: 'XYZ-99', defectRef: 'P2P-1' },
        })
      ).status,
    ).toBe(404);
    const ok = await t.json<{ defectRef: string }>('POST', '/api/defects/links', { cookie: tester, body });
    expect(ok.defectRef).toBe('P2P-42');
    expect((await t.c('POST', '/api/defects/links', { cookie: tester, body })).status).toBe(409);

    const after = await t.json<FailureIntelligence>('GET', '/api/failures');
    expect(after.groups[0].defects).toEqual([{ ref: 'P2P-42', via: 'failure' }]);
    const d = await t.json<DefectsView>('GET', '/api/defects');
    expect(d.defects).toHaveLength(1);
    expect(d.defects[0]).toMatchObject({ ref: 'P2P-42', kind: 'jira', cases: ['RQS-01'], requirements: ['REQ-01'] });
    expect(d.defects[0].sources[0]).toMatchObject({ kind: 'failure', by: 'Tester Person', note: 'Submit doubled' });
    expect(d.defects[0].latest.map((l) => [l.caseId, l.status])).toEqual([['RQS-01', 'failed']]);
    expect(d.gaps.failuresWithoutDefect).toEqual([]);

    const audit = t.db.prepare(`SELECT action, actor, detail FROM audit_event WHERE action LIKE 'defect.%'`).all();
    expect(audit).toEqual([{ action: 'defect.link', actor: 'Tester Person', detail: 'P2P-42' }]);
    expect(() => t.db.prepare(`UPDATE defect_link SET defect_ref = 'X-1'`).run()).toThrow(/cannot be changed/);
    expect(() => t.db.prepare('DELETE FROM defect_link').run()).toThrow(/cannot be deleted/);

    // Unlinking is a new record; the failure shows up as a gap again.
    await t.json('POST', '/api/defects/links', { cookie: tester, body: { ...body, action: 'unlink' } });
    const gaps = (await t.json<DefectsView>('GET', '/api/defects')).gaps;
    expect(gaps.failuresWithoutDefect.map((x) => x.caseIds)).toEqual([['RQS-01']]);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM defect_link').get()).toEqual({ n: 2 });
  });

  it('lists cases without a requirement and requirements without approved coverage', async () => {
    const t = await start({ files: FILES });
    const d = await t.json<DefectsView>('GET', '/api/defects');
    expect(d.defects).toEqual([]);
    expect(d.gaps.casesWithoutRequirement.map((c) => c.caseId)).toEqual(['RQS-03']);
    expect(d.gaps.requirementsWithoutCoverage).toEqual([
      { id: 'REQ-02', title: 'REQ-02 reports', source: 'document', cases: 0, eligible: 0 },
    ]);
    // A failure that passed since is not a gap.
    recordRun(t, 'local:1', '2026-12-18T08:00:00Z', [['RQS-02', 'failed', 'Error: expect(received).toBe(expected)']]);
    recordRun(t, 'local:2', '2026-12-18T09:00:00Z', [['RQS-02', 'passed']]);
    expect((await t.json<DefectsView>('GET', '/api/defects')).gaps.failuresWithoutDefect).toEqual([]);
  });

  it('measures how flaky a test is: flake rate, last failure, and the builds it failed on', async () => {
    const t = await start({ files: FILES });
    recordRun(t, 'local:1', '2026-12-18T08:00:00Z', [['RQS-02', 'failed', 'Error: Timeout 5000ms exceeded']]);
    recordRun(t, 'local:2', '2026-12-18T09:00:00Z', [['RQS-02', 'passed']]);
    recordRun(t, 'local:3', '2026-12-18T10:00:00Z', [['RQS-02', 'failed', 'Error: Timeout 5000ms exceeded']]);
    const fi = await t.json<FailureIntelligence>('GET', '/api/failures');
    expect(fi.intermittent[0]).toMatchObject({
      caseId: 'RQS-02',
      flips: 2,
      flakeRate: 1,
      firstFailAt: '2026-12-18T08:00:00Z',
      lastFailAt: '2026-12-18T10:00:00Z',
      lastStatus: 'failed',
    });
    expect(fi.groups[0].alsoPasses).toBe(true);
  });
});

describe('notifications (Phase 9)', () => {
  const fakes = () => {
    const email = vi.fn(async () => undefined);
    return { email, senders: { email } satisfies NotificationSenders };
  };

  it('starts from the first scan, notifies each occurrence once, and sends on no channel by default', async () => {
    const t = await start({ files: FILES });
    const { email, senders } = fakes();
    recordRun(t, 'gha:1:1', '2026-01-01T08:00:00Z', [['RQS-02', 'failed', 'x']], { source: 'github-actions' });
    // First scan: sets the start; the old CI failure is history.
    expect(await scanNotifications(t.db, new Set(['RQS-01']), senders, {}, new Date('2026-12-18T09:00:00Z'))).toEqual({
      created: 0,
      deliveries: [],
    });
    recordRun(t, 'gha:2:1', '2026-12-18T10:00:00Z', [['RQS-01', 'failed', 'y']], { source: 'github-actions' });
    const now = new Date('2026-12-18T10:05:00Z');
    const first = await scanNotifications(t.db, new Set(['RQS-01']), senders, {}, now);
    expect(first.created).toBe(2); // CI failed + critical test failed
    expect(first.deliveries).toEqual([]);
    expect(email).not.toHaveBeenCalled();
    expect((await scanNotifications(t.db, new Set(['RQS-01']), senders, {}, now)).created).toBe(0);

    const v = await t.json<NotificationsView>('GET', '/api/notifications');
    expect(v.items.map((i) => i.event).sort()).toEqual(['ci_failed', 'critical_test_failed']);
    expect(v.items.find((i) => i.event === 'critical_test_failed')?.title).toBe('Critical test failed: RQS-01');
    expect(v.since).toBe('2026-12-18T09:00:00.000Z');
    expect(v.rules.every((r) => r.enabled && r.channels.join() === 'dashboard')).toBe(true);
  });

  it('only a Test Lead changes a rule; email is then sent once per occurrence, and failures are recorded, not retried', async () => {
    const t = await start({ files: FILES });
    const { email, senders } = fakes();
    await scanNotifications(t.db, new Set(), senders, {}, new Date('2026-12-18T09:00:00Z'));
    const lead = await t.login('lead');
    const senior = await t.login('senior');
    const rule = { event: 'ci_failed', enabled: true, channels: ['dashboard', 'email', 'teams'] };
    expect((await t.c('POST', '/api/notifications/rules', { cookie: senior, body: rule })).status).toBe(403);
    expect(
      (await t.c('POST', '/api/notifications/rules', { cookie: lead, body: { ...rule, event: 'nope' } })).status,
    ).toBe(400);
    await t.json('POST', '/api/notifications/rules', { cookie: lead, body: rule });
    await t.json('POST', '/api/notifications/rules', {
      cookie: lead,
      body: { event: 'critical_test_failed', enabled: false, channels: ['dashboard'] },
    });

    const later = new Date(Date.now() + 60_000);
    recordRun(t, 'gha:3:1', later.toISOString(), [['RQS-01', 'failed', 'z']], { source: 'github-actions' });
    const r = await scanNotifications(t.db, new Set(['RQS-01']), senders, {}, later);
    expect(r.created).toBe(1); // critical_test_failed is off
    expect(r.deliveries).toEqual([
      { channel: 'email', status: 'sent' },
      { channel: 'teams', status: 'skipped' }, // not configured
    ]);
    expect(email).toHaveBeenCalledTimes(1);
    await scanNotifications(t.db, new Set(['RQS-01']), senders, {}, later);
    expect(email).toHaveBeenCalledTimes(1);

    const failing: NotificationSenders = {
      email: async () => {
        throw new Error('535 auth failed for pass=hunter2');
      },
    };
    recordRun(t, 'gha:4:1', new Date(later.getTime() + 1000).toISOString(), [['RQS-02', 'failed', 'w']], {
      source: 'github-actions',
    });
    const f = await scanNotifications(t.db, new Set(), failing, { SMTP_PASS: 'hunter2' }, later);
    expect(f.deliveries[0]).toEqual({ channel: 'email', status: 'failed' });
    const detail = t.db.prepare(`SELECT detail FROM notification_delivery WHERE status = 'failed'`).get() as {
      detail: string;
    };
    expect(detail.detail).not.toContain('hunter2');
    expect(t.db.prepare(`SELECT COUNT(*) AS n FROM audit_event WHERE action = 'notification.rule'`).get()).toEqual({
      n: 2,
    });
  });

  it('notifies requirement and lifecycle events from the Requirement Studio', async () => {
    const t = await start({ files: FILES });
    await scanNotifications(t.db, new Set(), {}, {}, new Date('2000-01-01T00:00:00Z'));
    const lead = await t.login('lead');
    const req = await created(t, lead);
    await scanNotifications(t.db, new Set(), {}, {});
    const v = await t.json<NotificationsView>('GET', '/api/notifications');
    expect(v.items.map((i) => i.event)).toContain('requirement_submitted');
    expect(v.items.find((i) => i.event === 'requirement_submitted')?.link).toBe(`/requirements?id=${req.reqId}`);
  });
});

describe('release history (Phase 9)', () => {
  it('counts the recorded decisions per month, which ones were superseded, and the time to approval', async () => {
    const t = await start({ files: FILES });
    const lead = t.db.prepare(`SELECT user_id FROM app_user WHERE username = 'lead'`).get() as { user_id: number };
    t.db
      .prepare(
        `INSERT INTO build (build_id, build_no, commit_sha, code_state, first_seen_at) VALUES ('${'a'.repeat(40)}', 1, '${'a'.repeat(40)}', 'committed', '2026-11-30T10:00:00Z')`,
      )
      .run();
    const add = (scope: string, decision: string, at: string, reason: string | null) =>
      t.db
        .prepare(
          `INSERT INTO release_decision (scope_kind, scope_id, decision, build_ref, build_no, readiness_status, readiness_label,
             blockers_json, exceptions_json, reason, decided_by, decided_at)
           VALUES ('suite', ?, ?, ?, 1, 'ready', 'READY FOR RELEASE', '[]', '[]', ?, ?, ?)`,
        )
        .run(scope, decision, 'a'.repeat(40), reason, lead.user_id, at);
    add('requisitions/raise', 'rejected', '2026-11-30T12:00:00Z', 'Totals are wrong on two lines');
    add('requisitions/raise', 'approved', '2026-12-01T10:00:00Z', null);
    add('auth/sign-in', 'approved', '2026-12-02T10:00:00Z', null);
    const h = await t.json<ReleaseHistory>('GET', '/api/release/history');
    expect(h.totals).toEqual({
      decisions: 3,
      approved: 2,
      rejected: 1,
      superseded: 1,
      scopes: 2,
      currentlyApproved: 2,
      currentlyRejected: 0,
      medianLeadTimeHours: 36,
    });
    expect(h.months).toEqual([
      { month: '2026-11', approved: 0, rejected: 1 },
      { month: '2026-12', approved: 2, rejected: 0 },
    ]);
    expect(h.decisions[0]).toMatchObject({ scopeId: 'auth/sign-in', by: 'Lead Person', leadTimeHours: 48 });
    expect(h.decisions[2]).toMatchObject({ decision: 'rejected', superseded: true });
  });
});

describe('recent changes (Overview strip)', () => {
  it('counts what changed in the window from dated records: runs, tests that started or stopped failing, new failures', async () => {
    const t = await start({ files: FILES });
    recordRun(t, 'local:1', '2026-12-17T06:00:00Z', [
      ['RQS-01', 'passed'],
      ['RQS-02', 'failed', 'Error: Timeout 5000ms exceeded'],
    ]);
    recordRun(t, 'local:2', '2026-12-18T09:00:00Z', [
      ['RQS-01', 'failed', LOCATOR],
      ['RQS-02', 'passed'],
      ['RQS-03', 'failed', LOCATOR],
    ]);
    const c = recentChanges(t.db, 24, new Date('2026-12-18T12:00:00Z'));
    expect(c.since).toBe('2026-12-17T12:00:00.000Z');
    expect(c.runs).toEqual({ count: 1, passed: 1, failed: 2, latestRunId: 'local:2' });
    // RQS-03 has no result before the window, so it is a new test, not a newly failing one.
    expect(c.newlyFailing.count).toBe(1);
    expect(c.newlyFailing.tests[0]).toMatchObject({ caseId: 'RQS-01', runId: 'local:2' });
    expect(c.fixed.count).toBe(1);
    expect(c.fixed.tests[0].caseId).toBe('RQS-02');
    expect(c.approvals).toEqual({ cases: 0, plans: 0, code: 0, changesRequested: 0 });
    expect(c.releaseDecisions).toEqual({ approved: 0, rejected: 0 });

    const quiet = recentChanges(t.db, 24, new Date('2026-12-25T12:00:00Z'));
    expect(quiet.runs.count).toBe(0);
    expect(quiet.newlyFailing.count + quiet.fixed.count + quiet.newFailureGroups.count).toBe(0);

    expect((await t.c('GET', '/api/changes/recent?hours=0')).status).toBe(400);
    expect((await t.json<{ hours: number }>('GET', '/api/changes/recent?hours=48')).hours).toBe(48);
  });
});
