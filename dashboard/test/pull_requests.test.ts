// Pending Push view + PR creation (v2 Phase 11): reviewed code changes approved in Code Review are picked up,
// a target branch is chosen, and `gh pr create` is called through an injectable runner.
import { describe, expect, it } from 'vitest';
import type { PendingPushView, PullRequestCreated, CodeChangesView } from '../shared/types.ts';
import type { GhRunner, CreatedPr } from '../server/pr/github.ts';
import { approvedRequirement, gitInit, SPEC } from './code-helpers.ts';
import { start, write } from './lifecycle-helpers.ts';

/** A fake `gh` runner that records calls and returns a scripted PR URL. */
function fakeGh(behaviour: {
  status?: { ok: boolean; message: string };
  create?: (args: Parameters<GhRunner['createPr']>[0]) => CreatedPr;
}): GhRunner & { calls: Parameters<GhRunner['createPr']>[0][] } {
  const calls: Parameters<GhRunner['createPr']>[0][] = [];
  return {
    calls,
    status() {
      return behaviour.status ?? { ok: true, message: 'ok' };
    },
    createPr(args) {
      calls.push(args);
      return (
        behaviour.create?.(args) ?? {
          prNumber: 42,
          url: `https://github.com/example/repo/pull/42`,
        }
      );
    },
  };
}

/** Walk the full flow up to an approved spec for RSE-01, so the Pending Push view has something to show. */
async function withApprovedChange(gh: GhRunner) {
  const t = await start({ gh });
  gitInit(t.root);
  const lead = await t.login('lead');
  const { id } = await approvedRequirement(t, lead);
  // Write a spec that names an approved case of this requirement.
  const rel = 'tests/requisitions/raise.spec.ts';
  write(t.root, rel, SPEC);
  // The quality-check gate in decideFiles is not under test here; insert the approve decision directly with
  // the file's current content hash so pending.ts sees it as approved-on-current.
  const changes = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`, { cookie: lead });
  const spec = changes.files.find((f) => f.path === rel);
  if (!spec) throw new Error(`no code change recorded for ${rel}`);
  t.db
    .prepare(
      `INSERT INTO code_review_decision (req_id, path, change_type, content_hash, head_blob, decision, comment, user_id, decided_at)
       SELECT ?, ?, 'added', ?, NULL, 'approve', 'Looks good.', user_id, ?
       FROM app_user WHERE username = 'lead'`,
    )
    .run(id, rel, spec.contentHash, '2026-12-31T15:00:00Z');
  return { t, lead, id, rel, hash: spec.contentHash };
}

describe('Pending Push view and PR creation (v2 Phase 11)', () => {
  it('lists approved-on-current files, grouped by requirement', async () => {
    const gh = fakeGh({});
    const { t, lead, id, rel } = await withApprovedChange(gh);
    const view = await t.json<PendingPushView>('GET', '/api/pull-requests/pending', { cookie: lead });
    expect(view.items).toHaveLength(1);
    expect(view.items[0].reqId).toBe(id);
    expect(view.items[0].files.map((f) => f.path)).toContain(rel);
    expect(view.items[0].files[0].approvedBy).toBe('Lead Person');
    expect(view.ghStatus.ok).toBe(true);
  });

  it('opens a pull request through the gh runner and stores it; refuses a tester', async () => {
    const gh = fakeGh({});
    const { t, lead, id } = await withApprovedChange(gh);
    const view = await t.json<PendingPushView>('GET', '/api/pull-requests/pending', { cookie: lead });
    const target = view.targetBranches[0] ?? 'master';
    const tester = await t.login('tester');
    expect(
      (
        await t.c('POST', '/api/pull-requests', {
          cookie: tester,
          body: { reqId: id, targetBranch: target, title: `${id}: automation`, body: 'auto', draft: false },
        })
      ).status,
    ).toBe(403);
    const r = await t.json<PullRequestCreated>('POST', '/api/pull-requests', {
      cookie: lead,
      body: { reqId: id, targetBranch: target, title: `${id}: automation`, body: 'auto', draft: false },
    });
    expect(r.prNumber).toBe(42);
    expect(r.url).toMatch(/\/pull\/42$/);
    expect(gh.calls).toHaveLength(1);
    expect(gh.calls[0]).toMatchObject({ base: target, title: `${id}: automation`, body: 'auto' });
    const row = t.db.prepare('SELECT req_id, status, pr_number FROM opened_pr WHERE req_id = ?').get(id) as {
      req_id: string;
      status: string;
      pr_number: number;
    };
    expect(row).toMatchObject({ req_id: id, status: 'open', pr_number: 42 });
    const audit = t.db
      .prepare("SELECT action, detail FROM audit_event WHERE workflow_id = ? AND action = 'pr.create'")
      .all(id) as { action: string; detail: string }[];
    expect(audit).toHaveLength(1);
  });

  it('refuses when gh is not available', async () => {
    const gh = fakeGh({
      status: {
        ok: false,
        message: 'gh CLI not found on PATH. Install from https://cli.github.com/ and run `gh auth login`.',
      },
    });
    const { t, lead, id } = await withApprovedChange(gh);
    const view = await t.json<PendingPushView>('GET', '/api/pull-requests/pending', { cookie: lead });
    expect(view.ghStatus.ok).toBe(false);
    expect(view.ghStatus.message).toMatch(/gh auth login/);
    const target = view.targetBranches[0] ?? 'master';
    const r = await t.c('POST', '/api/pull-requests', {
      cookie: lead,
      body: { reqId: id, targetBranch: target, title: 'x', body: '' },
    });
    expect(r.status).toBe(503);
    expect(gh.calls).toHaveLength(0);
  });

  it('creates a remote branch when one does not exist (POST /branches)', async () => {
    const gh = fakeGh({});
    const { t, lead } = await withApprovedChange(gh);
    // The local git repo has no 'origin' remote, so the push will fail — but validate the route path:
    // name required, permission required, and the git failure bubbles up as a 502 (not a crash).
    expect(
      (
        await t.c('POST', '/api/pull-requests/branches', {
          cookie: lead,
          body: { name: 'bad name with space', base: 'main' },
        })
      ).status,
    ).toBe(400);
    const tester = await t.login('tester');
    expect(
      (await t.c('POST', '/api/pull-requests/branches', { cookie: tester, body: { name: 'v2-release', base: 'main' } }))
        .status,
    ).toBe(403);
    // No remote configured and no 'main' ref either — git rev-parse fails → 400.
    const r = await t.c('POST', '/api/pull-requests/branches', {
      cookie: lead,
      body: { name: 'v2-release', base: 'main' },
    });
    expect([400, 502]).toContain(r.status);
  });

  it('shows nothing when there are no approved-on-current files', async () => {
    const gh = fakeGh({});
    const t = await start({ gh });
    gitInit(t.root);
    const lead = await t.login('lead');
    const view = await t.json<PendingPushView>('GET', '/api/pull-requests/pending', { cookie: lead });
    expect(view.items).toEqual([]);
    expect(view.sourceBranch).not.toBeUndefined();
  });
});
