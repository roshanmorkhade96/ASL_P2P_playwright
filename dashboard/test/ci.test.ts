// Phase 7: CI result import from GitHub Actions artifacts (fake GitHub; the zip reader on real ZIP bytes).
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ciImportStatus, importCiRuns, pendingCiRuns } from '../server/ci/import.ts';
import { readZip } from '../server/ci/zip.ts';
import { openDb, type Db } from '../server/db/index.ts';
import { failureIntelligence } from '../server/failures/queries.ts';
import { listRuns } from '../server/runs/queries.ts';

const TOKEN = 'ghp_secret_token_value_never_shown';
const REPO = 'acme/qa';

/** A ZIP archive as GitHub Actions writes it (deflated entries; `stored` for the ones named). */
function zip(files: Record<string, string>, stored: string[] = []): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const method = stored.includes(name) ? 0 : 8;
    const data = method ? zlib.deflateRawSync(raw) : raw;
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(n.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(cen, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const T0 = Date.parse('2026-12-16T08:42:00.000Z');
const result = (uuid: string, name: string, project: string, status: string, at: number, message?: string) =>
  JSON.stringify({
    uuid,
    name,
    historyId: `${name}:hid`,
    status,
    statusDetails: message ? { message, trace: message } : {},
    stage: 'finished',
    steps: [],
    attachments: [{ name: 'screenshot', source: `${uuid}-a.png`, type: 'image/png' }],
    parameters: [{ name: 'Project', value: project }],
    labels: [],
    links: [],
    start: T0 + at * 1000,
    stop: T0 + at * 1000 + 3000,
    fullName: `auth/sign-in.spec.ts › Sign-in › ${name}`,
  });

describe('readZip', () => {
  it('reads only the selected entries, deflated or stored, with forward slashes', () => {
    const buf = zip(
      { 'allure-results/a-result.json': '{"x":1}', 'allure-results/b.png': 'png', 'reports\\c.txt': 'c' },
      ['reports\\c.txt'],
    );
    const out = readZip(buf, (n) => n.endsWith('-result.json') || n === 'reports/c.txt');
    expect([...out.keys()]).toEqual(['allure-results/a-result.json', 'reports/c.txt']);
    expect(out.get('allure-results/a-result.json')!.toString()).toBe('{"x":1}');
  });

  it('refuses non-ZIP data and entries over the limits', () => {
    expect(() => readZip(Buffer.from('not a zip at all, definitely not'), () => true)).toThrow(/not a ZIP/);
    const big = zip({ 'x.json': 'y'.repeat(5000) });
    expect(() => readZip(big, () => true, { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 10_000 })).toThrow(
      /limit 1000/,
    );
    expect(() => readZip(big, () => true, { maxEntries: 0, maxEntryBytes: 1e6, maxTotalBytes: 1e6 })).toThrow(
      /entries/,
    );
  });
});

interface FakeRun {
  id: number;
  name?: string;
  conclusion?: string;
  artifacts: { id: number; name: string; expired?: boolean; zip?: Buffer; status?: number }[];
}

function setup(runs: FakeRun[]) {
  const { db } = openDb(':memory:');
  const ins = db.prepare(
    `INSERT INTO ci_run (ci_run_id, name, event, status, conclusion, head_branch, head_sha, run_attempt, actor, url, created_at, synced_at)
     VALUES (?, ?, 'schedule', 'completed', ?, 'main', 'abc1234def', 1, 'octo', ?, ?, '2026-12-16T10:00:00Z')`,
  );
  runs.forEach((r, i) =>
    ins.run(
      r.id,
      r.name ?? 'Daily regression',
      r.conclusion ?? 'success',
      `https://github.com/${REPO}/actions/runs/${r.id}`,
      `2026-12-1${6 - i}T08:42:00Z`,
    ),
  );
  const calls: { url: string; auth: string | null }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get('authorization') });
    if ((init?.method ?? 'GET') !== 'GET') return new Response('no', { status: 405 });
    const list = /\/actions\/runs\/(\d+)\/artifacts/.exec(url);
    if (list) {
      const run = runs.find((r) => r.id === Number(list[1]))!;
      return Response.json({
        artifacts: run.artifacts.map((a) => ({ id: a.id, name: a.name, size_in_bytes: 1000, expired: !!a.expired })),
      });
    }
    const dl = /\/actions\/artifacts\/(\d+)\/zip$/.exec(url);
    if (dl) {
      expect(init?.redirect).toBe('manual');
      return new Response(null, {
        status: 302,
        headers: { location: `https://storage.example.net/blob/${dl[1]}?sig=x` },
      });
    }
    const blob = /storage\.example\.net\/blob\/(\d+)/.exec(url);
    if (blob) {
      const a = runs.flatMap((r) => r.artifacts).find((x) => x.id === Number(blob[1]))!;
      if (a.status) return new Response(`denied ${TOKEN}`, { status: a.status });
      return new Response(new Uint8Array(a.zip!), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  const deps = {
    db,
    env: { GITHUB_TOKEN: TOKEN },
    fetch: fetchImpl,
    repo: REPO,
    now: () => new Date('2026-12-16T12:00:00Z'),
  };
  return { db, calls, deps };
}

const chromium = zip({
  'allure-results/u1-result.json': result('u1', 'SGN-01 requester', 'chromium', 'passed', 0),
  'allure-results/u2-result.json': result(
    'u2',
    'SGN-02 budget',
    'chromium',
    'failed',
    5,
    'Error: page.goto: net::ERR_CONNECTION_RESET at https://app.example.test/login',
  ),
  'allure-results/environment.properties': 'Environment=qa\nBase URL=https://app.example.test\n',
  'allure-results/qa-runtime.chromium.0.json': JSON.stringify({
    kind: 'qa-runtime',
    project: 'chromium',
    browserName: 'chromium',
    browserVersion: '131.0.6778.33',
    playwrightVersion: '1.57.0',
    capturedAt: '2026-12-16T08:41:30.000Z',
  }),
  'allure-results/u1-a.png': 'png',
  'playwright-report/index.html': '<html>',
});
const firefox = zip({
  'allure-results/f1-result.json': result('f1', 'SGN-01 requester', 'firefox', 'passed', 1),
});
const merged = zip({
  'allure-results/u1-result.json': result('u1', 'SGN-01 requester', 'chromium', 'passed', 0),
});

const rows = (db: Db) => db.prepare('SELECT ci_run_id, outcome, results FROM ci_import ORDER BY ci_run_id').all();

describe('importCiRuns', () => {
  it('records one run per workflow run, with GitHub context, from the per-browser artifacts', async () => {
    const { db, calls, deps } = setup([
      {
        id: 101,
        artifacts: [
          { id: 1, name: 'daily-chromium', zip: chromium },
          { id: 2, name: 'daily-firefox', zip: firefox },
          { id: 3, name: 'allure-report', zip: merged },
          { id: 4, name: 'github-pages', zip: merged },
        ],
      },
    ]);
    const out = await importCiRuns(deps, 5);
    expect(out).toMatchObject([{ runId: 'gha:101:1', outcome: 'imported', results: 3 }]);
    expect(out[0].message).toMatch(/daily-chromium, daily-firefox/);
    // The merged report and the Pages bundle are not downloaded when per-browser artifacts exist.
    expect(calls.filter((c) => c.url.includes('/zip')).map((c) => c.url.split('/').at(-2))).toEqual(['1', '2']);

    const [run] = listRuns(db);
    expect(run).toMatchObject({
      runId: 'gha:101:1',
      source: 'github-actions',
      trigger: 'ci',
      branch: 'main',
      commitSha: 'abc1234def',
      environment: 'qa',
      baseUrl: 'https://app.example.test',
      ciRunUrl: `https://github.com/${REPO}/actions/runs/101`,
      total: 3,
      passed: 2,
      failed: 1,
      projects: ['chromium', 'firefox'],
    });
    expect(run.contextNote).toMatch(/Daily regression.*schedule.*by octo/);
    // Evidence is not copied: no artifact references to files the dashboard does not have.
    expect(db.prepare('SELECT COUNT(*) AS n FROM report_artifact').get()).toEqual({ n: 0 });
    // The browser runtime the framework recorded on the runner comes with the results.
    expect(db.prepare('SELECT project, browser_version, playwright_version FROM run_runtime').all()).toEqual([
      { project: 'chromium', browser_version: '131.0.6778.33', playwright_version: '1.57.0' },
    ]);
    // Failures from CI are classified like local ones.
    expect(failureIntelligence(db).groups.map((g) => g.category)).toEqual(['network']);
  });

  it('sends the token to api.github.com only, never to the artifact storage host', async () => {
    const { calls, deps } = setup([{ id: 101, artifacts: [{ id: 1, name: 'daily-chromium', zip: chromium }] }]);
    await importCiRuns(deps, 5);
    for (const c of calls) {
      if (c.url.startsWith('https://api.github.com/')) expect(c.auth).toBe(`Bearer ${TOKEN}`);
      else expect(c.auth).toBeNull();
    }
    expect(calls.some((c) => c.url.startsWith('https://storage.example.net/'))).toBe(true);
  });

  it('remembers runs without results, retries only failed imports, and never leaks the token', async () => {
    const { db, deps } = setup([
      { id: 101, artifacts: [{ id: 1, name: 'daily-chromium', zip: chromium }] },
      { id: 102, name: 'Quality gates', artifacts: [] },
      { id: 103, artifacts: [{ id: 5, name: 'daily-webkit', expired: true }] },
      { id: 104, artifacts: [{ id: 6, name: 'reports-chromium', zip: zip({ 'reports/junit.xml': '<x/>' }) }] },
      { id: 105, artifacts: [{ id: 7, name: 'daily-chromium', status: 403 }] },
      { id: 106, conclusion: 'cancelled', artifacts: [] },
    ]);
    expect(pendingCiRuns(db, 100).map((r) => r.ci_run_id)).toEqual([101, 102, 103, 104, 105]);
    const out = await importCiRuns(deps, 10);
    expect(out.map((r) => [r.ciRunId, r.outcome])).toEqual([
      [101, 'imported'],
      [102, 'no-artifacts'],
      [103, 'expired'],
      [104, 'no-results'],
      [105, 'error'],
    ]);
    expect(out[4].message).toMatch(/HTTP 403/);
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(rows(db)).toHaveLength(5);
    // Only the failed one is tried again.
    expect(pendingCiRuns(db, 100).map((r) => r.ci_run_id)).toEqual([105]);
    const status = ciImportStatus(db, { ok: true, reason: null });
    expect(status).toMatchObject({ pending: 1, imported: 1, listedAt: '2026-12-16T10:00:00Z' });
    expect(status.recent).toHaveLength(5);
  });

  it('honours the limit, newest first', async () => {
    const { deps } = setup([
      { id: 201, artifacts: [] },
      { id: 202, artifacts: [] },
      { id: 203, artifacts: [] },
    ]);
    expect((await importCiRuns(deps, 2)).map((r) => r.ciRunId)).toEqual([201, 202]);
    expect((await importCiRuns(deps, 2)).map((r) => r.ciRunId)).toEqual([203]);
  });
});
