import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthState, RequirementDetail, RequirementSummary } from '../shared/types.ts';
import { EventCollector } from '../server/agents/collector.ts';
import { createApp } from '../server/app.ts';
import { createUser, hashPassword, SignIn, verifyPassword } from '../server/auth/users.ts';
import { openDb } from '../server/db/index.ts';
import { advanceStage, canMove } from '../server/lifecycle/stages.ts';
import { docsDir } from '../server/requirements/store.ts';
import { RunIngestor } from '../server/runs/ingest.ts';
import { tempRepo } from './helpers.ts';

// --- fixtures built here, so no binary files live in the repo ------------------------------------------------------
/** A one-page PDF whose page says `text` (Helvetica). Offsets in the xref table are computed. */
export function makePdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A minimal .docx (stored zip) with one paragraph per line. */
export function makeDocx(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const files: Record<string, string> = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines
      .map((l) => `<w:p><w:r><w:t>${esc(l)}</w:t></w:r></w:p>`)
      .join('')}</w:body></w:document>`,
  };
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, 'utf8');
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// --- harness ---------------------------------------------------------------------------------------------------------
interface Res {
  status: number;
  text: string;
  headers: http.IncomingHttpHeaders;
  json: <T = unknown>() => T;
}

function call(
  port: number,
  method: string,
  path: string,
  opts: { body?: unknown; cookie?: string } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          host: `127.0.0.1:${port}`,
          ...(payload ? { 'content-type': 'application/json' } : {}),
          ...(opts.cookie ? { cookie: opts.cookie } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, text, headers: res.headers, json: <T>() => JSON.parse(text) as T });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const PASSWORD = 'correct horse battery';
const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function start(opts: { fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv } = {}) {
  const root = tempRepo({ 'test-cases/README.md': '# cases' });
  const { db, migrations } = openDb(':memory:');
  const lead = createUser(db, { username: 'lead', displayName: 'Lead Person', role: 'test_lead', password: PASSWORD });
  createUser(db, { username: 'tester', displayName: 'Tester Person', role: 'tester', password: PASSWORD });
  createUser(db, { username: 'senior', displayName: 'Senior Person', role: 'senior_qa', password: PASSWORD });
  const app = createApp({
    config: { repoRoot: root, host: '127.0.0.1', port: 0, dbFile: ':memory:', token: null, reportsPort: 4999 },
    db,
    migration: migrations.current,
    lister: {
      lastError: null,
      get: () => Promise.resolve({ tests: [], projects: [], listedAt: '2026-12-18T00:00:00Z' }),
    },
    collector: new EventCollector(db, `${root}/.dashboard/events`),
    ingestor: new RunIngestor(db, root),
    env: opts.env ?? {},
    fetchImpl: opts.fetchImpl,
  });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = () => (server.address() as AddressInfo).port;
  const login = async (username: string) => {
    const r = await call(port(), 'POST', '/api/auth/login', { body: { username, password: PASSWORD } });
    expect(r.status).toBe(200);
    const set = r.headers['set-cookie']?.[0] ?? '';
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Strict/i);
    return set.split(';')[0];
  };
  return {
    root,
    db,
    lead,
    port,
    login,
    call: (m: string, p: string, o?: { body?: unknown; cookie?: string }) => call(port(), m, p, o),
  };
}

const txt = (s: string) => ({ kind: 'file', name: 'req.txt', contentBase64: Buffer.from(s).toString('base64') });

// --- tests -------------------------------------------------------------------------------------------------------------
describe('passwords and sessions', () => {
  it('hashes with scrypt and verifies only the right password', () => {
    const h = hashPassword(PASSWORD);
    expect(h).toMatch(/^scrypt\$/);
    expect(h).not.toContain(PASSWORD);
    expect(verifyPassword(PASSWORD, h)).toBe(true);
    expect(verifyPassword('wrong password!!', h)).toBe(false);
    expect(() => hashPassword('short')).toThrow(/10 characters/);
  });

  it('stores only a hash of the session cookie, and locks a username after 5 failures', () => {
    const { db } = openDb(':memory:');
    createUser(db, { username: 'lead', displayName: 'L', role: 'test_lead', password: PASSWORD });
    let now = Date.parse('2026-12-18T10:00:00Z');
    const s = new SignIn(db, () => now);
    const { token } = s.login('lead', PASSWORD);
    const stored = (db.prepare('SELECT session_hash FROM user_session').get() as { session_hash: string }).session_hash;
    expect(stored).not.toBe(token);
    expect(s.userFor(token)?.username).toBe('lead');
    for (let i = 0; i < 5; i++) expect(() => s.login('lead', 'wrong password!!')).toThrow(/Wrong username/);
    expect(() => s.login('lead', PASSWORD)).toThrow(/Too many/);
    now += 6 * 60_000;
    expect(s.login('lead', PASSWORD).user.username).toBe('lead');
    now += 13 * 3600_000;
    expect(s.userFor(token)).toBeNull(); // expired
  });

  it('refuses duplicate usernames and unknown roles', () => {
    const { db } = openDb(':memory:');
    createUser(db, { username: 'a.b', displayName: 'A', role: 'tester', password: PASSWORD });
    expect(() => createUser(db, { username: 'A.B', displayName: 'A', role: 'tester', password: PASSWORD })).toThrow(
      /taken/,
    );
    expect(() => createUser(db, { username: 'cc', displayName: 'C', role: 'admin', password: PASSWORD })).toThrow(
      /role/,
    );
  });
});

describe('sign-in API', () => {
  it('reports who is signed in and signs out', async () => {
    const t = await start();
    const anon = (await t.call('GET', '/api/auth/me')).json<AuthState>();
    expect(anon).toEqual({ accountsExist: true, user: null });
    const cookie = await t.login('lead');
    const me = (await t.call('GET', '/api/auth/me', { cookie })).json<AuthState>();
    expect(me.user).toMatchObject({ username: 'lead', role: 'test_lead', roleLabel: 'Test Lead' });
    expect(me.user?.permissions).toContain('requirement.create');
    expect(JSON.stringify(me)).not.toMatch(/scrypt|password/i);
    await t.call('POST', '/api/auth/logout', { body: {}, cookie });
    expect((await t.call('GET', '/api/auth/me', { cookie })).json<AuthState>().user).toBeNull();
  });

  it('does not say whether the username or the password was wrong', async () => {
    const t = await start();
    const a = await t.call('POST', '/api/auth/login', { body: { username: 'nobody', password: PASSWORD } });
    const b = await t.call('POST', '/api/auth/login', { body: { username: 'lead', password: 'wrong password!!' } });
    expect(a.status).toBe(401);
    expect(a.json()).toEqual(b.json());
  });
});

describe('Requirement Studio API', () => {
  it('creates REQ-<year>-001 from a text file, with 14 stages and an audit record', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const r = await t.call('POST', '/api/requirements', {
      cookie,
      body: {
        title: 'Raise a requisition',
        feature: 'requisitions',
        source: txt('The requester can raise a requisition.\r\n'),
      },
    });
    expect(r.status).toBe(201);
    const d = r.json<RequirementDetail>();
    expect(d.reqId).toBe(`REQ-${new Date().getUTCFullYear()}-001`);
    expect(d.project).toBe('ASL P2P');
    expect(d.testLead?.displayName).toBe('Lead Person'); // a Test Lead creating it is assigned by default
    expect(d.stages).toHaveLength(14);
    expect(d.stages[0]).toMatchObject({ key: 'upload', status: 'completed', owner: 'Lead Person' });
    expect(d.stages.slice(1).every((s) => s.status === 'pending')).toBe(true);
    expect(d.currentStage).toMatchObject({ key: 'analysis', status: 'pending' });
    expect(d.versions[0]).toMatchObject({ version: 1, docName: 'req.txt', sourceKind: 'file', hasOriginal: true });
    expect(d.activity[0]).toMatchObject({ action: 'requirement.create', actor: 'Lead Person', newState: 'v1' });

    const text = (await t.call('GET', `/api/requirements/${d.reqId}/versions/1`)).json<{ text: string }>();
    expect(text.text).toBe('The requester can raise a requisition.');
    const orig = await t.call('GET', `/api/requirements/${d.reqId}/versions/1/original`);
    expect(orig.status).toBe(200);
    expect(orig.headers['content-disposition']).toMatch(/attachment/);
    expect(orig.headers['content-security-policy']).toMatch(/sandbox/);

    const second = await t.call('POST', '/api/requirements', {
      cookie,
      body: { title: 'Two', source: { kind: 'text', text: 'Other text' } },
    });
    expect(second.json<RequirementDetail>().reqId).toBe(`REQ-${new Date().getUTCFullYear()}-002`);
    const list = (await t.call('GET', '/api/requirements?q=raise')).json<RequirementSummary[]>();
    expect(list.map((x) => x.reqId)).toEqual([d.reqId]);
  });

  it('keeps an Application URL per requirement: checked, editable with a reason, audited', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const create = (appUrl: unknown, text: string) =>
      t.call('POST', '/api/requirements', { cookie, body: { title: 'Build', appUrl, source: { kind: 'text', text } } });
    for (const [bad, msg] of [
      ['not a url', /full address/],
      ['ftp://build.example.com', /http:\/\/ or https:\/\//],
      ['javascript:alert(1)', /http:\/\/ or https:\/\//],
      ['https://user:secret@build.example.com', /user name or password/],
      [`https://${'a'.repeat(300)}.example.com`, /at most 300/],
    ] as const) {
      const r = await create(bad, `rejected ${bad}`);
      expect(r.status, bad).toBe(400);
      expect(r.text).toMatch(msg);
    }
    const r = await create('https://build-42.example.com/', 'Approver sees the request');
    expect(r.status, r.text).toBe(201);
    const d = r.json<RequirementDetail>();
    expect(d.appUrl).toBe('https://build-42.example.com'); // trailing slash dropped
    expect(d.activity[0].detail).toContain('Application URL https://build-42.example.com');
    expect((await t.call('GET', '/api/requirements')).json<RequirementSummary[]>()[0].appUrl).toBe(
      'https://build-42.example.com',
    );
    // Without one it stays empty (runs use .env's BASE_URL).
    expect((await create(undefined, 'Another requirement')).json<RequirementDetail>().appUrl).toBeNull();

    const edit = (body: Record<string, unknown>) =>
      t.call('POST', `/api/requirements/${d.reqId}/details`, { cookie, body });
    expect((await edit({ appUrl: 'https://build-43.example.com' })).status).toBe(400); // a reason is required
    const e = await edit({ appUrl: 'https://build-43.example.com', reason: 'build 43 deployed' });
    expect(e.status, e.text).toBe(200);
    const after = e.json<RequirementDetail>();
    expect(after.appUrl).toBe('https://build-43.example.com');
    expect(after.activity[0]).toMatchObject({ action: 'requirement.edit', reason: 'build 43 deployed' });
    expect(after.activity[0].prevState).toContain('build-42');
    expect(after.activity[0].newState).toContain('build-43');
    // Clearing it goes back to .env.
    expect((await edit({ appUrl: null, reason: 'back to the default' })).json<RequirementDetail>().appUrl).toBeNull();
  });

  it('reads PDF and Word documents', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const pdf = await t.call('POST', '/api/requirements', {
      cookie,
      body: {
        title: 'PDF',
        source: {
          kind: 'file',
          name: 'spec.pdf',
          contentBase64: makePdf('Approver sees the request').toString('base64'),
        },
      },
    });
    expect(pdf.status, pdf.text).toBe(201);
    const p = pdf.json<RequirementDetail>();
    expect((await t.call('GET', `/api/requirements/${p.reqId}/versions/1`)).json<{ text: string }>().text).toContain(
      'Approver sees the request',
    );
    const docx = await t.call('POST', '/api/requirements', {
      cookie,
      body: {
        title: 'Word',
        source: {
          kind: 'file',
          name: 'spec.docx',
          contentBase64: makeDocx(['First rule', 'Second rule']).toString('base64'),
        },
      },
    });
    expect(docx.status, docx.text).toBe(201);
    const w = docx.json<RequirementDetail>();
    expect(w.versions[0].mediaType).toMatch(/wordprocessingml/);
    expect((await t.call('GET', `/api/requirements/${w.reqId}/versions/1`)).json<{ text: string }>().text).toBe(
      'First rule\n\nSecond rule',
    );
  });

  it('refuses files whose contents do not match the extension, other types, empty text and duplicates', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const post = (source: unknown) => t.call('POST', '/api/requirements', { cookie, body: { title: 'X', source } });
    expect(
      (await post({ kind: 'file', name: 'evil.pdf', contentBase64: Buffer.from('MZ not a pdf').toString('base64') }))
        .status,
    ).toBe(415);
    expect(
      (await post({ kind: 'file', name: 'evil.docx', contentBase64: Buffer.from('%PDF-1.4').toString('base64') }))
        .status,
    ).toBe(415);
    expect((await post({ kind: 'file', name: 'run.exe', contentBase64: 'AAAA' })).status).toBe(415);
    expect(
      (await post({ kind: 'file', name: 'bin.txt', contentBase64: Buffer.from([0xff, 0xfe, 0x00]).toString('base64') }))
        .status,
    ).toBe(415);
    expect((await post({ kind: 'file', name: 'a.txt', contentBase64: 'not base64!' })).status).toBe(400);
    expect((await post({ kind: 'text', text: '   \n ' })).status).toBe(422);
    expect((await post(txt('Same document'))).status).toBe(201);
    const dup = await post(txt('Same document'));
    expect(dup.status).toBe(409);
    expect(dup.json<{ error: string }>().error).toMatch(/already REQ-\d{4}-001 version 1/);
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM requirement').get() as { n: number }).n).toBe(1);
  });

  it('accepts a 10 MB upload body on this route only', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const big = await t.call('POST', '/api/requirements', {
      cookie,
      body: { title: 'Big', source: txt('x'.repeat(200_000)) },
    });
    expect(big.status).toBe(201);
    const other = await t.call('POST', '/api/runner/plan', { cookie, body: { pad: 'x'.repeat(200_000) } });
    expect(other.status).toBe(413);
  });

  it('enforces roles on the server: anonymous 401, Tester and Senior QA 403', async () => {
    const t = await start();
    const body = { title: 'X', source: txt('Some requirement') };
    expect((await t.call('POST', '/api/requirements', { body })).status).toBe(401);
    for (const who of ['tester', 'senior']) {
      const cookie = await t.login(who);
      const r = await t.call('POST', '/api/requirements', { cookie, body });
      expect(r.status).toBe(403);
      expect(r.json<{ error: string }>().error).toMatch(/needs Test Lead/);
    }
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM requirement').get() as { n: number }).n).toBe(0);
    const lead = await t.login('lead');
    const id = (await t.call('POST', '/api/requirements', { cookie: lead, body })).json<RequirementDetail>().reqId;
    const tester = await t.login('tester');
    for (const [path, b] of [
      [`/api/requirements/${id}/versions`, { changeNote: 'n', source: txt('v2') }],
      [`/api/requirements/${id}/details`, { title: 'Y', reason: 'r' }],
      [`/api/requirements/${id}/state`, { action: 'cancel', reason: 'r' }],
    ] as const)
      expect((await t.call('POST', path, { cookie: tester, body: b })).status).toBe(403);
  });

  it('only a Test Lead account can be assigned as Test Lead', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const testerId = (
      t.db.prepare("SELECT user_id FROM app_user WHERE username = 'tester'").get() as { user_id: number }
    ).user_id;
    const r = await t.call('POST', '/api/requirements', {
      cookie,
      body: { title: 'X', testLeadUserId: testerId, source: txt('a') },
    });
    expect(r.status).toBe(400);
  });

  it('keeps every version; a new version needs a change note and sends the requirement back to analysis', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const id = (
      await t.call('POST', '/api/requirements', { cookie, body: { title: 'X', source: txt('Version one') } })
    ).json<RequirementDetail>().reqId;
    expect(
      (await t.call('POST', `/api/requirements/${id}/versions`, { cookie, body: { source: txt('Version two') } }))
        .status,
    ).toBe(400);
    const v2 = await t.call('POST', `/api/requirements/${id}/versions`, {
      cookie,
      body: { changeNote: 'Added the approval limit', source: txt('Version two') },
    });
    expect(v2.status).toBe(201);
    const d = v2.json<RequirementDetail>();
    expect(d.currentVersion).toBe(2);
    expect(d.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(d.activity[0]).toMatchObject({
      action: 'requirement.version',
      prevState: 'v1',
      newState: 'v2',
      reason: 'Added the approval limit',
    });
    expect((await t.call('GET', `/api/requirements/${id}/versions/1`)).json<{ text: string }>().text).toBe(
      'Version one',
    );
    expect(fs.readdirSync(`${docsDir(t.root)}/${id}`)).toHaveLength(2);

    // once planning has started, a plain new upload is refused
    advanceStage(t.db, id, 'analysis', 'completed');
    advanceStage(t.db, id, 'planning', 'running');
    const v3 = await t.call('POST', `/api/requirements/${id}/versions`, {
      cookie,
      body: { changeNote: 'n', source: txt('Version three') },
    });
    expect(v3.status).toBe(409);
    expect(v3.json<{ error: string }>().error).toMatch(/change request/);
  });

  it('edits details with a reason and records before and after', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const id = (
      await t.call('POST', '/api/requirements', { cookie, body: { title: 'Old', source: txt('a') } })
    ).json<RequirementDetail>().reqId;
    expect((await t.call('POST', `/api/requirements/${id}/details`, { cookie, body: { title: 'New' } })).status).toBe(
      400,
    );
    const r = await t.call('POST', `/api/requirements/${id}/details`, {
      cookie,
      body: { title: 'New', jiraKey: 'p2p-12', reason: 'Typo' },
    });
    expect(r.status).toBe(200);
    const d = r.json<RequirementDetail>();
    expect(d).toMatchObject({ title: 'New', jiraKey: 'P2P-12' });
    expect(JSON.parse(d.activity[0].prevState!)).toEqual({ title: 'Old', jira_key: null });
    expect(JSON.parse(d.activity[0].newState!)).toEqual({ title: 'New', jira_key: 'P2P-12' });
  });

  it('pauses, resumes and cancels with a reason; cancelled is final and keeps its records', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const id = (
      await t.call('POST', '/api/requirements', { cookie, body: { title: 'X', source: txt('a') } })
    ).json<RequirementDetail>().reqId;
    const state = (action: string, reason?: string) =>
      t.call('POST', `/api/requirements/${id}/state`, { cookie, body: { action, reason } });
    expect((await state('pause')).status).toBe(400);
    expect((await state('pause', 'Waiting for the business')).json<RequirementDetail>().state).toBe('paused');
    expect(() => advanceStage(t.db, id, 'analysis', 'running')).toThrow(/paused/);
    expect((await state('resume', 'Answer received')).json<RequirementDetail>().state).toBe('active');
    expect((await state('cancel', 'Out of scope')).json<RequirementDetail>().state).toBe('cancelled');
    expect((await state('resume', 'again')).status).toBe(409);
    const d = (await t.call('GET', `/api/requirements/${id}`)).json<RequirementDetail>();
    expect(d.versions).toHaveLength(1);
    expect(d.activity.map((a) => a.action)).toEqual([
      'requirement.cancel',
      'requirement.resume',
      'requirement.pause',
      'requirement.create',
    ]);
  });

  it('imports a Jira issue as the requirement text (GET only, no credentials in the answer)', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchImpl = ((url: string, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET' });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            key: 'P2P-7',
            fields: { summary: 'Approve over limit', description: 'Needs a second approver.' },
          }),
          {
            status: 200,
          },
        ),
      );
    }) as typeof fetch;
    const t = await start({
      fetchImpl,
      env: {
        JIRA_BASE_URL: 'https://example.atlassian.net',
        JIRA_EMAIL: 'qa@example.com',
        JIRA_API_TOKEN: 'secret-token-123',
      },
    });
    const cookie = await t.login('lead');
    const r = await t.call('POST', '/api/requirements', {
      cookie,
      body: { title: 'From Jira', source: { kind: 'jira', key: 'P2P-7' } },
    });
    expect(r.status, r.text).toBe(201);
    expect(r.text).not.toContain('secret-token-123');
    const d = r.json<RequirementDetail>();
    expect(d.jiraKey).toBe('P2P-7');
    expect(d.versions[0]).toMatchObject({ sourceKind: 'jira', docName: 'P2P-7.txt' });
    expect(calls).toEqual([
      { url: 'https://example.atlassian.net/rest/api/2/issue/P2P-7?fields=summary,description', method: 'GET' },
    ]);

    const none = await start({ env: {} });
    const c2 = await none.login('lead');
    const refused = await none.call('POST', '/api/requirements', {
      cookie: c2,
      body: { title: 'J', source: { kind: 'jira', key: 'P2P-7' } },
    });
    expect(refused.status).toBe(502);
    expect(refused.json<{ error: string }>().error).toMatch(/Jira is not set up/);
  });

  it('rejects malformed IDs and unknown requirements', async () => {
    const t = await start();
    expect((await t.call('GET', '/api/requirements/..%2F..%2Fetc')).status).toBe(400);
    expect((await t.call('GET', '/api/requirements/REQ-2026-999')).status).toBe(404);
    expect((await t.call('GET', '/api/requirements/REQ-2026-999/versions/1/original')).status).toBe(404);
  });
});

describe('lifecycle and audit rules', () => {
  it('allows only forward moves between stage statuses', () => {
    expect(canMove('pending', 'running')).toBe(true);
    expect(canMove('running', 'waiting_approval')).toBe(true);
    expect(canMove('completed', 'running')).toBe(false);
    expect(canMove('skipped', 'pending')).toBe(false);
  });

  it('refuses to skip ahead and to reopen a finished stage', async () => {
    const t = await start();
    const cookie = await t.login('lead');
    const id = (
      await t.call('POST', '/api/requirements', { cookie, body: { title: 'X', source: txt('a') } })
    ).json<RequirementDetail>().reqId;
    expect(() => advanceStage(t.db, id, 'planning', 'running')).toThrow(/Requirement analysis" must be finished first/);
    advanceStage(t.db, id, 'analysis', 'completed');
    expect(() => advanceStage(t.db, id, 'analysis', 'running')).toThrow(/cannot go from completed/);
    expect(advanceStage(t.db, id, 'planning', 'running').from).toBe('pending');
  });

  it('audit records cannot be changed or deleted', () => {
    const { db } = openDb(':memory:');
    db.exec(
      "INSERT INTO audit_event (ts, action, actor, actor_kind, source) VALUES ('t', 'a', 'x', 'human', 'dashboard')",
    );
    expect(() => db.exec("UPDATE audit_event SET actor = 'someone else'")).toThrow(/cannot be changed/);
    expect(() => db.exec('DELETE FROM audit_event')).toThrow(/cannot be deleted/);
  });
});
