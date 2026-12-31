// Shared setup for the code-review, quality and execution tests (v2 Phases 4-5): a Requirement Studio app on a
// throwaway git repository with approved cases, replaced quality commands, and a quality-run helper.
import { execFileSync } from 'node:child_process';
import { expect } from 'vitest';
import type { CasesView, LinkedTest, PlanView, QualityRunInfo } from '../shared/types.ts';
import { CASES, created, PLAN, start, write } from './lifecycle-helpers.ts';

export type T = Awaited<ReturnType<typeof start>>;
type Exec = (file: string, args: string[]) => Promise<{ code: number; output: string }>;

export const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
export function gitInit(root: string) {
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
}

export const PAGE = `import type { Page } from '@playwright/test';\nexport class RaisePage {\n  constructor(readonly page: Page) {}\n}\n`;
export const SPEC = `import { test, expect } from '@fixtures';\n\ntest('RSE-01 raise with one line', async ({ loggedIn }) => {\n  await expect(loggedIn.page).toHaveURL(/workspace/);\n});\n\ntest('RSE-02 quantity zero', async ({ loggedIn }) => {\n  await expect(loggedIn.page).toHaveURL(/workspace/);\n});\n`;

/** Every command passes; the typecheck fails while `failTypecheck.on` is set; `hold` keeps the lint waiting. */
export function fakeExec(failTypecheck = { on: false }, hold?: () => Promise<void>): Exec {
  return async (_file, args) => {
    if (hold && args.some((a) => a.includes('oxlint'))) await hold();
    const tsc = args.some((a) => a.includes('typescript'));
    if (tsc && failTypecheck.on) return { code: 2, output: 'tests/x.spec.ts(1,1): error TS2304: nope' };
    return { code: 0, output: tsc ? '' : 'OK' };
  };
}

export async function approvedRequirement(t: T, lead: string) {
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
  return { id, base };
}

export async function qualityRun(t: T, cookie: string | undefined, reqId: string | null) {
  const r = await t.c('POST', '/api/quality/runs', { cookie, body: { reqId } });
  expect(r.status, r.text).toBe(202);
  const { runId } = JSON.parse(r.text) as { runId: number };
  for (let i = 0; i < 100; i++) {
    const run = await t.json<QualityRunInfo>('GET', `/api/quality/runs/${runId}`);
    if (run.status !== 'running') return run;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error('quality run did not finish');
}

export async function setup(
  opts: { failTypecheck?: { on: boolean }; hold?: () => Promise<void>; tests?: LinkedTest[]; projects?: string[] } = {},
) {
  const t = await start({
    qualityExec: fakeExec(opts.failTypecheck, opts.hold),
    files: { 'src/pages/RaisePage.ts': PAGE, 'tests/seed.spec.ts': "import { test } from '@fixtures';\n" },
    tests: opts.tests,
    projects: opts.projects,
  });
  gitInit(t.root);
  const lead = await t.login('lead');
  const { id, base } = await approvedRequirement(t, lead);
  return { t, lead, id, base };
}
