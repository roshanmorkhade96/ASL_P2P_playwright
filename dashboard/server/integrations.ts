// Integration status. A state of "connected" is only ever set by a real check that succeeded; the presence of a
// setting alone gives "configured". Secret values never leave this module: the API reports variable names and a
// set / not-set flag, and every error message is passed through redact() before it is stored or returned.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { CollectorStatus, IntegrationInfo, IntegrationState } from '../shared/types.ts';
import type { Db } from './db/index.ts';
import type { RepoState } from './repo/git.ts';

/** Variables whose values must never appear in output. Anything named like a secret is added at runtime. */
const SECRET_NAMES = [
  'JIRA_API_TOKEN',
  'SMTP_PASS',
  'GITHUB_TOKEN',
  'TEAMS_WEBHOOK_URL',
  'GOOGLE_SERVICE_ACCOUNT_JSON',
  'DASHBOARD_TOKEN',
];

export function redact(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  const names = new Set([...SECRET_NAMES, ...Object.keys(env).filter((k) => /TOKEN|SECRET|PASS|KEY|WEBHOOK/i.test(k))]);
  for (const name of names) {
    const value = env[name]?.trim();
    if (value && value.length >= 4) out = out.split(value).join('***');
  }
  return out
    .replace(/(authorization:\s*)(basic|bearer|token)\s+\S+/gi, '$1$2 ***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '***');
}

interface Ctx {
  root: string;
  db: Db;
  env: NodeJS.ProcessEnv;
  repo: RepoState;
  playwright: { version: string | null; projects: string[] | null; error: string | null };
  migration: string | null;
  fetch: typeof fetch;
  collector: CollectorStatus;
}

interface Definition {
  id: string;
  name: string;
  vars: { name: string; required: boolean }[];
  setup: string[];
  /** Status without contacting anything outside this machine. */
  local(ctx: Ctx, set: (n: string) => boolean): { state: IntegrationState; summary: string };
  /** A safe, read-only connection test, or a reason why none is offered. */
  check?: (ctx: Ctx) => Promise<string>;
  checkNote: string | null;
}

const isSet = (env: NodeJS.ProcessEnv) => (name: string) => !!env[name]?.trim();

export function githubRepo(remoteUrl: string | null): string | null {
  const m = remoteUrl?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/);
  return m ? m[1] : null;
}

export const jiraBase = (env: NodeJS.ProcessEnv) =>
  (env.JIRA_BASE_URL ?? '')
    .trim()
    .replace(/\/(jira|browse)\b.*$/, '')
    .replace(/\/$/, '');

async function expectOk(res: Response, what: string): Promise<void> {
  if (!res.ok) throw new Error(`${what} answered HTTP ${res.status} ${res.statusText}`.trim());
}

export const DEFINITIONS: Definition[] = [
  {
    id: 'database',
    name: 'SQLite database',
    vars: [{ name: 'DASHBOARD_DB', required: false }],
    setup: ['Created automatically at .dashboard/qa.db (git-ignored). DASHBOARD_DB moves it.'],
    local: (ctx) => {
      const v = ctx.db.prepare('SELECT sqlite_version() AS v').get() as { v: string };
      return { state: 'available', summary: `SQLite ${v.v}, schema ${ctx.migration ?? 'none'}` };
    },
    checkNote: null,
  },
  {
    id: 'git',
    name: 'Local git history',
    vars: [],
    setup: ['Needs git on PATH. Read-only commands only (log, status, rev-parse, remote).'],
    local: (ctx) =>
      ctx.repo.available
        ? {
            state: 'available',
            summary: `Branch ${ctx.repo.branch ?? '?'}, ${ctx.repo.dirty.length} uncommitted file(s)`,
          }
        : { state: 'error', summary: ctx.repo.error ?? 'git is not available' },
    checkNote: null,
  },
  {
    id: 'playwright',
    name: 'Playwright framework',
    vars: [
      { name: 'BASE_URL', required: false },
      { name: 'TEST_ENV', required: false },
    ],
    setup: [
      'npm install at the repository root.',
      'Projects come from playwright.config.ts (read with `playwright test --list`).',
    ],
    local: (ctx) => {
      if (!ctx.playwright.version) return { state: 'error', summary: 'Playwright is not installed at the root' };
      if (ctx.playwright.error)
        return { state: 'error', summary: `Playwright ${ctx.playwright.version}: ${ctx.playwright.error}` };
      const projects = ctx.playwright.projects ? ctx.playwright.projects.join(', ') : 'listing…';
      return { state: 'available', summary: `Playwright ${ctx.playwright.version}; projects: ${projects}` };
    },
    checkNote: null,
  },
  {
    id: 'playwright-mcp',
    name: 'Playwright MCP (agents)',
    vars: [],
    setup: [
      'Declared in .mcp.json as "playwright-test"; Claude Code starts it inside an agent session.',
      'Its tool calls will be recorded by the agent event hook (Phase 3).',
    ],
    local: (ctx) => {
      const file = path.join(ctx.root, '.mcp.json');
      let declared: string[] = [];
      try {
        const cfg = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcpServers?: Record<string, unknown> };
        declared = Object.keys(cfg.mcpServers ?? {});
      } catch {
        return { state: 'not-configured', summary: '.mcp.json not found or not valid JSON' };
      }
      if (!declared.length) return { state: 'not-configured', summary: '.mcp.json declares no servers' };
      // Proof of life: count MCP tool calls the event hook has recorded. If any exist, the MCP IS working —
      // it runs inside the agent process, not as a daemon, so the dashboard can never ping it directly, but
      // the event history is evidence.
      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n, MAX(ts) AS last FROM agent_event WHERE tool_name LIKE 'mcp__playwright-test%'")
        .get() as { n: number; last: string | null };
      if (row.n > 0)
        return {
          state: 'available',
          summary:
            `Declared: ${declared.join(', ')}. ${row.n} tool call(s) recorded by the event hook` +
            (row.last ? ` (last ${row.last}).` : '.'),
        };
      return {
        state: 'unverifiable',
        summary:
          `Declared: ${declared.join(', ')}. Runs only inside Claude Code sessions — ` +
          'no MCP tool calls recorded yet, so proof of life will appear after the first agent run.',
      };
    },
    checkNote:
      'The server lives inside Claude Code sessions; the dashboard cannot connect to it. Status is inferred from the event hook: once the agents call its tools, this card reports "available" with the recorded count.',
  },
  {
    id: 'agent-events',
    name: 'Agent event collector',
    vars: [],
    setup: [
      '.claude/hooks/agent-events.mjs, wired in .claude/settings.json with "async": true: records agent, MCP tool, file, gate-question and git/PR/test-run events into .dashboard/events/ without blocking the session.',
      'It keeps names, paths, durations, statuses and gate questions/answers; never prompt text, file contents or command lines.',
      'Turn it off with QA_DASHBOARD_EVENTS=off. Events wait in the spool while the dashboard is not running.',
    ],
    local: (ctx) => {
      const c = ctx.collector;
      if (!c.hookInstalled) return { state: 'not-configured', summary: 'Hook not wired in .claude/settings.json' };
      if (c.lastIngestError)
        return { state: 'error', summary: `${c.totalEvents} events; last ingest problem: ${c.lastIngestError}` };
      return c.totalEvents
        ? { state: 'available', summary: `${c.totalEvents} events recorded; latest ${c.lastEventAt ?? '?'}` }
        : { state: 'configured', summary: 'Hook installed; no event recorded yet' };
    },
    checkNote: 'Status comes from the recorded events; there is nothing to connect to.',
  },
  {
    id: 'github',
    name: 'GitHub API',
    vars: [{ name: 'GITHUB_TOKEN', required: true }],
    setup: [
      'Create a fine-grained token with read access to this repository (Contents, Pull requests, Actions: read).',
      'Put it in .env as GITHUB_TOKEN. It is used by the dashboard server only and never sent to the browser.',
      'Without it, the dashboard shows local git history only. With it, pull requests, reviews and Actions runs are read when you click Refresh on GitHub Activity.',
    ],
    local: (ctx, set) => {
      if (!githubRepo(ctx.repo.remoteUrl))
        return { state: 'not-configured', summary: 'origin is not a github.com repository' };
      return set('GITHUB_TOKEN')
        ? { state: 'configured', summary: `Token set for ${githubRepo(ctx.repo.remoteUrl)}; not checked yet` }
        : { state: 'not-configured', summary: 'No GITHUB_TOKEN: showing local git history only' };
    },
    check: async (ctx) => {
      const repo = githubRepo(ctx.repo.remoteUrl);
      if (!repo) throw new Error('origin is not a github.com repository');
      if (!ctx.env.GITHUB_TOKEN?.trim()) throw new Error('GITHUB_TOKEN is not set');
      const res = await ctx.fetch(`https://api.github.com/repos/${repo}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${ctx.env.GITHUB_TOKEN.trim()}`,
          'User-Agent': 'qa-command-center',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(10_000),
      });
      await expectOk(res, 'GitHub');
      return `Read access to ${repo} confirmed`;
    },
    checkNote: 'Reads the repository record (GET /repos/{owner}/{repo}). Changes nothing.',
  },
  {
    id: 'jira',
    name: 'Jira',
    vars: [
      { name: 'JIRA_BASE_URL', required: true },
      { name: 'JIRA_EMAIL', required: true },
      { name: 'JIRA_API_TOKEN', required: true },
      { name: 'JIRA_PROJECT', required: false },
    ],
    setup: [
      'The same settings the jira:* scripts use (see .env.example).',
      'Create an API token at id.atlassian.com → Security → API tokens.',
      'JIRA_PROJECT (the board key) lets the dashboard find Jira keys in case requirements, branches, commits and pull requests; issues are read when you click Refresh on Traceability & Jira.',
    ],
    local: (ctx, set) => {
      const missing = ['JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN'].filter((n) => !set(n));
      return missing.length
        ? { state: 'not-configured', summary: `Missing ${missing.join(', ')}` }
        : { state: 'configured', summary: `${jiraBase(ctx.env)}; not checked yet` };
    },
    check: async (ctx) => {
      const base = jiraBase(ctx.env);
      if (!base || !ctx.env.JIRA_EMAIL?.trim() || !ctx.env.JIRA_API_TOKEN?.trim())
        throw new Error('JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN must all be set');
      const auth = Buffer.from(`${ctx.env.JIRA_EMAIL.trim()}:${ctx.env.JIRA_API_TOKEN.trim()}`).toString('base64');
      const res = await ctx.fetch(`${base}/rest/api/2/myself`, {
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      await expectOk(res, 'Jira');
      return `Signed in to ${base}`;
    },
    checkNote: 'Reads the signed-in Jira user (GET /rest/api/2/myself). Changes nothing.',
  },
  {
    id: 'allure',
    name: 'Allure',
    vars: [],
    setup: [
      'Every run writes allure-results/ (cleared at the start of the next run); npm run allure:report builds it.',
    ],
    local: (ctx) => {
      const cli = fs.existsSync(path.join(ctx.root, 'node_modules', 'allure-commandline'));
      const dir = path.join(ctx.root, 'allure-results');
      const results = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('-result.json')).length : 0;
      if (!cli) return { state: 'not-configured', summary: 'allure-commandline is not installed at the root' };
      return { state: 'available', summary: `${results} result file(s) from the latest local run` };
    },
    checkNote: null,
  },
  {
    id: 'teams',
    name: 'Teams notifications',
    vars: [{ name: 'TEAMS_WEBHOOK_URL', required: true }],
    setup: ['Used by npm run report:teams. Set TEAMS_WEBHOOK_URL in .env (or as a CI secret).'],
    local: (_ctx, set) =>
      set('TEAMS_WEBHOOK_URL')
        ? { state: 'configured', summary: 'Webhook set; not tested' }
        : { state: 'not-configured', summary: 'TEAMS_WEBHOOK_URL is not set locally' },
    checkNote: 'Not offered: the only way to test a webhook is to post a message to the channel.',
  },
  {
    id: 'email',
    name: 'Email report',
    vars: [
      { name: 'SMTP_USER', required: true },
      { name: 'SMTP_PASS', required: true },
      { name: 'REPORT_EMAIL_TO', required: true },
      { name: 'SMTP_HOST', required: false },
      { name: 'SMTP_PORT', required: false },
    ],
    setup: ['Used by npm run report:email (see .env.example). The daily CI run uses repository secrets instead.'],
    local: (_ctx, set) => {
      const missing = ['SMTP_USER', 'SMTP_PASS', 'REPORT_EMAIL_TO'].filter((n) => !set(n));
      return missing.length
        ? { state: 'not-configured', summary: `Missing ${missing.join(', ')} locally` }
        : { state: 'configured', summary: 'SMTP settings present; not checked yet' };
    },
    check: async (ctx) => {
      const require = createRequire(path.join(ctx.root, 'package.json'));
      const nodemailer = require('nodemailer') as {
        createTransport: (o: object) => { verify: () => Promise<true>; close: () => void };
      };
      const port = Number(ctx.env.SMTP_PORT || 587);
      const t = nodemailer.createTransport({
        host: ctx.env.SMTP_HOST || 'smtp.office365.com',
        port,
        secure: port === 465,
        auth: { user: ctx.env.SMTP_USER, pass: ctx.env.SMTP_PASS },
        connectionTimeout: 10_000,
      });
      try {
        await t.verify();
      } finally {
        t.close();
      }
      return 'SMTP sign-in accepted';
    },
    checkNote: 'Connects and signs in to the SMTP server (no mail is sent).',
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets tracker',
    vars: [
      { name: 'GOOGLE_SHEET_ID', required: true },
      { name: 'GOOGLE_SERVICE_ACCOUNT_JSON', required: true },
    ],
    setup: ['Used by npm run report:sheets (see .env.example).'],
    local: (_ctx, set) =>
      set('GOOGLE_SHEET_ID') && set('GOOGLE_SERVICE_ACCOUNT_JSON')
        ? { state: 'configured', summary: 'Sheet and service account set; not checked' }
        : { state: 'not-configured', summary: 'Not set locally' },
    checkNote: 'No connection test in the dashboard yet.',
  },
];

interface StatusRow {
  integration_id: string;
  last_checked_at: string | null;
  last_success_at: string | null;
  last_result: string | null;
  last_error: string | null;
}

export function listIntegrations(ctx: Ctx): IntegrationInfo[] {
  const set = isSet(ctx.env);
  const rows = new Map(
    (ctx.db.prepare('SELECT * FROM integration_status').all() as unknown as StatusRow[]).map((r) => [
      r.integration_id,
      r,
    ]),
  );
  return DEFINITIONS.map((d) => {
    const row = rows.get(d.id);
    let { state, summary } = d.local(ctx, set);
    // A check result only upgrades a "configured" integration; it never hides a local problem.
    if (state === 'configured' && row?.last_result === 'ok') {
      state = 'connected';
      summary = `Last check succeeded`;
    } else if (state === 'configured' && row?.last_result === 'error') {
      state = 'error';
      summary = `Last check failed`;
    }
    return {
      id: d.id,
      name: d.name,
      state,
      summary,
      envVars: d.vars.map((v) => ({ ...v, set: set(v.name) })),
      setup: d.setup,
      checkable: !!d.check,
      checkNote: d.checkNote,
      lastCheckedAt: row?.last_checked_at ?? null,
      lastSuccessAt: row?.last_success_at ?? null,
      lastError: row?.last_error ?? null,
    };
  });
}

/** Run one integration's read-only check and record the outcome. Never throws for a failed check. */
export async function checkIntegration(ctx: Ctx, id: string): Promise<{ ok: boolean; message: string } | null> {
  const def = DEFINITIONS.find((d) => d.id === id);
  if (!def?.check) return null;
  const now = new Date().toISOString();
  let ok = false;
  let message: string;
  try {
    message = redact(await def.check(ctx), ctx.env);
    ok = true;
  } catch (err) {
    message = redact((err as Error).message.split('\n')[0].slice(0, 300), ctx.env);
  }
  recordIntegrationResult(ctx.db, id, ok, message, now);
  return { ok, message };
}

/** Store the outcome of a real connection (a check or a sync). Only this ever makes an integration "connected". */
export function recordIntegrationResult(
  db: Db,
  id: string,
  ok: boolean,
  message: string,
  now = new Date().toISOString(),
) {
  db.prepare(
    `INSERT INTO integration_status (integration_id, last_checked_at, last_success_at, last_result, last_error)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (integration_id) DO UPDATE SET
       last_checked_at = excluded.last_checked_at,
       last_success_at = COALESCE(excluded.last_success_at, integration_status.last_success_at),
       last_result = excluded.last_result,
       last_error = excluded.last_error`,
  ).run(id, now, ok ? now : null, ok ? 'ok' : 'error', ok ? null : message);
}

export function integrationRow(
  db: Db,
  id: string,
): { lastCheckedAt: string | null; lastSuccessAt: string | null; lastResult: string | null; lastError: string | null } {
  const r = db.prepare('SELECT * FROM integration_status WHERE integration_id = ?').get(id) as unknown as
    StatusRow | undefined;
  return {
    lastCheckedAt: r?.last_checked_at ?? null,
    lastSuccessAt: r?.last_success_at ?? null,
    lastResult: r?.last_result ?? null,
    lastError: r?.last_error ?? null,
  };
}

export type IntegrationContext = Ctx;
