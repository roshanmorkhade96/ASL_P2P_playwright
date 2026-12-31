// Shared setup for the Requirement Studio tests: a throwaway repository, an app with three signed-up people
// (Test Lead, Senior QA, Tester), sign-in, and the sample plan and cases.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';
import type { LinkedTest, RequirementDetail } from '../shared/types.ts';
import { EventCollector } from '../server/agents/collector.ts';
import { createApp, type AppDeps } from '../server/app.ts';
import { createUser } from '../server/auth/users.ts';
import { openDb } from '../server/db/index.ts';
import { RunIngestor } from '../server/runs/ingest.ts';
import { tempRepo } from './helpers.ts';

export const PASSWORD = 'correct horse battery';
export const servers: http.Server[] = [];
export const dirs: string[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

export function call(port: number, method: string, p: string, opts: { body?: unknown; cookie?: string } = {}) {
  return new Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: p,
        headers: {
          host: `127.0.0.1:${port}`,
          ...(payload ? { 'content-type': 'application/json' } : {}),
          ...(opts.cookie ? { cookie: opts.cookie } : {}),
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text, headers: res.headers }));
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export const PLAN = (version = 'first') => `# Test plan — REQ-2026-001 — Raise a requisition

- **Requirement:** REQ-2026-001 version 1 (from requirements/REQ-2026-001.md)
- **Status:** Draft
- **Approved:** —

## Analysis
### Functional requirements
- A requester raises a requisition (${version}).
### Non-functional requirements
None stated.
### Business rules
- Total is quantity x unit price.
### Acceptance criteria
- The total is shown.
### User roles
- Requester
### Dependencies
None stated.
### Missing information
- Maximum quantity is not stated.
### Ambiguities
None stated.
### Critical business flows
- Raise and submit.

## Features and components
- Requisitions → line items

## Scenarios
| ID | Scenario | Type | Requirement ref | Critical | Test data |
| --- | --- | --- | --- | --- | --- |
| S-01 | Raise with one line | positive | rule 1 | Yes | 2 x €10 |
| S-02 | Quantity zero | boundary | rule 1 | No | 0 |

## Test data
- Requester role.

## Test strategy
- Automate S-01 and S-02.
`;

export const CASES = `# Raise (requirement REQ-2026-001)

## Cases

### RSE-01 — Raise with one line
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Steps:**
1. Raise a requisition.

**Expected:**
- The total is €20.00.

### RSE-02 — Quantity zero
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Steps:**
1. Enter quantity 0.

**Expected:**
- An error is shown.

### OTH-01 — Another requirement's case
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-01
`;

export async function start(
  opts: {
    qualityExec?: AppDeps['qualityExec'];
    files?: Record<string, string>;
    tests?: LinkedTest[];
    projects?: string[];
    notificationSenders?: AppDeps['notificationSenders'];
    agentCommand?: AppDeps['agentCommand'];
    gh?: AppDeps['gh'];
    env?: NodeJS.ProcessEnv;
  } = {},
) {
  const root = tempRepo({ 'test-cases/README.md': '# cases\n', ...opts.files });
  dirs.push(root);
  const spool = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-spool-'));
  dirs.push(spool);
  const { db, migrations } = openDb(':memory:');
  createUser(db, { username: 'lead', displayName: 'Lead Person', role: 'test_lead', password: PASSWORD });
  createUser(db, { username: 'senior', displayName: 'Senior Person', role: 'senior_qa', password: PASSWORD });
  createUser(db, { username: 'tester', displayName: 'Tester Person', role: 'tester', password: PASSWORD });
  const collector = new EventCollector(db, spool);
  const app = createApp({
    config: { repoRoot: root, host: '127.0.0.1', port: 0, dbFile: ':memory:', token: null, reportsPort: 4999 },
    db,
    migration: migrations.current,
    lister: {
      lastError: null,
      get: () =>
        Promise.resolve({ tests: opts.tests ?? [], projects: opts.projects ?? [], listedAt: '2026-12-18T00:00:00Z' }),
    },
    collector,
    ingestor: new RunIngestor(db, root),
    env: opts.env ?? {},
    qualityExec: opts.qualityExec,
    agentCommand: opts.agentCommand,
    gh: opts.gh,
    notificationSenders: opts.notificationSenders ?? {},
  });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = (server.address() as AddressInfo).port;
  const c = (m: string, p: string, o?: { body?: unknown; cookie?: string }) => call(port, m, p, o);
  const json = async <T>(m: string, p: string, o?: { body?: unknown; cookie?: string }) => {
    const r = await c(m, p, o);
    if (r.status >= 300) throw new Error(`${m} ${p} → ${r.status} ${r.text}`);
    return JSON.parse(r.text) as T;
  };
  const login = async (username: string) => {
    const r = await c('POST', '/api/auth/login', { body: { username, password: PASSWORD } });
    return (r.headers['set-cookie']?.[0] ?? '').split(';')[0];
  };
  /** Hook records for one /<command> REQ-ID session, as the real hook writes them. */
  let n = 0;
  const agentRun = (command: string, reqId: string, finished: boolean) => {
    const session = `s-${++n}`;
    const t = (s: number) => new Date(Date.UTC(2026, 11, 18, 10, n, s)).toISOString();
    const recs = [
      {
        v: 1,
        id: `${session}-1`,
        ts: t(0),
        hook: 'UserPromptSubmit',
        session,
        agentId: null,
        agentType: null,
        data: { command, jiraKey: null, target: null, reqId, via: 'prompt', branch: 'main' },
      },
      {
        v: 1,
        id: `${session}-2`,
        ts: t(1),
        hook: 'SubagentStart',
        session,
        agentId: `${session}-a1`,
        agentType: 'playwright-test-planner',
        data: {},
      },
      {
        v: 1,
        id: `${session}-3`,
        ts: t(2),
        hook: 'PostToolUse',
        session,
        agentId: null,
        agentType: null,
        tool: 'Write',
        toolUseId: 'w1',
        data: { path: `test-plans/${reqId}.md`, durationMs: 3 },
      },
      ...(finished
        ? [
            {
              v: 1,
              id: `${session}-4`,
              ts: t(3),
              hook: 'SubagentStop',
              session,
              agentId: `${session}-a1`,
              agentType: 'playwright-test-planner',
              data: {},
            },
            { v: 1, id: `${session}-5`, ts: t(4), hook: 'Stop', session, agentId: null, agentType: null, data: {} },
          ]
        : []),
    ];
    fs.appendFileSync(path.join(spool, '2026-12-18.jsonl'), recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
    collector.ingest();
  };
  return { root, db, c, json, login, agentRun };
}

export async function created(t: Awaited<ReturnType<typeof start>>, lead: string) {
  return t.json<RequirementDetail>('POST', '/api/requirements', {
    cookie: lead,
    body: {
      title: 'Raise a requisition',
      feature: 'requisitions',
      source: { kind: 'text', text: 'Requester raises a requisition; total = qty x price.' },
    },
  });
}

export const stage = (d: RequirementDetail, key: string) => d.stages.find((s) => s.key === key)!;
export const write = (root: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
export const read = (root: string, rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
