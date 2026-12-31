import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventCollector } from '../server/agents/collector.ts';
import { RunIngestor } from '../server/runs/ingest.ts';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db/index.ts';
import type { TestList } from '../server/repo/test-list.ts';
import { CASE_FILE, TEST, tempRepo } from './helpers.ts';

const SECRET = 'jira-token-value-that-must-not-leak';

interface Req {
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

function request(
  port: number,
  { method = 'GET', path, headers = {}, body }: Req,
): Promise<{ status: number; text: string; json: () => unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text, json: () => JSON.parse(text) as unknown }));
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function start(opts: { listerFails?: boolean; fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv } = {}) {
  const root = tempRepo({ 'test-cases/auth/sign-in.md': CASE_FILE, 'tests/auth/sign-in.spec.ts': '// SGN-01' });
  const { db, migrations } = openDb(':memory:');
  const list: TestList = {
    tests: [TEST('SGN-01 requester'), TEST('SGN-02 budget')],
    projects: ['chromium'],
    listedAt: '2026-12-16T00:00:00.000Z',
  };
  const lister = {
    lastError: null,
    get: () => (opts.listerFails ? Promise.reject(new Error(`boom ${SECRET}`)) : Promise.resolve(list)),
  };
  const collector = new EventCollector(db, `${root}/.dashboard/events`);
  const ingestor = new RunIngestor(db, root);
  const app = createApp({
    config: { repoRoot: root, host: '127.0.0.1', port: 0, dbFile: ':memory:', token: null, reportsPort: 4999 },
    db,
    migration: migrations.current,
    lister,
    collector,
    ingestor,
    env: opts.env ?? {
      JIRA_BASE_URL: 'https://example.atlassian.net',
      JIRA_EMAIL: 'qa@example.com',
      JIRA_API_TOKEN: SECRET,
    },
    fetchImpl: opts.fetchImpl,
  });
  const server = app.listen(0, '127.0.0.1');
  return { server, db, root, collector, ingestor, port: () => (server.address() as AddressInfo).port };
}

describe('API', () => {
  let ctx: ReturnType<typeof start>;
  const calls: string[] = [];
  beforeAll(async () => {
    ctx = start({
      fetchImpl: (async (url: string | URL | Request) => {
        calls.push(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    await new Promise((r) => ctx.server.once('listening', r));
  });
  afterAll(() => {
    ctx.server.close();
  });

  it('GET /api/health reports the schema', async () => {
    const r = await request(ctx.port(), { path: '/api/health' });
    expect(r.status).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, schema: '017_requirement_app_url.sql' });
  });

  it('GET /api/overview returns real case metrics and says what is not available', async () => {
    const r = await request(ctx.port(), { path: '/api/overview' });
    expect(r.status).toBe(200);
    const o = r.json() as {
      cases: { total: number; coverage: { percent: number } };
      latestRun: unknown;
      runsRecorded: number;
      agents: unknown;
      agentCollector: { totalEvents: number };
    };
    expect(o.cases.total).toBe(6);
    expect(o.cases.coverage.percent).toBe(66.7);
    expect(o.latestRun).toBeNull();
    expect(o.runsRecorded).toBe(0);
    expect(o.agents).toBeNull(); // no agent event recorded: no metrics, not zeros
    expect(o.agentCollector.totalEvents).toBe(0);
  });

  it('GET /api/test-cases filters by status, search and automation state', async () => {
    const byStatus = (await request(ctx.port(), { path: '/api/test-cases?status=Automated' })).json() as {
      cases: { id: string }[];
      total: number;
    };
    expect(byStatus.cases.map((c) => c.id)).toEqual(['SGN-01', 'SGN-06']);
    expect(byStatus.total).toBe(6);
    const search = (await request(ctx.port(), { path: '/api/test-cases?q=budget' })).json() as {
      cases: { id: string }[];
    };
    expect(search.cases.map((c) => c.id)).toEqual(['SGN-02']);
    const auto = (await request(ctx.port(), { path: '/api/test-cases?automation=automated-missing-test' })).json() as {
      cases: { id: string }[];
    };
    expect(auto.cases.map((c) => c.id)).toEqual(['SGN-06']);
    const req = (await request(ctx.port(), { path: '/api/test-cases?requirement=(none)' })).json() as {
      cases: { id: string }[];
    };
    expect(req.cases.map((c) => c.id)).toEqual(['SGN-03']);
  });

  it('rejects malformed query parameters', async () => {
    expect((await request(ctx.port(), { path: '/api/test-cases?status=a&status=b' })).status).toBe(400);
    expect((await request(ctx.port(), { path: `/api/test-cases?q=${'x'.repeat(101)}` })).status).toBe(400);
  });

  it('GET /api/test-cases/:id returns the detail, 400 for a bad ID, 404 for an unknown one', async () => {
    const ok = await request(ctx.port(), { path: '/api/test-cases/SGN-01' });
    expect(ok.status).toBe(200);
    expect(ok.json()).toMatchObject({
      id: 'SGN-01',
      steps: expect.any(Array),
      linkedTests: [expect.objectContaining({ title: 'SGN-01 requester' })],
    });
    expect((await request(ctx.port(), { path: '/api/test-cases/..%2F.env' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/test-cases/NOPE-99' })).status).toBe(404);
  });

  it('never sends secret values: integrations list names and set flags only', async () => {
    const r = await request(ctx.port(), { path: '/api/integrations' });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain(SECRET);
    const jira = (r.json() as { id: string; state: string; envVars: { name: string; set: boolean }[] }[]).find(
      (i) => i.id === 'jira',
    )!;
    expect(jira.state).toBe('configured'); // settings present but not checked: never "connected"
    expect(jira.envVars).toContainEqual({ name: 'JIRA_API_TOKEN', required: true, set: true });
  });

  it('POST check marks an integration connected only after a successful check, and audits it', async () => {
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/jira/check',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.status).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, integration: { state: 'connected' } });
    expect(calls).toContain('https://example.atlassian.net/rest/api/2/myself');
    expect(r.text).not.toContain(SECRET);
    const audit = ctx.db
      .prepare("SELECT action, subject, new_state FROM audit_event WHERE action = 'integration.check'")
      .all();
    expect(audit).toEqual([{ action: 'integration.check', subject: 'jira', new_state: 'ok' }]);
  });

  it('refuses writes that are not same-origin JSON', async () => {
    const notJson = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/jira/check',
      headers: { 'content-type': 'text/plain' },
      body: 'x',
    });
    expect(notJson.status).toBe(415);
    const crossSite = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/jira/check',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: '{}',
    });
    expect(crossSite.status).toBe(403);
  });

  it('returns 404 for an integration without a check (Teams would post a message)', async () => {
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/teams/check',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.status).toBe(404);
  });

  it('refuses a foreign Host header (DNS rebinding)', async () => {
    const r = await request(ctx.port(), { path: '/api/health', headers: { host: 'attacker.example' } });
    expect(r.status).toBe(403);
  });

  it('refuses to read .env through the file endpoint', async () => {
    expect((await request(ctx.port(), { path: '/api/repo/file?path=.env' })).status).toBe(403);
    expect(
      (await request(ctx.port(), { path: '/api/repo/file?path=tests/auth/sign-in.spec.ts' })).json(),
    ).toMatchObject({ content: '// SGN-01' });
  });

  it('answers unknown API routes with JSON 404', async () => {
    const r = await request(ctx.port(), { path: '/api/nothing' });
    expect(r.status).toBe(404);
    expect(r.json()).toEqual({ error: 'not found' });
  });

  it('reports git as unavailable outside a repository instead of failing', async () => {
    const r = await request(ctx.port(), { path: '/api/repo/commits' });
    expect(r.status).toBe(503);
    expect((await request(ctx.port(), { path: '/api/repo/activity' })).status).toBe(503);
  });

  it('validates the change impact source and commit before touching git', async () => {
    expect((await request(ctx.port(), { path: '/api/impact?source=everything' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/impact?source=commit' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/impact?source=commit&sha=HEAD' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/impact?source=commit&sha=--output%3Dx' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/repo/activity?limit=999' })).status).toBe(400);
  });

  it('traces requirement -> case -> test from the case files, with no run recorded', async () => {
    const r = await request(ctx.port(), { path: '/api/traceability' });
    expect(r.status).toBe(200);
    const t = r.json() as {
      rows: { caseId: string; tests: unknown[]; latest: unknown[] }[];
      requirements: { id: string; cases: number }[];
      gaps: { approvedWithoutTest: string[]; automatedNeverRun: string[] };
      defectsNote: string;
    };
    expect(t.rows).toHaveLength(6);
    expect(t.requirements.map((x) => [x.id, x.cases])).toEqual([
      ['(none)', 1],
      ['REQ-01', 3],
      ['REQ-02', 2],
    ]);
    expect(t.gaps.automatedNeverRun).toEqual(['SGN-01']); // has a test, no recorded result
    expect(t.rows.every((x) => x.latest.length === 0)).toBe(true);
    // An earlier test in this suite ran a successful Jira check, so Jira counts as connected here.
    expect(t.defectsNote).toMatch(/with their Jira status from the last Refresh/);
  });

  it('GitHub without a token: says so, fetches nothing, audits the refused refresh', async () => {
    const before = calls.length;
    const view = (await request(ctx.port(), { path: '/api/github' })).json() as { state: string; reason: string };
    expect(view).toMatchObject({ state: 'not-configured' });
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/github/sync',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.status).toBe(502);
    expect(r.json()).toMatchObject({ ok: false });
    expect(calls.length).toBe(before);
    const audit = ctx.db.prepare("SELECT new_state FROM audit_event WHERE action = 'github.sync'").all();
    expect(audit).toEqual([{ new_state: 'error' }]);
  });

  it('Jira without JIRA_PROJECT: lists no text keys and has nothing to read', async () => {
    const before = calls.length;
    const view = (await request(ctx.port(), { path: '/api/jira' })).json() as {
      references: unknown[];
      referenceNote: string;
      project: string | null;
    };
    expect(view.project).toBeNull();
    expect(view.references).toEqual([]);
    expect(view.referenceNote).toMatch(/JIRA_PROJECT is not set/);
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/jira/sync',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.json()).toMatchObject({ ok: false, message: expect.stringMatching(/Nothing to read/) as string });
    expect(calls.length).toBe(before);
    expect(r.text).not.toContain(SECRET);
  });
});

describe('API when integrations fail', () => {
  it('records a failed check without leaking the token', async () => {
    const ctx = start({
      fetchImpl: (async () => new Response('nope', { status: 401, statusText: 'Unauthorized' })) as typeof fetch,
    });
    await new Promise((r) => ctx.server.once('listening', r));
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/jira/check',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.json()).toMatchObject({
      ok: false,
      message: 'Jira answered HTTP 401 Unauthorized',
      integration: { state: 'error' },
    });
    expect(r.text).not.toContain(SECRET);
    ctx.server.close();
  });

  it('a network error is reported, not thrown', async () => {
    const ctx = start({
      fetchImpl: (async () => {
        throw new Error(`getaddrinfo ENOTFOUND with ${SECRET}`);
      }) as typeof fetch,
    });
    await new Promise((r) => ctx.server.once('listening', r));
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/jira/check',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.status).toBe(200);
    expect(r.json()).toMatchObject({ ok: false });
    expect(r.text).not.toContain(SECRET);
    ctx.server.close();
  });

  it('serves cases with unverified links when the test list fails, without leaking the error secret', async () => {
    const ctx = start({ listerFails: true });
    await new Promise((r) => ctx.server.once('listening', r));
    const r = await request(ctx.port(), { path: '/api/test-cases' });
    const inv = r.json() as { testsError: string; cases: { id: string; automationState: string }[] };
    expect(inv.testsError).toMatch(/boom \*\*\*/);
    expect(inv.cases.find((c) => c.id === 'SGN-01')?.automationState).toBe('automated-unverified');
    ctx.server.close();
  });

  it('GitHub check is refused without a token', async () => {
    const ctx = start({ env: {} });
    await new Promise((r) => ctx.server.once('listening', r));
    const r = await request(ctx.port(), {
      method: 'POST',
      path: '/api/integrations/github/check',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(r.json()).toMatchObject({ ok: false });
    ctx.server.close();
  });
});

describe('agent and workflow API', () => {
  let ctx: ReturnType<typeof start>;
  const spoolLine = (hook: string, extra: Record<string, unknown> = {}) =>
    `${JSON.stringify({ v: 1, id: crypto.randomUUID(), ts: new Date().toISOString(), hook, session: 's-api', agentId: null, agentType: null, ...extra })}\n`;
  const appendSpool = (...lines: string[]) => {
    const dir = `${ctx.root}/.dashboard/events`;
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(`${dir}/${new Date().toISOString().slice(0, 10)}.jsonl`, lines.join(''));
  };
  beforeAll(async () => {
    ctx = start();
    await new Promise((r) => ctx.server.once('listening', r));
  });
  afterAll(() => {
    ctx.server.closeAllConnections();
    ctx.server.close();
  });

  it('lists the four agents as not observed before any event, with the collector status', async () => {
    const r = await request(ctx.port(), { path: '/api/agents' });
    const body = r.json() as {
      cards: { name: string; status: string }[];
      collector: { hookInstalled: boolean; totalEvents: number };
    };
    expect(body.cards.map((c) => [c.name, c.status])).toEqual([
      ['test-case-writer', 'not_observed'],
      ['playwright-test-planner', 'not_observed'],
      ['playwright-test-generator', 'not_observed'],
      ['playwright-test-healer', 'not_observed'],
    ]);
    expect(body.collector).toMatchObject({ hookInstalled: false, totalEvents: 0 });
  });

  it('serves workflows, their detail and executions after ingest', async () => {
    appendSpool(
      spoolLine('UserPromptSubmit', { data: { command: '/agentic-test', target: 'login' } }),
      spoolLine('PreToolUse', {
        tool: 'Agent',
        toolUseId: 'x1',
        data: { subagentType: 'playwright-test-planner', description: 'Plan login' },
      }),
      spoolLine('SubagentStart', { agentId: 'p1', agentType: 'playwright-test-planner', data: {} }),
    );
    expect(ctx.collector.ingest()).toBe(3);
    const list = (await request(ctx.port(), { path: '/api/workflows?status=running' })).json() as {
      workflowId: string;
      command: string;
    }[];
    expect(list).toEqual([expect.objectContaining({ command: '/agentic-test' })]);
    const detail = (await request(ctx.port(), { path: `/api/workflows/${list[0].workflowId}` })).json() as {
      executions: { executionId: string; status: string }[];
    };
    expect(detail.executions).toEqual([expect.objectContaining({ status: 'running' })]);
    const ex = await request(ctx.port(), { path: `/api/agents/executions/${detail.executions[0].executionId}` });
    expect(ex.status).toBe(200);
    expect(
      (await request(ctx.port(), { path: '/api/agents/executions?agent=playwright-test-planner' })).json(),
    ).toHaveLength(1);
    expect((await request(ctx.port(), { path: '/api/workflows?agent=test-case-writer' })).json()).toHaveLength(0);
  });

  it('validates filters and IDs', async () => {
    expect((await request(ctx.port(), { path: '/api/workflows?status=done' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/agents/executions?from=yesterday' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/agents/executions?limit=0' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/workflows/bad%20id' })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/workflows/wf-unknown' })).status).toBe(404);
    expect((await request(ctx.port(), { path: '/api/agents/executions/ex-unknown' })).status).toBe(404);
  });

  it('streams a hello, then an update after each ingest, and catches up from Last-Event-ID', async () => {
    const events: { event: string; id: string; data: string }[] = [];
    const req = http.request({
      host: '127.0.0.1',
      port: ctx.port(),
      path: '/api/events/stream',
      headers: { host: `127.0.0.1:${ctx.port()}`, 'last-event-id': '1' },
    });
    const got = (n: number) =>
      new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`only ${events.length} events: ${JSON.stringify(events)}`)), 5000);
        const check = setInterval(() => {
          if (events.length >= n) {
            clearTimeout(t);
            clearInterval(check);
            resolve();
          }
        }, 20);
      });
    req.on('response', (res) => {
      let buf = '';
      res.on('data', (c: Buffer) => {
        buf += c.toString();
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const field = (k: string) => block.match(new RegExp(`^${k}: (.*)$`, 'm'))?.[1] ?? '';
          if (field('event')) events.push({ event: field('event'), id: field('id'), data: field('data') });
        }
      });
    });
    req.end();
    await got(2);
    expect(events[0]).toMatchObject({ event: 'hello', id: '3' });
    expect(events[1]).toMatchObject({ event: 'update', id: '3' }); // missed seq 2..3
    appendSpool(spoolLine('Stop', { data: {} }));
    ctx.collector.ingest();
    await got(3);
    expect(events[2]).toMatchObject({ event: 'update', id: '4' });
    expect(JSON.parse(events[2].data)).toMatchObject({ seq: 4, sessions: ['s-api'], eventTypes: ['turn_ended'] });
    req.destroy();
  });

  it('reports agent metrics on the overview', async () => {
    const o = (await request(ctx.port(), { path: '/api/overview' })).json() as {
      agents: { workflows: number; running: number };
      agentCollector: { totalEvents: number };
    };
    expect(o.agents).toMatchObject({ workflows: 1, running: 1 });
    expect(o.agentCollector.totalEvents).toBe(4);
  });
});

describe('run history API', () => {
  let ctx: ReturnType<typeof start>;
  beforeAll(async () => {
    ctx = start({ env: { DASHBOARD_RUNS: 'off' } });
    await new Promise((r) => ctx.server.once('listening', r));
    fs.mkdirSync(`${ctx.root}/allure-results`, { recursive: true });
    fs.writeFileSync(`${ctx.root}/allure-results/shot.png`, 'not really a png');
    fs.writeFileSync(`${ctx.root}/.env`, 'JIRA_API_TOKEN=x');
    fs.mkdirSync(`${ctx.root}/playwright-report`, { recursive: true });
    fs.writeFileSync(`${ctx.root}/playwright-report/index.html`, '<html><script>1</script></html>');
    fs.writeFileSync(
      `${ctx.root}/allure-results/u1-result.json`,
      JSON.stringify({
        uuid: 'u1',
        name: 'SGN-01 requester',
        historyId: 'h1',
        status: 'failed',
        statusDetails: { message: 'Error: boom' },
        attachments: [{ name: 'screenshot', source: 'shot.png', type: 'image/png' }],
        parameters: [{ name: 'Project', value: 'chromium' }],
        labels: [],
        start: 1_765_000_000_000,
        stop: 1_765_000_002_000,
        fullName: 'auth/sign-in.spec.ts â€º S â€º SGN-01 requester',
      }),
    );
    ctx.ingestor.ingest({ force: true });
  });
  afterAll(() => {
    ctx.server.closeAllConnections();
    ctx.server.close();
  });

  const runPath = async () => {
    const runs = (await request(ctx.port(), { path: '/api/test-runs' })).json() as { runId: string }[];
    return `/api/test-runs/${encodeURIComponent(runs[0].runId)}`;
  };

  it('lists the recorded run with its failed result and evidence', async () => {
    const p = await runPath();
    const detail = (await request(ctx.port(), { path: `${p}?status=failed` })).json() as {
      results: { resultId: number; caseId: string }[];
    };
    expect(detail.results).toEqual([expect.objectContaining({ caseId: 'SGN-01' })]);
    const r = (await request(ctx.port(), { path: `${p}/results/${detail.results[0].resultId}` })).json() as {
      artifacts: { url: string; available: boolean }[];
    };
    expect(r.artifacts[0].available).toBe(true);
    const img = await request(ctx.port(), { path: r.artifacts[0].url });
    expect(img.status).toBe(200);
    expect(img.text).toBe('not really a png');
    const history = (await request(ctx.port(), { path: '/api/test-cases/SGN-01/history' })).json() as unknown[];
    expect(history).toHaveLength(1);
  });

  it('serves artifacts only from the result folders, by type', async () => {
    const p = await runPath();
    const runId = decodeURIComponent(p.split('/').pop()!);
    const add = (location: string) =>
      Number(
        ctx.db
          .prepare(
            `INSERT INTO report_artifact (run_id, kind, location, available, checked_at) VALUES (?, 'other', ?, 1, 'x')`,
          )
          .run(runId, location).lastInsertRowid,
      );
    for (const loc of ['../.env', 'allure-results/../.env', '.env', 'allure-results/u1-result.json']) {
      const res = await request(ctx.port(), { path: `${p}/artifacts/${add(loc)}` });
      expect([403, 410]).toContain(res.status);
      expect(res.text).not.toContain('JIRA_API_TOKEN');
    }
    expect((await request(ctx.port(), { path: `${p}/artifacts/${add('allure-results/gone.png')}` })).status).toBe(410);
    expect((await request(ctx.port(), { path: `${p}/artifacts/abc` })).status).toBe(400);
    expect((await request(ctx.port(), { path: '/api/test-runs/nope' })).status).toBe(404);
  });

  it('sends generated HTML reports to the reports port', async () => {
    const res = await new Promise<http.IncomingMessage>((resolve) =>
      http.get(
        {
          host: '127.0.0.1',
          port: ctx.port(),
          path: '/reports/playwright/index.html',
          headers: { host: `127.0.0.1:${ctx.port()}` },
        },
        resolve,
      ),
    );
    res.resume();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('http://127.0.0.1:4999/reports/playwright/index.html');
    const reports = (await request(ctx.port(), { path: '/api/reports' })).json() as {
      kind: string;
      available: boolean;
    }[];
    expect(reports.find((r) => r.kind === 'playwright-html')?.available).toBe(true);
  });

  it('keeps the run control off when DASHBOARD_RUNS=off, and accepts only JSON', async () => {
    const s = (await request(ctx.port(), { path: '/api/runner' })).json() as { enabled: boolean; reason: string };
    expect(s).toMatchObject({ enabled: false });
    expect(s.reason).toMatch(/DASHBOARD_RUNS=off/);
    const body = JSON.stringify({
      project: 'chromium',
      caseIds: ['SGN-01'],
      allowDataChanges: false,
      confirm: true,
      confirmDataTests: [],
    });
    expect(
      (
        await request(ctx.port(), {
          method: 'POST',
          path: '/api/runner/start',
          body,
          headers: { 'content-type': 'text/plain' },
        })
      ).status,
    ).toBe(415);
    const res = await request(ctx.port(), {
      method: 'POST',
      path: '/api/runner/start',
      body,
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(403);
  });
  it('Phase 6: failures, agent analytics, audit events and approvals are read-only and validated', async () => {
    const p = ctx.port();
    const fi = (await request(p, { path: '/api/failures' })).json() as {
      rules: { category: string }[];
      groups: unknown[];
    };
    expect(fi.rules.map((r) => r.category)).toContain('product');
    expect((await request(p, { path: '/api/failures?category=product' })).status).toBe(200);
    expect((await request(p, { path: '/api/failures?category=bogus' })).status).toBe(400);
    expect((await request(p, { path: '/api/failures?runs=0' })).status).toBe(400);
    expect((await request(p, { path: '/api/analytics/agents' })).status).toBe(200);
    expect((await request(p, { path: '/api/analytics/agents?from=yesterday' })).status).toBe(400);
    const ev = (await request(p, { path: '/api/audit/events?limit=5' })).json() as { events: unknown[]; total: number };
    expect(ev.events.length).toBeLessThanOrEqual(5);
    expect((await request(p, { path: '/api/audit/events?action=a%20b' })).status).toBe(400);
    expect((await request(p, { path: "/api/audit/events?source=x'%3B" })).status).toBe(400);
    const a = (await request(p, { path: '/api/approvals' })).json() as {
      hookInstalled: boolean;
      cases: { caseId: string; approver: string | null; issues: string[] }[];
    };
    expect(a.hookInstalled).toBe(false);
    expect(a.cases.find((c) => c.caseId === 'SGN-01')).toMatchObject({ approver: 'alex', issues: [] });
    expect(a.cases.find((c) => c.caseId === 'SGN-02')?.issues[0]).toMatch(/records no approver/);
    expect(a.cases.find((c) => c.caseId === 'SGN-06')?.issues[0]).toMatch(/Status is Automated/);
    for (const path of ['/api/failures', '/api/approvals', '/api/audit/events'])
      expect([404, 405]).toContain(
        (await request(p, { method: 'POST', path, body: '{}', headers: { 'content-type': 'application/json' } }))
          .status,
      );
  });
  it('Phase 7: the CI import needs GitHub, validates its input and is never started by a GET', async () => {
    const p = ctx.port();
    const st = (await request(p, { path: '/api/ci/import' })).json() as { configured: boolean; pending: number };
    expect(st).toMatchObject({ configured: false, pending: 0 });
    const post = (body: string) =>
      request(p, { method: 'POST', path: '/api/ci/import', body, headers: { 'content-type': 'application/json' } });
    expect((await post('{"limit":0}')).status).toBe(400);
    expect((await post('{"limit":"5"}')).status).toBe(400);
    expect((await post('{}')).status).toBe(409); // no GITHUB_TOKEN in this test's environment
  });
});
