// Agent Execution Manager: fixed commands only, lifecycle and permission checks before a run, refusals recorded as
// "needs a person" (never answered), Stop, one run at a time, and an accurate record of every run.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  AgentProposalInfo,
  AgentProposalsView,
  AgentRunInfo,
  CodeChangesView,
  PlanView,
  RequirementAgentCommands,
  RequirementDetail,
} from '../shared/types.ts';
import {
  AgentRunManager,
  allowedTools,
  applyStreamLine,
  changedBetween,
  claudeArgs,
  denialsOf,
  newStreamState,
} from '../server/agent-runs/manager.ts';
import { openDb } from '../server/db/index.ts';
import { createUser } from '../server/auth/users.ts';
import { created, PLAN, read, stage, start } from './lifecycle-helpers.ts';
import { approvedRequirement, git, gitInit, PAGE, SPEC } from './code-helpers.ts';

const SEED = "import { test } from '@fixtures';\n";

const FAKE = { executable: process.execPath, prefixArgs: [path.join(import.meta.dirname, 'fake-claude.mjs')] };
const REQ = 'REQ-2026-001';

describe('agent run commands (unit)', () => {
  it('builds a fixed argument list: dontAsk, only the Playwright MCP server, a per-command allow-list', () => {
    const args = claudeArgs({
      command: '/plan-requirement',
      reqId: REQ,
      sessionId: '3784c208-f314-4fe8-96da-a7f1b5ca9f54',
      root: '/repo',
      maxBudgetUsd: null,
    });
    expect(args.slice(0, 2)).toEqual(['-p', `/plan-requirement ${REQ}`]);
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args).toContain('--strict-mcp-config');
    expect(args).not.toContain('--max-budget-usd');
    const tools = args.slice(args.indexOf('--allowedTools') + 1);
    expect(tools).toEqual(allowedTools('/plan-requirement', REQ));
    // The planner may write its own plan file and nothing else; no free shell, no code execution in the browser.
    expect(tools.filter((t) => t.startsWith('Edit('))).toEqual([`Edit(test-plans/${REQ}.md)`]);
    expect(tools.some((t) => t === 'Bash' || t === 'PowerShell' || t.includes('run_code_unsafe'))).toBe(false);
    expect(tools.some((t) => t.includes('generator_write_test'))).toBe(false);
    expect(allowedTools('/write-cases', REQ).filter((t) => t.startsWith('Edit('))).toEqual(['Edit(test-cases/**)']);
  });

  it('gives the generator and healer only what each step needs, and their proposals file', () => {
    const id = `ar-${crypto.randomUUID()}`;
    const file = `Edit(.dashboard/agent-runs/${id}/proposals.json)`;
    const edits = (t: string[]) => t.filter((x) => x.startsWith('Edit('));
    // Step 1 (the Gate 2 plan): no code, no tests, no shell beyond read-only git.
    const plan = allowedTools('/automate-requirement', REQ, { phase: 'plan', agentRunId: id });
    expect(edits(plan)).toEqual([file]);
    expect(plan.some((t) => t.includes('playwright test') || t.includes('test_run'))).toBe(false);
    // Step 2: code under tests/ and src/ (the hooks still check it), never the case files; specs through Write/Edit.
    const build = allowedTools('/automate-requirement', REQ, { phase: 'build', agentRunId: id });
    expect(edits(build)).toEqual(['Edit(tests/**)', 'Edit(src/**)', file]);
    expect(build.some((t) => t.includes('generator_write_test') || t.includes('run_code_unsafe'))).toBe(false);
    // The healer writes nothing but its proposals.
    const heal = allowedTools('/heal-tests', REQ, { phase: 'heal', agentRunId: id });
    expect(edits(heal)).toEqual([file]);
    expect(heal).toContain('Bash(npx playwright test:*)');
    expect(() => allowedTools('/heal-tests', REQ)).toThrow(/agent run ID/);
    const args = claudeArgs({
      command: '/automate-requirement',
      reqId: REQ,
      sessionId: crypto.randomUUID(),
      root: '/r',
      maxBudgetUsd: null,
      ctx: {
        phase: 'build',
        agentRunId: id,
        approvedPlan: { file: 'x/approved-plan.md', by: 'Lead', at: '2026-12-24' },
      },
    });
    const note = args[args.indexOf('--append-system-prompt') + 1];
    expect(note).toContain(`.dashboard/agent-runs/${id}/proposals.json`);
    expect(note).toMatch(/Lead approved the automation plan/);
    expect(note).toMatch(/do not ask/);
    expect(() =>
      claudeArgs({
        command: '/heal-tests',
        reqId: REQ,
        sessionId: crypto.randomUUID(),
        root: '/r',
        maxBudgetUsd: null,
        ctx: { phase: 'heal', agentRunId: '../../etc' },
      }),
    ).toThrow();
  });

  it('refuses anything but a REQ-ID and a session UUID', () => {
    const base = { command: '/plan-requirement' as const, root: '/r', maxBudgetUsd: null };
    expect(() => claudeArgs({ ...base, reqId: 'REQ-2026-001; rm -rf /', sessionId: crypto.randomUUID() })).toThrow();
    expect(() => claudeArgs({ ...base, reqId: REQ, sessionId: '--dangerously-skip-permissions' })).toThrow();
    expect(claudeArgs({ ...base, reqId: REQ, sessionId: crypto.randomUUID(), maxBudgetUsd: 5 })).toContain(
      '--max-budget-usd',
    );
  });

  it('turns the stream into a redacted log and tells refusals that need a person from the others', () => {
    const st = newStreamState();
    const env = { GITHUB_TOKEN: 'ghp_supersecretvalue123' };
    const lines = [
      { type: 'system', subtype: 'init', model: 'm1', session_id: 's', mcp_servers: [] },
      {
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'planner' } }] },
      },
      {
        type: 'assistant',
        parent_tool_use_id: 'a1',
        message: {
          content: [
            { type: 'text', text: 'Token is ghp_supersecretvalue123' },
            {
              type: 'tool_use',
              id: 'w1',
              name: 'Write',
              input: { file_path: '/repo/test-plans/x.md', content: 'BODY' },
            },
            { type: 'tool_use', id: 'm1', name: 'mcp__playwright-test__browser_evaluate', input: {} },
            { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'ls test-plans' } },
            { type: 'tool_use', id: 'b2', name: 'Bash', input: { command: 'echo x > tests/a.spec.ts' } },
          ],
        },
      },
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'w1',
              is_error: true,
              content: 'Approval gate: confirm only if approved',
            },
            {
              type: 'tool_result',
              tool_use_id: 'm1',
              is_error: true,
              content: "denied because Claude Code is running in don't ask mode",
            },
            {
              type: 'tool_result',
              tool_use_id: 'b1',
              is_error: true,
              content: "Permission to use Bash has been denied because Claude Code is running in don't ask mode.",
            },
            {
              type: 'tool_result',
              tool_use_id: 'b2',
              is_error: true,
              content: 'Approval gate: this shell command may change guarded files under "tests"',
            },
          ],
        },
      },
      {
        type: 'result',
        subtype: 'success',
        permission_denials: [
          { tool_name: 'Write', tool_use_id: 'w1', tool_input: { file_path: '/repo/test-plans/x.md' } },
          { tool_name: 'mcp__playwright-test__browser_evaluate', tool_use_id: 'm1', tool_input: {} },
          { tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'ls test-plans' } },
          { tool_name: 'Bash', tool_use_id: 'b2', tool_input: { command: 'echo x > tests/a.spec.ts' } },
        ],
      },
    ];
    for (const l of lines) applyStreamLine(st, JSON.stringify(l), '/repo', env);
    const log = st.log.join('\n');
    expect(log).toContain('[planner] Write test-plans/x.md');
    expect(log).not.toContain('ghp_supersecretvalue123');
    expect(log).not.toContain('BODY'); // file contents are never logged
    expect(st.model).toBe('m1');
    const d = denialsOf(st, '/repo', env);
    expect(d.map((x) => [x.tool, x.needsPerson])).toEqual([
      ['Write', true],
      ['browser_evaluate', false],
      ['Bash', false], // outside the allow-list: listed, the agent carries on
      ['Bash', true], // a gate hook asked: a person decides
    ]);
    expect(d[0].reason).toContain('Approval gate');
  });

  it('does not hold a run for a refused write the agent fixed and wrote again', () => {
    const st = newStreamState();
    const use = (id: string, file: string) => ({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: file, content: 'x' } }] },
    });
    const refused = (id: string) => ({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: id, is_error: true, content: 'only Approved cases may be automated' },
        ],
      },
    });
    for (const l of [
      use('w1', '/repo/tests/a.spec.ts'),
      refused('w1'),
      use('w2', '/repo/tests/b.spec.ts'),
      refused('w2'),
      use('w3', '/repo/tests/a.spec.ts'), // the fixed file, accepted
      {
        type: 'result',
        subtype: 'success',
        permission_denials: [
          { tool_name: 'Write', tool_use_id: 'w1', tool_input: { file_path: '/repo/tests/a.spec.ts' } },
          { tool_name: 'Write', tool_use_id: 'w2', tool_input: { file_path: '/repo/tests/b.spec.ts' } },
        ],
      },
    ])
      applyStreamLine(st, JSON.stringify(l), '/repo', {});
    expect(denialsOf(st, '/repo', {}).map((d) => [d.target, d.needsPerson, d.resolved])).toEqual([
      ['tests/a.spec.ts', false, true],
      ['tests/b.spec.ts', true, false], // never written: a person is needed
    ]);
  });

  it('compares the working tree before and after a run', () => {
    const before = new Map([
      ['a.md', 'h1'],
      ['b.md', 'h2'],
    ]);
    const after = new Map([
      ['a.md', 'h1'],
      ['b.md', 'h3'],
      ['c.md', 'h4'],
      ['d.md', 'deleted'],
    ]);
    expect(changedBetween(before, after, (p) => p === 'd.md').map((f) => [f.path, f.change])).toEqual([
      ['b.md', 'modified'],
      ['c.md', 'added'],
      ['d.md', 'deleted'],
    ]);
  });

  it('marks a run that was active when the dashboard stopped as interrupted, and keeps every run', () => {
    const { db } = openDb(':memory:');
    const u = createUser(db, {
      username: 'lead',
      displayName: 'Lead',
      role: 'test_lead',
      password: 'correct horse battery',
    });
    db.prepare(
      `INSERT INTO requirement (req_id, title, project, state, current_version, created_by, created_at, updated_at)
       VALUES (?, 't', 'p', 'active', 1, ?, ?, ?)`,
    ).run(REQ, u.userId, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z');
    db.prepare(
      `INSERT INTO agent_run (agent_run_id, session_id, req_id, command, status, requested_by, requested_at, started_at, stage_key)
       VALUES ('ar-1', 's-1', ?, '/plan-requirement', 'running', ?, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z', 'planning')`,
    ).run(REQ, u.userId);
    new AgentRunManager({ db, root: '/r', env: {}, enabled: true, disabledReason: null, audit: () => undefined });
    const row = db.prepare("SELECT status, error FROM agent_run WHERE agent_run_id = 'ar-1'").get() as {
      status: string;
      error: string;
    };
    expect(row.status).toBe('interrupted');
    expect(row.error).toMatch(/outcome was not observed/);
    expect(() => db.prepare("DELETE FROM agent_run WHERE agent_run_id = 'ar-1'").run()).toThrow(/cannot be deleted/);
  });
});

// --- through the API, with a fake Claude Code CLI -----------------------------------------------------------------------
async function setup(env: NodeJS.ProcessEnv = {}) {
  const t = await start({ agentCommand: FAKE, env, files: { '.gitignore': '.fake-claude*.json\n' } });
  gitInit(t.root);
  const lead = await t.login('lead');
  const req = await created(t, lead);
  const control = (o: Record<string, unknown>) =>
    fs.writeFileSync(path.join(t.root, '.fake-claude.json'), JSON.stringify(o));
  const commands = () =>
    t.json<RequirementAgentCommands>('GET', `/api/requirements/${req.reqId}/agent-commands`, { cookie: lead });
  const startRun = (command: string, cookie = lead, extra: Record<string, unknown> = {}) =>
    t.c('POST', '/api/agent-runs', { cookie, body: { reqId: req.reqId, command, confirm: true, ...extra } });
  const waitDone = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const r = await t.json<AgentRunInfo>('GET', `/api/agent-runs/${id}`);
      if (r.status !== 'running') return r;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error('agent run did not finish');
  };
  const detail = () => t.json<RequirementDetail>('GET', `/api/requirements/${req.reqId}`);
  return { t, lead, reqId: req.reqId, control, commands, startRun, waitDone, detail };
}

describe('Agent Execution Manager (API)', () => {
  it('needs a signed-in person with agents.start, and the previous approval', async () => {
    const s = await setup();
    s.control({ mode: 'plan', text: PLAN() });
    expect(
      (
        await s.t.c('POST', '/api/agent-runs', {
          body: { reqId: s.reqId, command: '/plan-requirement', confirm: true },
        })
      ).status,
    ).toBe(401);
    const tester = await s.t.login('tester');
    const r = await s.startRun('/plan-requirement', tester);
    expect(r.status).toBe(403);
    expect(r.text).toContain('agents.start');
    // The analysis is not approved yet: the planner may not start.
    const before = await s.commands();
    const plan = before.commands.find((c) => c.command === '/plan-requirement')!;
    expect(plan.allowed).toBe(false);
    expect(plan.reasons.join(' ')).toMatch(/analysis is not approved/);
    expect((await s.startRun('/plan-requirement')).status).toBe(409);
    // Free text and unknown commands are refused.
    expect((await s.startRun('/plan-requirement --dangerously-skip-permissions')).status).toBe(400);
    expect(
      (
        await s.t.c('POST', '/api/agent-runs', {
          cookie: s.lead,
          body: { reqId: 'REQ-1; x', command: '/plan-requirement', confirm: true },
        })
      ).status,
    ).toBe(400);
    expect((await s.startRun('/plan-requirement', s.lead, { confirm: false })).status).toBe(400);
    // The generator waits for the cases; the healer for automated tests.
    const auto = before.commands.find((c) => c.command === '/automate-requirement')!;
    expect(auto).toMatchObject({ enabled: true, allowed: false, phase: 'plan' });
    expect(before.commands.find((c) => c.command === '/heal-tests')!.reasons.join(' ')).toMatch(/no automated tests/);
  });

  it("starts the agent with the requirement's Application URL as BASE_URL, over the dashboard's own", async () => {
    const s = await setup({ BASE_URL: 'https://from-dotenv.example' });
    s.control({ mode: 'plan', text: PLAN() });
    await s.t.json('POST', `/api/requirements/${s.reqId}/details`, {
      cookie: s.lead,
      body: { appUrl: 'https://build-42.example.com/', reason: 'new build' },
    });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    // The requirement file the agents read names the build.
    expect(read(s.t.root, `requirements/${s.reqId}.md`)).toContain(
      '- **Application URL:** https://build-42.example.com',
    );
    const r = await s.startRun('/plan-requirement');
    expect(r.status, r.text).toBe(202);
    const done = await s.waitDone((JSON.parse(r.text) as AgentRunInfo).agentRunId);
    expect(done.status).toBe('completed');
    expect(JSON.parse(read(s.t.root, '.fake-claude-env.json'))).toEqual({ BASE_URL: 'https://build-42.example.com' });
    expect(done.log.join('\n')).toContain('against https://build-42.example.com');
  });

  it('keeps the dashboard BASE_URL for a requirement without an Application URL', async () => {
    const s = await setup({ BASE_URL: 'https://from-dotenv.example' });
    s.control({ mode: 'plan', text: PLAN() });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    expect(read(s.t.root, `requirements/${s.reqId}.md`)).toContain('- **Application URL:** — (BASE_URL from .env)');
    const r = await s.startRun('/plan-requirement');
    await s.waitDone((JSON.parse(r.text) as AgentRunInfo).agentRunId);
    expect(JSON.parse(read(s.t.root, '.fake-claude-env.json'))).toEqual({ BASE_URL: 'https://from-dotenv.example' });
  });

  it('runs the planner end to end: fixed command, plan written, stage moved, files tracked, history kept', async () => {
    const s = await setup();
    s.control({ mode: 'plan', text: PLAN() });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    const el = (await s.commands()).commands.find((c) => c.command === '/plan-requirement')!;
    expect(el.allowed).toBe(true);
    const r = await s.startRun('/plan-requirement');
    expect(r.status, r.text).toBe(202);
    const started = JSON.parse(r.text) as AgentRunInfo;
    expect(started.status).toBe('running');
    const done = await s.waitDone(started.agentRunId);
    expect(done.status).toBe('completed');
    expect(done.requestedBy).toBe('Lead Person');
    expect(done.model).toBe('fake-model-1');
    expect(done.numTurns).toBe(4);
    expect(done.costUsd).toBe(0.25);
    expect(done.filesChanged).toEqual([
      { path: `test-plans/${s.reqId}.md`, change: 'added', area: expect.any(String) },
    ]);
    expect(done.log.join('\n')).toContain('[playwright-test-planner] browser_navigate https://app.example/login');
    expect(done.log.join('\n')).not.toContain('secret'); // query strings are dropped
    // The exact command line it got: the fixed prompt, dontAsk, its session.
    const args = JSON.parse(read(s.t.root, '.fake-claude-args.json')) as string[];
    expect(args.slice(0, 2)).toEqual(['-p', `/plan-requirement ${s.reqId}`]);
    expect(args[args.indexOf('--session-id') + 1]).toBe(done.sessionId);
    // The lifecycle moved by its usual rules; the plan waits for a person.
    const d = await s.detail();
    expect(stage(d, 'planning').status).toBe('completed');
    expect(stage(d, 'plan_approval').status).toBe('waiting_approval');
    const plan = await s.t.json<PlanView>('GET', `/api/requirements/${s.reqId}/plan`);
    expect(plan.status).toBe('Draft');
    expect(plan.runs[0].agentRunId).toBe(done.agentRunId);
    // It may not run again while the plan waits for review, and the case writer waits for the approval.
    const after = await s.commands();
    expect(after.commands.find((c) => c.command === '/plan-requirement')!.reasons.join(' ')).toMatch(
      /waiting for review/,
    );
    expect(after.commands.find((c) => c.command === '/write-cases')!.reasons.join(' ')).toMatch(/plan is not approved/);
    expect(after.runs).toHaveLength(1);
    // The case writer, once a person approved the plan.
    await s.t.json('POST', `/api/requirements/${s.reqId}/plan/decision`, {
      cookie: s.lead,
      body: { decision: 'approve', contentHash: plan.contentHash },
    });
    s.control({
      mode: 'cases',
      text: `# Cases\n\n## Cases\n\n### RSE-01 — Raise\n- **Status:** Draft\n- **Priority:** High\n- **Criticality:** Critical\n- **Requirement:** ${s.reqId}\n`,
    });
    const w = await s.startRun('/write-cases');
    expect(w.status, w.text).toBe(202);
    const cases = await s.waitDone((JSON.parse(w.text) as AgentRunInfo).agentRunId);
    expect(cases.status).toBe('completed');
    const d2 = await s.detail();
    expect(stage(d2, 'case_generation').status).toBe('completed');
    expect(stage(d2, 'case_approval').status).toBe('waiting_approval');
    // Nothing was approved by the run: the case stays Draft.
    expect(read(s.t.root, 'test-cases/req/cases.md')).toContain('- **Status:** Draft');
    // Audit: who started it, and how it ended.
    const audit = s.t.db
      .prepare("SELECT action, actor, new_state FROM audit_event WHERE action LIKE 'agents.run.%' ORDER BY audit_id")
      .all() as { action: string; actor: string; new_state: string }[];
    expect(audit.map((a) => [a.action, a.new_state])).toEqual([
      ['agents.run.start', 'running'],
      ['agents.run.end', 'completed'],
      ['agents.run.start', 'running'],
      ['agents.run.end', 'completed'],
    ]);
    expect(audit[0].actor).toBe('Lead Person');
  });

  it('records a refused gate as "needs a person", never answers it, and lets the stage be retried', async () => {
    const s = await setup();
    s.control({ mode: 'deny' });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    const r = JSON.parse((await s.startRun('/plan-requirement')).text) as AgentRunInfo;
    const done = await s.waitDone(r.agentRunId);
    expect(done.status).toBe('needs_human');
    expect(done.permissionDenials).toEqual([
      expect.objectContaining({ tool: 'Write', target: `test-plans/${s.reqId}.md`, needsPerson: true }),
      expect.objectContaining({ tool: 'browser_navigate', needsPerson: false }),
    ]);
    expect(done.resultText).toContain('Needs a person');
    expect(done.resumeCommand).toBe(`claude --resume ${done.sessionId}`);
    expect(done.filesChanged).toEqual([]);
    expect(fs.existsSync(path.join(s.t.root, `test-plans/${s.reqId}.md`))).toBe(false);
    const d = await s.detail();
    expect(stage(d, 'planning').status).toBe('failed');
    // A new run may start (the stage failed), and it is linked to the one before.
    s.control({ mode: 'plan', text: PLAN() });
    const again = await s.startRun('/plan-requirement', s.lead, { rerunOf: done.agentRunId });
    expect(again.status, again.text).toBe(202);
    const second = await s.waitDone((JSON.parse(again.text) as AgentRunInfo).agentRunId);
    expect(second.rerunOf).toBe(done.agentRunId);
    expect(second.status).toBe('completed');
    expect(stage(await s.detail(), 'planning').status).toBe('completed');
  });

  it('runs one at a time, stops on request and records a crash as failed', async () => {
    const s = await setup();
    s.control({ mode: 'hang' });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    const r = JSON.parse((await s.startRun('/plan-requirement')).text) as AgentRunInfo;
    const second = await s.startRun('/plan-requirement');
    expect(second.status).toBe(409);
    expect(second.text).toMatch(/already active|already running/);
    const senior = await s.t.login('senior');
    const tester = await s.t.login('tester');
    expect((await s.t.c('POST', `/api/agent-runs/${r.agentRunId}/cancel`, { cookie: tester, body: {} })).status).toBe(
      403,
    );
    expect((await s.t.c('POST', `/api/agent-runs/${r.agentRunId}/cancel`, { cookie: senior, body: {} })).status).toBe(
      200,
    );
    const stopped = await s.waitDone(r.agentRunId);
    expect(stopped.status).toBe('cancelled');
    expect(stopped.cancelledBy).toBe('Senior Person');
    expect(stage(await s.detail(), 'planning').status).toBe('failed');

    s.control({ mode: 'crash' });
    const c = JSON.parse((await s.startRun('/plan-requirement')).text) as AgentRunInfo;
    const crashed = await s.waitDone(c.agentRunId);
    expect(crashed.status).toBe('failed');
    expect(crashed.exitCode).toBe(3);
    expect(crashed.error).toMatch(/without a result.*something broke/);
    const list = await s.t.json<{ runs: AgentRunInfo[] }>('GET', `/api/agent-runs?reqId=${s.reqId}`);
    expect(list.runs.map((x) => x.status)).toEqual(['failed', 'cancelled']);
  });

  it('generator: plans first, a person approves the plan, the build hands locator changes and case status back as proposals', async () => {
    const t = await start({
      agentCommand: FAKE,
      files: { '.gitignore': '.fake-claude*.json\n', 'src/pages/RaisePage.ts': PAGE, 'tests/seed.spec.ts': SEED },
    });
    gitInit(t.root);
    const lead = await t.login('lead');
    const tester = await t.login('tester');
    const { id } = await approvedRequirement(t, lead);
    const control = (o: Record<string, unknown>) =>
      fs.writeFileSync(path.join(t.root, '.fake-claude.json'), JSON.stringify(o));
    const commands = () => t.json<RequirementAgentCommands>('GET', `/api/requirements/${id}/agent-commands`);
    const cmd = async (c: string) => (await commands()).commands.find((x) => x.command === c)!;
    const run = async (command: string) => {
      const r = await t.c('POST', '/api/agent-runs', { cookie: lead, body: { reqId: id, command, confirm: true } });
      expect(r.status, r.text).toBe(202);
      const runId = (JSON.parse(r.text) as AgentRunInfo).agentRunId;
      for (let i = 0; i < 200; i++) {
        const x = await t.json<AgentRunInfo>('GET', `/api/agent-runs/${runId}`);
        if (x.status !== 'running') return x;
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error('agent run did not finish');
    };
    const proposals = async (q: string) =>
      (await t.json<AgentProposalsView>('GET', `/api/agent-proposals?${q}`, { cookie: lead })).proposals;
    const decide = (cookie: string, p: AgentProposalInfo, body: Record<string, unknown>) =>
      t.c('POST', `/api/agent-proposals/${p.proposalId}/decision`, {
        cookie,
        body: { contentHash: p.contentHash, ...body },
      });
    const detail = () => t.json<RequirementDetail>('GET', `/api/requirements/${id}`);

    // --- step 1: the automation plan, no code ---
    expect(await cmd('/automate-requirement')).toMatchObject({ allowed: true, phase: 'plan' });
    const PLAN_MD = '| Case | Spec |\n| --- | --- |\n| RSE-01 | tests/requisitions/raise.spec.ts |';
    control({
      mode: 'propose',
      proposals: [
        { kind: 'automation_plan', title: 'Raise automation', body: PLAN_MD, caseIds: ['RSE-01', 'RSE-02'] },
        { kind: 'edit', file: 'src/pages/RaisePage.ts', oldText: 'x', newText: 'y' }, // not allowed in step 1
      ],
    });
    const planRun = await run('/automate-requirement');
    expect(planRun).toMatchObject({ status: 'completed', phase: 'plan', proposals: { pending: 1, invalid: 1 } });
    expect(planRun.filesChanged).toEqual([]); // the proposals file is the dashboard's, not the repository's
    const planArgs = JSON.parse(read(t.root, '.fake-claude-args.json')) as string[];
    const planTools = planArgs.slice(planArgs.indexOf('--allowedTools') + 1);
    expect(planTools.filter((x) => x.startsWith('Edit('))).toEqual([
      `Edit(.dashboard/agent-runs/${planRun.agentRunId}/proposals.json)`,
    ]);
    let d = await detail();
    expect(stage(d, 'automation').status).toBe('waiting_approval');
    expect((await cmd('/automate-requirement')).reasons.join(' ')).toMatch(/automation plan is waiting for review/);

    const [plan, bad] = await proposals(`agentRunId=${planRun.agentRunId}`).then((l) =>
      [...l].sort((a, b) => a.seq - b.seq),
    );
    expect(plan).toMatchObject({ kind: 'automation_plan', status: 'pending', body: PLAN_MD });
    expect(bad).toMatchObject({ status: 'invalid', statusReason: expect.stringMatching(/only the plan|no edits/) });
    // Only a person with code.review decides, on exactly what they saw; a note is needed to send it back.
    expect((await decide(tester, plan, { decision: 'approve' })).status).toBe(403);
    expect((await decide(lead, { ...plan, contentHash: 'f'.repeat(64) }, { decision: 'approve' })).status).toBe(409);
    expect((await decide(lead, plan, { decision: 'request_changes' })).status).toBe(400);
    expect((await decide(lead, bad, { decision: 'approve' })).status).toBe(409);
    expect((await decide(lead, plan, { decision: 'approve' })).status).toBe(200);
    expect((await decide(lead, plan, { decision: 'approve' })).status).toBe(409); // decided once
    expect(read(t.root, `test-plans/${id}.md`)).toMatch(/Lead Person approved the automation plan \(agent proposal #/);
    d = await detail();
    expect(stage(d, 'automation').note).toMatch(/Automation plan approved by Lead Person: start step 2/);

    // --- step 2: build exactly that plan ---
    const build = await cmd('/automate-requirement');
    expect(build).toMatchObject({ allowed: true, phase: 'build', plan: { ready: true } });
    control({
      mode: 'propose',
      files: { 'tests/requisitions/raise.spec.ts': SPEC },
      proposals: [
        {
          kind: 'edit',
          title: 'Name the page',
          category: 'plan',
          file: 'src/pages/RaisePage.ts',
          oldText: 'constructor(readonly page: Page) {}',
          newText:
            "readonly heading = this.page.getByRole('heading', { name: 'Raise' });\n  constructor(readonly page: Page) {}",
          reason: 'Approved in the plan',
        },
        { kind: 'case_status', caseId: 'RSE-01', file: 'tests/requisitions/raise.spec.ts' },
        { kind: 'case_status', caseId: 'RSE-99', file: 'tests/requisitions/raise.spec.ts' }, // not its case
      ],
    });
    const built = await run('/automate-requirement');
    expect(built).toMatchObject({
      status: 'completed',
      phase: 'build',
      planProposalId: plan.proposalId,
      proposals: { pending: 2, invalid: 1 },
    });
    expect(read(t.root, `.dashboard/agent-runs/${built.agentRunId}/approved-plan.md`)).toBe(PLAN_MD);
    expect(built.filesChanged.map((f) => [f.path, f.change])).toEqual([['tests/requisitions/raise.spec.ts', 'added']]);
    const buildTools = (JSON.parse(read(t.root, '.fake-claude-args.json')) as string[]).filter((x) =>
      x.startsWith('Edit('),
    );
    expect(buildTools).toEqual([
      'Edit(tests/**)',
      'Edit(src/**)',
      `Edit(.dashboard/agent-runs/${built.agentRunId}/proposals.json)`,
    ]);
    d = await detail();
    expect(stage(d, 'automation')).toMatchObject({ status: 'waiting_approval' });
    expect(stage(d, 'automation').note).toMatch(/2 proposal\(s\) from the generator/);
    // Nothing was applied by the run: the page object and the case are as they were.
    expect(read(t.root, 'src/pages/RaisePage.ts')).toBe(PAGE);
    expect(read(t.root, 'test-cases/requisitions/raise.md')).not.toContain('**Status:** Automated');
    expect((await cmd('/automate-requirement')).reasons.join(' ')).toMatch(
      /2 proposal\(s\) from the last generator run/,
    );

    const list = await proposals(`agentRunId=${built.agentRunId}`);
    const edit = list.find((p) => p.kind === 'edit')!;
    const mark = list.find((p) => p.kind === 'case_status' && p.status === 'pending')!;
    expect(list.find((p) => p.caseId === 'RSE-99')!.statusReason).toMatch(/not a case of/);
    expect(edit.changedLocators).toEqual([]); // it only adds one
    expect((await decide(lead, edit, { decision: 'approve' })).status).toBe(200);
    expect(read(t.root, 'src/pages/RaisePage.ts')).toContain("getByRole('heading', { name: 'Raise' })");
    expect(git(t.root, 'diff', '--cached', '--name-only')).toBe(''); // applied, not staged: Code Changes & Review next
    expect((await decide(lead, mark, { decision: 'approve' })).status).toBe(200);
    const caseFile = read(t.root, 'test-cases/requisitions/raise.md');
    expect(caseFile).toMatch(
      /### RSE-01[\s\S]*?- \*\*Status:\*\* Automated[\s\S]*?- \*\*Automated in:\*\* tests\/requisitions\/raise\.spec\.ts/,
    );
    d = await detail();
    expect(stage(d, 'automation').status).toBe('completed');
    expect(stage(d, 'case_approval').status).toBe('completed'); // the status change does not reopen the review
    expect(stage(d, 'code_review').status).toBe('waiting_approval');
    const code = await t.json<CodeChangesView>('GET', `/api/code-changes?reqId=${id}`);
    expect(code.files.map((f) => f.path)).toEqual(
      expect.arrayContaining(['src/pages/RaisePage.ts', 'tests/requisitions/raise.spec.ts']),
    );

    // --- the healer: proposes, changes nothing, one decision per fix ---
    expect(await cmd('/heal-tests')).toMatchObject({ allowed: true, phase: 'heal' });
    control({
      mode: 'propose',
      proposals: [
        {
          kind: 'edit',
          title: 'Wait for the workspace',
          category: 'test-logic',
          file: 'tests/requisitions/raise.spec.ts',
          oldText: "test('RSE-02 quantity zero'",
          newText: "test.fixme('RSE-02 quantity zero'",
          reason: 'Times out on the shared data',
        },
      ],
    });
    const healed = await run('/heal-tests');
    expect(healed).toMatchObject({ status: 'completed', phase: 'heal', proposals: { pending: 1 } });
    const healTools = (JSON.parse(read(t.root, '.fake-claude-args.json')) as string[]).filter((x) =>
      x.startsWith('Edit('),
    );
    expect(healTools).toEqual([`Edit(.dashboard/agent-runs/${healed.agentRunId}/proposals.json)`]);
    expect((await cmd('/heal-tests')).reasons.join(' ')).toMatch(/1 fix\(es\) proposed by the last healer run/);
    const [fix] = await proposals(`agentRunId=${healed.agentRunId}`);
    expect((await decide(lead, fix, { decision: 'reject' })).status).toBe(400); // a note is required
    expect((await decide(lead, fix, { decision: 'reject', comment: 'It is a data problem.' })).status).toBe(200);
    expect(read(t.root, 'tests/requisitions/raise.spec.ts')).toBe(SPEC);
    expect((await cmd('/heal-tests')).allowed).toBe(true);

    // Every decision is audited and kept; decided proposals never change.
    const audit = t.db
      .prepare("SELECT action, new_state FROM audit_event WHERE action LIKE 'agents.proposal.%' ORDER BY audit_id")
      .all() as { action: string; new_state: string }[];
    expect(audit.map((a) => [a.action, a.new_state])).toEqual([
      ['agents.proposal.approve', 'approved'],
      ['agents.proposal.approve', 'applied'],
      ['agents.proposal.approve', 'applied'],
      ['agents.proposal.reject', 'rejected'],
    ]);
    expect(() => t.db.prepare("UPDATE agent_proposal SET status = 'pending'").run()).toThrow(/cannot change/);
    expect(() => t.db.prepare('DELETE FROM agent_proposal').run()).toThrow(/cannot be deleted/);
  });

  it('records a plan step that wrote no plan as failed, and a sent-back plan lets the generator plan again', async () => {
    const t = await start({ agentCommand: FAKE, files: { '.gitignore': '.fake-claude*.json\n' } });
    gitInit(t.root);
    const lead = await t.login('lead');
    const { id } = await approvedRequirement(t, lead);
    const control = (o: Record<string, unknown>) =>
      fs.writeFileSync(path.join(t.root, '.fake-claude.json'), JSON.stringify(o));
    const run = async () => {
      const r = await t.c('POST', '/api/agent-runs', {
        cookie: lead,
        body: { reqId: id, command: '/automate-requirement', confirm: true },
      });
      expect(r.status, r.text).toBe(202);
      const runId = (JSON.parse(r.text) as AgentRunInfo).agentRunId;
      for (let i = 0; i < 200; i++) {
        const x = await t.json<AgentRunInfo>('GET', `/api/agent-runs/${runId}`);
        if (x.status !== 'running') return x;
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error('agent run did not finish');
    };
    control({ mode: 'propose' });
    const empty = await run();
    expect(empty.status).toBe('failed');
    expect(empty.error).toMatch(/without a valid automation plan/);
    let d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation').status).toBe('failed');

    control({ mode: 'propose', proposals: [{ kind: 'automation_plan', body: '# plan' }] });
    const planned = await run();
    expect(planned.status).toBe('completed');
    const [p] = (
      await t.json<AgentProposalsView>('GET', `/api/agent-proposals?agentRunId=${planned.agentRunId}`, { cookie: lead })
    ).proposals;
    const r = await t.c('POST', `/api/agent-proposals/${p.proposalId}/decision`, {
      cookie: lead,
      body: { decision: 'request_changes', comment: 'Reuse RaisePage.', contentHash: p.contentHash },
    });
    expect(r.status, r.text).toBe(200);
    expect(read(t.root, `test-plans/${id}.md`)).toMatch(
      /requested changes on the automation plan .*: Reuse RaisePage\./,
    );
    d = await t.json<RequirementDetail>('GET', `/api/requirements/${id}`);
    expect(stage(d, 'automation')).toMatchObject({ status: 'failed' });
    expect(stage(d, 'automation').note).toMatch(/sent back by Lead Person/);
    const next = (
      await t.json<RequirementAgentCommands>('GET', `/api/requirements/${id}/agent-commands`)
    ).commands.find((c) => c.command === '/automate-requirement')!;
    expect(next).toMatchObject({ allowed: true, phase: 'plan' });
    expect(next.warnings.join(' ')).toMatch(/sent back by Lead Person/);
  });

  it('is off with DASHBOARD_AGENTS=off', async () => {
    const s = await setup({ DASHBOARD_AGENTS: 'off' });
    await s.t.json('POST', `/api/requirements/${s.reqId}/analysis`, { cookie: s.lead, body: { version: 1 } });
    const c = await s.commands();
    expect(c.state.enabled).toBe(false);
    expect(c.state.reason).toMatch(/DASHBOARD_AGENTS=off/);
    const r = await s.startRun('/plan-requirement');
    expect(r.status).toBe(403);
  });
});
