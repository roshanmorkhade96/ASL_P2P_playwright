// Agent Execution Manager: runs one of the fixed agent commands in Claude Code, in the background, for a requirement.
//
// Safety, in order:
//   - only the four commands in commands.ts, only for an existing REQ-ID, only when the lifecycle allows it;
//   - a fixed argument list built here: no shell, and nothing from the request reaches the command line but the
//     validated command and REQ-ID;
//   - Claude Code runs with --permission-mode dontAsk and a per-command allow-list: any tool or path outside it, and
//     every "ask" from the approval hooks, is refused, never answered Yes. Refusals are recorded and shown as
//     "Needs a person", with a safe way to continue (the session in Claude Code, or a new run);
//   - only the Playwright MCP server (--strict-mcp-config): no other connector is reachable;
//   - one run at a time, a timeout, a Stop that ends the whole process tree, and a row per run that is never deleted;
//   - the generator and healer write the decisions their gates would ask for (the Gate 2 plan, changed locators,
//     fixes, Automated status) as proposals (proposals.ts); people decide them in the dashboard, which applies them.
// What the agents did inside the run (agents, tool calls, files written) still comes from the event hook, linked by
// the session ID this manager gives the run.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentRunInfo, AgentRunsState } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { redact } from '../integrations.ts';
import { classifyPath } from '../repo/changes.ts';
import { git, sha256 } from '../repo/git-index.ts';
import { appUrlFor } from '../requirements/store.ts';
import { COMMANDS, eligibility, REQ_ID, type AgentCommand, type Phase } from './commands.ts';
import { approvedPlanRel, ingestProposals, planBody, prepareRunFiles, proposalsRel, RUN_ID } from './proposals.ts';

const LOG_LINES = 400;
const MAX_FILES = 500;
const DEFAULT_TIMEOUT_MIN = 90;

/** Tools every run may use: reading the repository, subagents, a to-do list, and read-only git. */
const BASE_TOOLS = [
  'Read',
  'Glob',
  'Grep',
  'Agent',
  'Task',
  'TodoWrite',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(git rev-parse:*)',
  'Bash(git config user.name)',
  'PowerShell(git status:*)',
  'PowerShell(git diff:*)',
  'PowerShell(git log:*)',
  'PowerShell(git rev-parse:*)',
  'PowerShell(git config user.name)',
];

/** Looking at the live app through the Playwright MCP server. No code execution, no test writing. */
const BROWSE_TOOLS = [
  'planner_setup_page',
  'browser_navigate',
  'browser_navigate_back',
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_select_option',
  'browser_press_key',
  'browser_hover',
  'browser_wait_for',
  'browser_close',
  'browser_handle_dialog',
  'browser_console_messages',
  'browser_network_requests',
  'browser_take_screenshot',
].map((t) => `mcp__playwright-test__${t}`);

/** Checks and test runs the generator and healer use. No other shell command. */
const CHECK_TOOLS = ['npm run typecheck', 'npm run lint', 'npm run cases:check', 'npx playwright test:*'].flatMap(
  (c) => [`Bash(${c})`, `PowerShell(${c})`],
);
/** The Playwright MCP tools for running and debugging tests and finding locators. */
const TEST_TOOLS = ['test_list', 'test_run', 'test_debug', 'browser_generate_locator', 'browser_evaluate'].map(
  (t) => `mcp__playwright-test__${t}`,
);
/**
 * The generator's own MCP tools, without generator_write_test: specs are written with Write/Edit, so the approval hook
 * checks every case ID they name.
 */
const GENERATOR_TOOLS = [
  'generator_setup_page',
  'generator_read_log',
  'browser_verify_element_visible',
  'browser_verify_list_visible',
  'browser_verify_text_visible',
  'browser_verify_value',
].map((t) => `mcp__playwright-test__${t}`);

export interface RunContext {
  phase: Phase | null;
  agentRunId: string | null;
}

/**
 * Strip the CLI `claude --resume <uuid>` footer that Claude Code appends to every background run's result,
 * plus any surrounding "continue this session by hand in a terminal" guidance. Dashboard-started runs ship
 * on servers that have no terminal, so the footer is misleading. The rest of the result is kept as-is.
 */
export function stripCliResumeFooter(text: string): string {
  const stripped = text
    .replace(/(^|\n)[ \t]*claude\s+--resume\s+[A-Za-z0-9_-]+[^\n]*\n?/gi, '\n')
    .replace(/(^|\n)[^\n]*continue this session by hand[^\n]*(?:\n[ \t]*[•\-*][^\n]*)*\n?/gi, '\n')
    .replace(/\n{3,}/g, '\n\n');
  return stripped.trim();
}

/** What each command (and step) may do. A tool or path that is not listed is refused (and recorded). */
export function allowedTools(
  command: AgentCommand,
  reqId: string,
  ctx: RunContext = { phase: null, agentRunId: null },
): string[] {
  if (!REQ_ID.test(reqId)) throw new Error('invalid REQ-ID');
  // The run's own proposals file: the only place the generator and healer hand decisions to people.
  const proposals = () => {
    if (!ctx.agentRunId) throw new Error('this command needs its agent run ID');
    return `Edit(${proposalsRel(ctx.agentRunId)})`;
  };
  switch (command) {
    case '/plan-requirement':
      return [...BASE_TOOLS, ...BROWSE_TOOLS, `Edit(test-plans/${reqId}.md)`];
    case '/write-cases':
      return [
        ...BASE_TOOLS,
        ...BROWSE_TOOLS,
        'Edit(test-cases/**)',
        'Bash(npm run cases:check)',
        'PowerShell(npm run cases:check)',
      ];
    case '/automate-requirement':
      // Step 1 only reads and explores; step 2 writes code (the hooks still check every write).
      return ctx.phase === 'build'
        ? [
            ...BASE_TOOLS,
            ...BROWSE_TOOLS,
            ...GENERATOR_TOOLS,
            ...TEST_TOOLS,
            ...CHECK_TOOLS,
            'Edit(tests/**)',
            'Edit(src/**)',
            proposals(),
          ]
        : [...BASE_TOOLS, ...BROWSE_TOOLS, proposals()];
    case '/heal-tests':
      // Diagnoses only: no write anywhere but its proposals.
      return [...BASE_TOOLS, ...BROWSE_TOOLS, ...TEST_TOOLS, ...CHECK_TOOLS, proposals()];
  }
}

const PROPOSAL_FORMAT = [
  'Proposals: in this run the dashboard puts to people the decisions you would otherwise ask for. Write them to',
  '<FILE> (Read it, then Write the whole file) as JSON {"proposals": [ ... ]}, one object per decision:',
  '{"kind": "automation_plan", "title": "...", "body": "<the Gate 2 plan as Markdown, with its tables>", "caseIds": ["..."]};',
  '{"kind": "edit", "title": "...", "file": "<a file under tests/ or src/>", "oldText": "<the exact current text, occurring once in the file>",',
  '"newText": "...", "category": "locator | test-logic | expected-value | app-defect | fixme | fail | plan", "reason": "<root cause, why>",',
  '"evidence": "...", "caseIds": ["..."], "affects": ["<other specs or page objects that use what changes>"]};',
  '{"kind": "case_status", "caseId": "<an Approved case>", "file": "<the spec under tests/ that automates it>", "reason": "..."} (marks the case Automated).',
  'The dashboard checks each one; one that breaks these rules is shown as invalid. A person decides each proposal, and the',
  'dashboard applies an approved edit or case status itself. Write the file before your final message, and list the proposals there too.',
].join(' ');

/** Fixed instructions for an unattended run. The command's own instructions still apply, except where this replaces a gate. */
export function headlessNote(
  reqId: string,
  command: AgentCommand = '/plan-requirement',
  ctx: RunContext & { approvedPlan?: { file: string; by: string; at: string } | null } = {
    phase: null,
    agentRunId: null,
  },
): string {
  const common = [
    `You are running unattended, started from the QA Command Center (dashboard) for ${reqId}.`,
    'No person can answer questions or permission prompts during this run: do not call AskUserQuestion.',
    'When a step needs a person (an approval, a decision, a refused tool or a hook that asks for confirmation),',
    'do not work around it with other tools or shell commands: stop that step, and end your final message with a',
    'section headed "Needs a person" that says exactly what is needed and why.',
    'In Step 0, do not ask about uncommitted files and do not stage anything: list the uncommitted files outside what',
    'this run touches in your final message and carry on. The dashboard recorded the working tree when the run started',
    `and reviews only what this run changes (files it writes for ${reqId}, such as requirements/${reqId}.md and`,
    `test-plans/${reqId}.md, are expected to be uncommitted).`,
    'Never stage, commit, push or approve anything: approvals happen only in the dashboard, by people.',
  ];
  if (command !== '/automate-requirement' && command !== '/heal-tests') return common.join(' ');
  const file = ctx.agentRunId ? proposalsRel(ctx.agentRunId) : '<proposals file>';
  const tests =
    'Run Playwright tests before you use any browser_ tool in this run, or use the test_run tool: an open Playwright MCP browser can make a later `npx playwright test` wait.';
  const steps =
    ctx.phase === 'plan'
      ? [
          'This is step 1 of 2 of /automate-requirement from the dashboard: the automation plan only.',
          'Do section 1, Step 0, and Gate 2 steps 1-3 (the generator in PLAN-ONLY mode, your checks against CLAUDE.md, the',
          'Grep of every changed existing locator, the tables). Instead of asking (Gate 2 step 4), write the whole plan, with',
          'its tables, as one automation_plan proposal, and stop. Do not write, change or run any code or test, and do not',
          'start the Build: a person approves the plan in the dashboard, and step 2 then builds exactly that plan.',
        ]
      : ctx.phase === 'build'
        ? [
            'This is step 2 of 2 of /automate-requirement from the dashboard: build the approved plan.',
            `Gate 2 was passed in the QA Command Center: ${ctx.approvedPlan?.by ?? 'a person'} approved the automation plan`,
            `on ${ctx.approvedPlan?.at.slice(0, 10) ?? 'record'}. It is in ${ctx.approvedPlan?.file ?? 'the approved plan file'}: read it first. It replaces`,
            'Gate 2: do not plan again and do not ask. Build exactly that plan (Build steps 2-3).',
            'Do not change or remove an existing locator yourself (Build step 1, and any other change the locator gate',
            'would ask about): write each one as an edit proposal with category "plan".',
            'Then run the checks of section 2 step 3 on the new or changed specs. Run only specs that do not create, submit or',
            'approve records (shared demo data); list the others as not run. If tests fail, run Gate 4 with the healer, and',
            'write each of its fixes as an edit proposal (its category; a test.fixme or test.fail mark is an edit too) instead',
            'of asking or applying it. For section 3, write one case_status proposal per case instead of editing the case',
            'file. Say plainly in your final message anything that was outside the approved plan.',
            tests,
          ]
        : [
            '/heal-tests from the dashboard: diagnose and propose only.',
            'Do Step 0 and step 1 (run the tests), then Gate 4 steps 1-2 on the failures. Write every fix the healer proposes',
            'as an edit proposal (its category; a test.fixme or test.fail mark is an edit too; for an expected-value change',
            'say in its reason which case’s text no longer matches) instead of asking. Do not edit any file yourself and skip',
            'steps 3-5: people approve each fix in the dashboard, the dashboard applies it, and Code Changes & Review checks',
            'and stages it. If every test passes, say so and write no proposals.',
            tests,
          ];
  return [...common, ...steps, PROPOSAL_FORMAT.replace('<FILE>', file)].join(' ');
}

export function claudeArgs(o: {
  command: AgentCommand;
  reqId: string;
  sessionId: string;
  root: string;
  maxBudgetUsd: number | null;
  ctx?: RunContext & { approvedPlan?: { file: string; by: string; at: string } | null };
}): string[] {
  if (!REQ_ID.test(o.reqId)) throw new Error('invalid REQ-ID');
  if (!/^[0-9a-f-]{36}$/.test(o.sessionId)) throw new Error('invalid session ID');
  const ctx = o.ctx ?? { phase: null, agentRunId: null };
  if (ctx.agentRunId && !RUN_ID.test(ctx.agentRunId)) throw new Error('invalid agent run ID');
  return [
    '-p',
    `${o.command} ${o.reqId}`,
    '--output-format',
    'stream-json',
    '--verbose',
    '--session-id',
    o.sessionId,
    '--permission-mode',
    'dontAsk',
    '--strict-mcp-config',
    '--mcp-config',
    path.join(o.root, '.mcp.json'),
    ...(o.maxBudgetUsd ? ['--max-budget-usd', String(o.maxBudgetUsd)] : []),
    '--append-system-prompt',
    headlessNote(o.reqId, o.command, ctx),
    '--allowedTools',
    ...allowedTools(o.command, o.reqId, ctx),
  ];
}

/** Where the Claude Code CLI is: DASHBOARD_CLAUDE_BIN, else `claude` on PATH (a real executable, or an npm install). */
export function findClaude(env: NodeJS.ProcessEnv): { executable: string; prefixArgs: string[] } | null {
  const explicit = env.DASHBOARD_CLAUDE_BIN?.trim();
  if (explicit) {
    if (!fs.existsSync(explicit)) return null;
    return explicit.endsWith('.js')
      ? { executable: process.execPath, prefixArgs: [explicit] }
      : { executable: explicit, prefixArgs: [] };
  }
  const dirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  const win = process.platform === 'win32';
  for (const d of dirs) {
    const exe = path.join(d, win ? 'claude.exe' : 'claude');
    if (fs.existsSync(exe) && !fs.statSync(exe).isDirectory()) {
      // On POSIX an npm install puts a symlink to cli.js here, which is executable itself.
      return { executable: exe, prefixArgs: [] };
    }
    if (win && fs.existsSync(path.join(d, 'claude.cmd'))) {
      const cli = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
      if (fs.existsSync(cli)) return { executable: process.execPath, prefixArgs: [cli] };
    }
  }
  return null;
}

// --- stream-json parsing -------------------------------------------------------------------------------------------

interface ToolUse {
  name: string;
  target: string;
  agent: string | null;
}

export interface StreamState {
  log: string[];
  tools: Map<string, ToolUse>;
  /** Agent tool_use id → subagent type, to label what a subagent does. */
  agents: Map<string, string>;
  /** tool_use id → the refusal or error text returned for it. */
  toolErrors: Map<string, string>;
  model: string | null;
  sessionId: string | null;
  result: Record<string, unknown> | null;
}

export const newStreamState = (): StreamState => ({
  log: [],
  tools: new Map(),
  agents: new Map(),
  toolErrors: new Map(),
  model: null,
  sessionId: null,
  result: null,
});

/** A value as text when it is a string or number; anything else becomes the fallback. */
const str = (v: unknown, fallback = '') =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : fallback;

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function relPath(root: string, p: unknown): string | null {
  if (typeof p !== 'string' || !p) return null;
  const rel = path.relative(root, path.resolve(root, p));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return `<outside repo>/${path.basename(p)}`;
  return rel.split(path.sep).join('/');
}

/** A short, non-sensitive description of what a tool call targets. File contents and typed text are never kept. */
export function toolTarget(root: string, name: string, input: Record<string, unknown>): string {
  const file = relPath(root, input.file_path ?? input.notebook_path);
  if (file) return file;
  if (name === 'Agent' || name === 'Task')
    return clip(`${str(input.subagent_type, 'general-purpose')}: ${str(input.description)}`, 120);
  if (name === 'AskUserQuestion') {
    const q = Array.isArray(input.questions) ? (input.questions[0] as { question?: unknown } | undefined) : undefined;
    return clip(str(q?.question), 200);
  }
  if (name === 'Bash' || name === 'PowerShell') return clip(str(input.command), 120);
  if (typeof input.url === 'string') {
    try {
      const u = new URL(input.url);
      return `${u.origin}${u.pathname}`;
    } catch {
      return clip(input.url.split(/[?#]/)[0], 120);
    }
  }
  if (typeof input.pattern === 'string') return clip(input.pattern, 80);
  if (typeof input.element === 'string') return clip(input.element, 80);
  if (typeof input.path === 'string') return relPath(root, input.path) ?? '';
  return '';
}

const shortTool = (n: string) => n.replace(/^mcp__playwright-test__/, '');

/** Fold one stream-json line into the run's state and its log. Unknown lines are ignored. */
export function applyStreamLine(
  st: StreamState,
  line: string,
  root: string,
  env: NodeJS.ProcessEnv,
  now = new Date(),
): void {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(line) as Record<string, unknown>;
  } catch {
    if (line.trim()) push(st, now, `(output) ${clip(redact(line, env), 300)}`);
    return;
  }
  const parent = typeof msg.parent_tool_use_id === 'string' ? msg.parent_tool_use_id : null;
  const who = parent ? (st.agents.get(parent) ?? 'subagent') : null;
  const prefix = who ? `[${who}] ` : '';
  if (msg.type === 'system' && msg.subtype === 'init') {
    st.model = typeof msg.model === 'string' ? msg.model : null;
    st.sessionId = typeof msg.session_id === 'string' ? msg.session_id : null;
    const mcp = Array.isArray(msg.mcp_servers) ? (msg.mcp_servers as { name: string; status: string }[]) : [];
    push(
      st,
      now,
      `Claude Code started (${st.model ?? 'model unknown'}; MCP: ${mcp.map((m) => `${m.name} ${m.status}`).join(', ') || 'none'})`,
    );
    return;
  }
  if (msg.type === 'assistant') {
    const content = ((msg.message as { content?: unknown[] } | undefined)?.content ?? []) as Record<string, unknown>[];
    for (const c of content) {
      if (c.type === 'tool_use' && typeof c.id === 'string' && typeof c.name === 'string') {
        const input = (c.input ?? {}) as Record<string, unknown>;
        const target = redact(toolTarget(root, c.name, input), env);
        st.tools.set(c.id, { name: c.name, target, agent: who });
        if (c.name === 'Agent' || c.name === 'Task') st.agents.set(c.id, str(input.subagent_type, 'general-purpose'));
        push(st, now, `${prefix}${shortTool(c.name)}${target ? ` ${target}` : ''}`);
      } else if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
        push(st, now, `${prefix}says: ${clip(redact(c.text, env), 300)}`);
      }
    }
    return;
  }
  if (msg.type === 'user') {
    const content = ((msg.message as { content?: unknown } | undefined)?.content ?? []) as unknown;
    if (!Array.isArray(content)) return;
    for (const c of content as Record<string, unknown>[]) {
      if (c.type !== 'tool_result' || c.is_error !== true || typeof c.tool_use_id !== 'string') continue;
      const text = Array.isArray(c.content)
        ? (c.content as { text?: string }[]).map((x) => x.text ?? '').join(' ')
        : str(c.content);
      const reason = clip(redact(text, env), 400);
      st.toolErrors.set(c.tool_use_id, reason);
      const t = st.tools.get(c.tool_use_id);
      push(st, now, `${prefix}refused or failed: ${t ? shortTool(t.name) : 'tool'} — ${clip(reason, 200)}`);
    }
    return;
  }
  if (msg.type === 'result') {
    st.result = msg;
    push(
      st,
      now,
      `Finished: ${str(msg.subtype, 'unknown')}${msg.is_error ? ' (error)' : ''}, ${str(msg.num_turns, '?')} turn(s)`,
    );
  }
}

function push(st: StreamState, now: Date, text: string) {
  st.log.push(`${now.toISOString().slice(11, 19)} ${text}`);
  if (st.log.length > LOG_LINES) st.log.splice(0, st.log.length - LOG_LINES);
}

/**
 * Tools whose refusal means a person is needed: a write or a question. A shell command or browser call outside the
 * allow-list is only listed (agents often try `ls` first and then use Glob); a gate hook's "ask" on any tool, which is
 * refused with the hook's own reason, always needs a person.
 */
const NEEDS_PERSON = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'AskUserQuestion']);

export interface Denial {
  tool: string;
  target: string;
  reason: string | null;
  needsPerson: boolean;
  /** The agent wrote the same file successfully later in the run (it fixed what a hook refused). */
  resolved: boolean;
}

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

export function denialsOf(st: StreamState, root: string, env: NodeJS.ProcessEnv): Denial[] {
  const list = Array.isArray(st.result?.permission_denials)
    ? (st.result!.permission_denials as { tool_name?: string; tool_use_id?: string; tool_input?: unknown }[])
    : [];
  const order = [...st.tools.keys()];
  /** A write of the same file, after this tool call, that was not refused or failed. */
  const writtenLater = (id: string | undefined, target: string) => {
    const i = id ? order.indexOf(id) : -1;
    if (i < 0 || !target) return false;
    return order.slice(i + 1).some((later) => {
      const t = st.tools.get(later)!;
      return WRITE_TOOLS.has(t.name) && t.target === target && !st.toolErrors.has(later);
    });
  };
  return list.slice(0, 50).map((d) => {
    const tool = str(d.tool_name, 'unknown');
    const reason = (d.tool_use_id && st.toolErrors.get(d.tool_use_id)) || null;
    const input = (d.tool_input && typeof d.tool_input === 'object' ? d.tool_input : {}) as Record<string, unknown>;
    const target = redact(toolTarget(root, tool, input), env);
    // A gate hook's "ask" is refused with its own reason (not the don't-ask notice): always a person's call, unless
    // the agent then wrote the same file without being refused (e.g. it fixed a case ID the spec hook rejected).
    const blocking = NEEDS_PERSON.has(tool) || (!!reason && !/don't ask mode/i.test(reason));
    const resolved = blocking && WRITE_TOOLS.has(tool) && writtenLater(d.tool_use_id, target);
    return { tool: shortTool(tool), target, reason, needsPerson: blocking && !resolved, resolved };
  });
}

// --- files ---------------------------------------------------------------------------------------------------------

/** Files that differ from HEAD (or are untracked), with a hash of their content now. */
export function dirtyFiles(root: string): Map<string, string> {
  const out = new Map<string, string>();
  let raw: string;
  try {
    raw = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  } catch {
    return out;
  }
  const parts = raw.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const p = entry.slice(3);
    if (xy[0] === 'R' || xy[0] === 'C') i++; // the next field is the old path
    if (p.startsWith('.dashboard/')) continue; // the dashboard's own data, including each run's proposals file
    if (out.size >= MAX_FILES * 2) break;
    const file = path.join(root, p);
    let hash = 'deleted';
    try {
      const stat = fs.statSync(file);
      hash = stat.isFile() && stat.size <= 20 * 1024 * 1024 ? sha256(fs.readFileSync(file)) : `size:${stat.size}`;
    } catch {
      hash = 'deleted';
    }
    out.set(p, hash);
  }
  return out;
}

export function changedBetween(
  before: Map<string, string>,
  after: Map<string, string>,
  existedAtHead: (p: string) => boolean,
): { path: string; change: string; area: string }[] {
  const out: { path: string; change: string; area: string }[] = [];
  for (const [p, h] of after) {
    if (before.get(p) === h) continue;
    const change = h === 'deleted' ? 'deleted' : before.has(p) || existedAtHead(p) ? 'modified' : 'added';
    out.push({ path: p, change, area: classifyPath(p) });
  }
  for (const p of before.keys()) if (!after.has(p)) out.push({ path: p, change: 'restored', area: classifyPath(p) });
  return out.sort((a, b) => a.path.localeCompare(b.path)).slice(0, MAX_FILES);
}

// --- the manager ---------------------------------------------------------------------------------------------------

export interface AgentManagerDeps {
  db: Db;
  root: string;
  env: NodeJS.ProcessEnv;
  enabled: boolean;
  disabledReason: string | null;
  audit: (action: string, subject: string | null, newState: string | null, detail: string | null) => void;
  /** Tests replace the Claude Code CLI with a script. */
  command?: { executable: string; prefixArgs: string[] };
  spawnImpl?: typeof spawn;
}

interface Active {
  id: string;
  reqId: string;
  command: AgentCommand;
  phase: Phase | null;
  child: ChildProcess;
  stream: StreamState;
  before: Map<string, string>;
  startedAt: string;
  cancelledBy: number | null;
  timedOut: boolean;
  timer: ReturnType<typeof setTimeout>;
  stderr: string[];
}

export class AgentRunManager extends EventEmitter<{
  update: [{ agentRunId: string; reqId: string; status: string; at: string }];
}> {
  private readonly deps: AgentManagerDeps;
  private active: Active | null = null;
  private lastFlush = 0;

  constructor(deps: AgentManagerDeps) {
    super();
    this.deps = deps;
    // A run that was active when the dashboard last stopped: its process outcome was never observed. Claude Code may
    // have carried on; the event hook still records what its session did.
    deps.db
      .prepare(
        `UPDATE agent_run SET status = 'interrupted', ended_at = COALESCE(ended_at, ?),
           error = 'The dashboard stopped while this run was active, so its outcome was not observed. The Claude Code process may have finished on its own: check its session in Agent Operations.'
         WHERE status = 'running'`,
      )
      .run(new Date().toISOString());
  }

  private claude() {
    return this.deps.command ?? findClaude(this.deps.env);
  }

  state(): AgentRunsState {
    const cli = this.claude();
    const accounts = (this.deps.db.prepare('SELECT COUNT(*) AS n FROM app_user').get() as { n: number }).n;
    const reason = !this.deps.enabled
      ? this.deps.disabledReason
      : !cli
        ? 'Claude Code was not found on this machine (install it, or set DASHBOARD_CLAUDE_BIN to its executable).'
        : !accounts
          ? 'Agent runs need a signed-in person: create an account first (npm run dashboard:users).'
          : null;
    return {
      enabled: reason === null,
      reason,
      active: this.active ? this.info(this.active.id) : null,
      timeoutMinutes: this.timeoutMinutes(),
      maxBudgetUsd: this.maxBudget(),
    };
  }

  private timeoutMinutes() {
    const n = Number(this.deps.env.DASHBOARD_AGENT_TIMEOUT_MIN);
    return Number.isFinite(n) && n >= 1 && n <= 600 ? n : DEFAULT_TIMEOUT_MIN;
  }

  private maxBudget() {
    const n = Number(this.deps.env.DASHBOARD_AGENT_MAX_USD);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  async start(
    user: { userId: number; displayName: string },
    body: { reqId?: unknown; command?: unknown; confirm?: unknown; rerunOf?: unknown },
  ): Promise<AgentRunInfo> {
    const { db, root } = this.deps;
    const s = this.state();
    if (!s.enabled) throw new HttpError(403, s.reason ?? 'agent runs are disabled');
    if (body.confirm !== true) throw new HttpError(400, 'confirm must be true');
    const reqId = typeof body.reqId === 'string' && REQ_ID.test(body.reqId) ? body.reqId : null;
    if (!reqId) throw new HttpError(400, 'reqId must look like REQ-2026-001');
    const command = body.command as AgentCommand;
    if (!(command in COMMANDS)) throw new HttpError(400, `command must be one of: ${Object.keys(COMMANDS).join(', ')}`);
    if (this.active) throw new HttpError(409, 'An agent run is already active. Wait for it to finish, or stop it.');
    const el = eligibility(db, root, reqId, command);
    if (!el.allowed) throw new HttpError(409, el.reasons.join(' '));
    const rerunOf =
      typeof body.rerunOf === 'string' &&
      db.prepare('SELECT 1 FROM agent_run WHERE agent_run_id = ? AND req_id = ?').get(body.rerunOf, reqId)
        ? body.rerunOf
        : null;
    const cli = this.claude()!;
    const phase = el.phase;
    // Step 2 builds exactly the automation plan a person approved: its text is handed to the run as a file.
    const plan = phase === 'build' && el.plan ? el.plan : null;
    const planText = plan ? planBody(db, plan.proposalId) : null;
    if (phase === 'build' && (!plan || planText === null))
      throw new HttpError(409, 'The approved automation plan could not be found: start step 1 again.');

    const appUrl = appUrlFor(db, reqId);
    const id = `ar-${crypto.randomUUID()}`;
    const sessionId = crypto.randomUUID();
    const now = new Date().toISOString();
    if (phase) prepareRunFiles(root, id, planText);
    const before = dirtyFiles(root);
    let head: string | null = null;
    let branch: string | null = null;
    try {
      head = git(root, ['rev-parse', 'HEAD']).trim();
      branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    } catch {
      // not a git repository yet: files are still compared
    }
    db.prepare(
      `INSERT INTO agent_run (agent_run_id, session_id, req_id, command, status, requested_by, requested_at, started_at,
         stage_key, stage_status, rerun_of, git_head, git_branch, files_before_json, phase, plan_proposal_id)
       VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      sessionId,
      reqId,
      command,
      user.userId,
      now,
      now,
      el.stage,
      el.stageStatus,
      rerunOf,
      head,
      branch,
      JSON.stringify(Object.fromEntries(before)),
      phase,
      plan?.proposalId ?? null,
    );
    this.deps.audit(
      'agents.run.start',
      id,
      'running',
      `${command} ${reqId}${phase ? ` (${el.phaseLabel})` : ''}${plan ? ` · builds automation plan #${plan.proposalId}` : ''}${appUrl ? ` · against ${appUrl}` : ''} · session ${sessionId}`,
    );

    const env: NodeJS.ProcessEnv = { ...this.deps.env, FORCE_COLOR: '0', NO_COLOR: '1' };
    delete env.DASHBOARD_TOKEN;
    // The requirement's Application URL wins over .env (src/config/env.ts never overrides a set variable), so the
    // agent, its Playwright MCP server and the seed test all open that build.
    if (appUrl) env.BASE_URL = appUrl;
    const args = claudeArgs({
      command,
      reqId,
      sessionId,
      root,
      maxBudgetUsd: this.maxBudget(),
      ctx: {
        phase,
        agentRunId: phase ? id : null,
        approvedPlan: plan
          ? { file: approvedPlanRel(id), by: plan.decidedBy ?? 'a person', at: plan.decidedAt ?? now }
          : null,
      },
    });
    const stream = newStreamState();
    push(
      stream,
      new Date(),
      `Started ${command} ${reqId}${phase ? ` — ${el.phaseLabel}` : ''} for ${user.displayName}${appUrl ? ` against ${appUrl}` : ''}`,
    );
    let child: ChildProcess;
    try {
      child = (this.deps.spawnImpl ?? spawn)(cli.executable, [...cli.prefixArgs, ...args], {
        cwd: root,
        env,
        shell: false,
        windowsHide: true,
        // POSIX: its own process group, so Stop can end the whole tree (MCP server, browser, subagents).
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      this.record(id, 'failed', { error: `Claude Code could not start: ${(err as Error).message}`, stream, before });
      throw new HttpError(500, `Claude Code could not start: ${(err as Error).message}`);
    }
    const timer = setTimeout(() => this.timeout(), this.timeoutMinutes() * 60_000);
    timer.unref();
    this.active = {
      id,
      reqId,
      command,
      phase,
      child,
      stream,
      before,
      startedAt: now,
      cancelledBy: null,
      timedOut: false,
      timer,
      stderr: [],
    };
    db.prepare('UPDATE agent_run SET pid = ? WHERE agent_run_id = ?').run(child.pid ?? null, id);

    let partial = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      const text = partial + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const l of lines) if (l.trim()) applyStreamLine(stream, l, root, this.deps.env);
      this.flush();
    });
    let errPartial = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = errPartial + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      errPartial = lines.pop() ?? '';
      const a = this.active;
      if (!a) return;
      for (const l of lines) {
        const clean = clip(redact(l, this.deps.env), 300);
        if (!clean || /no stdin data received/i.test(clean)) continue;
        a.stderr.push(clean);
        if (a.stderr.length > 20) a.stderr.shift();
        push(stream, new Date(), `(stderr) ${clean}`);
      }
    });
    child.on('error', (err) => this.finish(id, null, `Claude Code could not start: ${err.message}`));
    child.on('close', (code) => {
      if (partial.trim()) applyStreamLine(stream, partial, root, this.deps.env);
      this.finish(id, code, null);
    });
    this.emit('update', { agentRunId: id, reqId, status: 'running', at: now });
    return this.info(id)!;
  }

  cancel(user: { userId: number; displayName: string }, agentRunId: string): AgentRunInfo {
    const a = this.active;
    if (!a || a.id !== agentRunId) throw new HttpError(409, 'This agent run is not active.');
    a.cancelledBy = user.userId;
    push(a.stream, new Date(), `Stop requested by ${user.displayName}`);
    this.kill(a);
    this.deps.audit('agents.run.cancel', a.id, 'cancelling', `${a.command} ${a.reqId}`);
    return this.info(a.id)!;
  }

  private kill(a: Active) {
    const pid = a.child.pid;
    if (!pid) return;
    // The whole tree: Claude Code starts the MCP server, a browser and subagents.
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => undefined);
    else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        a.child.kill('SIGTERM');
      }
    }
  }

  private timeout() {
    const a = this.active;
    if (!a) return;
    a.timedOut = true;
    push(a.stream, new Date(), `Timed out after ${this.timeoutMinutes()} minute(s): stopping`);
    this.kill(a);
  }

  /** Persist the log now and then while running, so a crash keeps most of it; and tell listeners. */
  private flush() {
    const a = this.active;
    if (!a) return;
    const t = Date.now();
    if (t - this.lastFlush < 1000) return;
    this.lastFlush = t;
    this.deps.db
      .prepare('UPDATE agent_run SET log_json = ?, model = COALESCE(model, ?) WHERE agent_run_id = ?')
      .run(JSON.stringify(a.stream.log), a.stream.model, a.id);
    this.emit('update', { agentRunId: a.id, reqId: a.reqId, status: 'running', at: new Date().toISOString() });
  }

  private finish(id: string, exitCode: number | null, spawnError: string | null) {
    const a = this.active;
    if (!a || a.id !== id) return; // 'error' and 'close' can both fire
    this.active = null;
    clearTimeout(a.timer);
    const r = a.stream.result;
    const denials = denialsOf(a.stream, this.deps.root, this.deps.env);
    let status: 'completed' | 'needs_human' | 'failed' | 'cancelled';
    let error: string | null = null;
    if (a.cancelledBy !== null) {
      status = 'cancelled';
      error = 'Stopped from the dashboard before it finished.';
    } else if (a.timedOut) {
      status = 'failed';
      error = `Timed out after ${this.timeoutMinutes()} minute(s).`;
    } else if (spawnError) {
      status = 'failed';
      error = spawnError;
    } else if (!r) {
      status = 'failed';
      error = `Claude Code ended (exit ${exitCode ?? '—'}) without a result.${a.stderr.length ? ` ${a.stderr.at(-1)}` : ''}`;
    } else if (r.is_error === true || r.subtype !== 'success') {
      status = 'failed';
      error = `Claude Code reported ${str(r.subtype, 'an error')}${typeof r.result === 'string' && r.result ? `: ${clip(redact(r.result, this.deps.env), 300)}` : ''}.`;
    } else if (denials.some((d) => d.needsPerson) || /^#*\s*needs a person\b/im.test(str(r.result))) {
      status = 'needs_human';
    } else status = 'completed';
    // What the generator or healer handed to people. Recorded for every outcome (a person may still use or reject
    // what a stopped run proposed); never applied here.
    let proposals: ProposalCounts | null = null;
    if (a.phase) {
      try {
        proposals = ingestProposals(this.deps.db, this.deps.root, { agentRunId: id, reqId: a.reqId, phase: a.phase });
      } catch (err) {
        proposals = { written: 0, pending: 0, invalid: 0, plan: false };
        error = `${error ? `${error} ` : ''}Its proposals could not be read: ${(err as Error).message}`;
      }
      if (a.phase === 'plan' && status === 'completed' && !proposals.plan) {
        status = 'failed';
        error = `The run ended without a valid automation plan in ${proposalsRel(id)}${proposals.invalid ? ` (${proposals.invalid} invalid proposal(s): see below)` : ''}.`;
      }
      push(
        a.stream,
        new Date(),
        `Proposals: ${proposals.pending} waiting for a decision${proposals.invalid ? `, ${proposals.invalid} invalid` : ''}`,
      );
    }
    this.record(id, status, {
      error,
      stream: a.stream,
      before: a.before,
      exitCode,
      denials,
      cancelledBy: a.cancelledBy,
      proposals,
    });
  }

  private record(
    id: string,
    status: 'completed' | 'needs_human' | 'failed' | 'cancelled',
    o: {
      error: string | null;
      stream: StreamState;
      before: Map<string, string>;
      exitCode?: number | null;
      denials?: Denial[];
      cancelledBy?: number | null;
      proposals?: ProposalCounts | null;
    },
  ) {
    const { db, root, env } = this.deps;
    const ended = new Date().toISOString();
    const row = db
      .prepare('SELECT started_at, git_head, req_id, command FROM agent_run WHERE agent_run_id = ?')
      .get(id) as {
      started_at: string;
      git_head: string | null;
      req_id: string;
      command: string;
    };
    const after = dirtyFiles(root);
    const existedAtHead = (p: string) => {
      if (!row.git_head) return false;
      try {
        git(root, ['cat-file', '-e', `${row.git_head}:${p}`]);
        return true;
      } catch {
        return false;
      }
    };
    const files = changedBetween(o.before, after, existedAtHead);
    const r = o.stream.result;
    const usage = (r?.usage ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    db.prepare(
      `UPDATE agent_run SET status = ?, ended_at = ?, duration_ms = ?, exit_code = ?, model = COALESCE(?, model),
         num_turns = ?, cost_usd = ?, input_tokens = ?, output_tokens = ?, result_subtype = ?, result_text = ?, error = ?,
         permission_denials_json = ?, files_changed_json = ?, log_json = ?, cancelled_by = ?, cancelled_at = ?,
         proposals_json = ?
       WHERE agent_run_id = ?`,
    ).run(
      status,
      ended,
      Math.max(0, Date.parse(ended) - Date.parse(row.started_at)),
      o.exitCode ?? null,
      o.stream.model,
      num(r?.num_turns),
      num(r?.total_cost_usd),
      num(usage.input_tokens),
      num(usage.output_tokens),
      typeof r?.subtype === 'string' ? r.subtype : null,
      typeof r?.result === 'string' ? stripCliResumeFooter(redact(r.result, env)).slice(0, 20_000) : null,
      o.error ? redact(o.error, env).slice(0, 1000) : null,
      JSON.stringify(o.denials ?? []),
      JSON.stringify(files),
      JSON.stringify(o.stream.log),
      o.cancelledBy ?? null,
      o.cancelledBy ? ended : null,
      o.proposals ? JSON.stringify(o.proposals) : null,
      id,
    );
    this.deps.audit(
      'agents.run.end',
      id,
      status,
      `${row.command} ${row.req_id} · ${files.length} file(s) changed${o.proposals ? ` · ${o.proposals.pending} proposal(s) for review${o.proposals.invalid ? `, ${o.proposals.invalid} invalid` : ''}` : ''}${o.denials?.length ? ` · ${o.denials.length} refused tool call(s)` : ''}${o.error ? ` · ${o.error}` : ''}`,
    );
    this.emit('update', { agentRunId: id, reqId: row.req_id, status, at: ended });
  }

  info(id: string): AgentRunInfo | null {
    const r = this.deps.db
      .prepare(
        `SELECT ar.*, u.display_name AS requested_by_name, c.display_name AS cancelled_by_name,
           (SELECT w.workflow_id FROM workflow w WHERE w.session_id = ar.session_id ORDER BY w.started_at LIMIT 1) AS workflow_id
           ,(SELECT COUNT(*) FROM agent_event ae WHERE ae.workflow_id = (
             SELECT w.workflow_id FROM workflow w WHERE w.session_id = ar.session_id ORDER BY w.started_at LIMIT 1
           ) AND ae.tool_name LIKE 'mcp__playwright-test%') AS mcp_tool_calls
         FROM agent_run ar JOIN app_user u ON u.user_id = ar.requested_by
         LEFT JOIN app_user c ON c.user_id = ar.cancelled_by WHERE ar.agent_run_id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    const live = this.active?.id === id ? this.active : null;
    return toInfo(r, live ? live.stream.log : null, live ? live.stream.model : null);
  }

  list(filter: { reqId?: string; limit: number }): AgentRunInfo[] {
    const rows = this.deps.db
      .prepare(
        `SELECT ar.*, u.display_name AS requested_by_name, c.display_name AS cancelled_by_name,
           (SELECT w.workflow_id FROM workflow w WHERE w.session_id = ar.session_id ORDER BY w.started_at LIMIT 1) AS workflow_id
           ,(SELECT COUNT(*) FROM agent_event ae WHERE ae.workflow_id = (
             SELECT w.workflow_id FROM workflow w WHERE w.session_id = ar.session_id ORDER BY w.started_at LIMIT 1
           ) AND ae.tool_name LIKE 'mcp__playwright-test%') AS mcp_tool_calls
         FROM agent_run ar JOIN app_user u ON u.user_id = ar.requested_by
         LEFT JOIN app_user c ON c.user_id = ar.cancelled_by
         ${filter.reqId ? 'WHERE ar.req_id = ?' : ''} ORDER BY ar.requested_at DESC LIMIT ?`,
      )
      .all(...(filter.reqId ? [filter.reqId, filter.limit] : [filter.limit])) as Record<string, unknown>[];
    return rows.map((r) => {
      const live = this.active?.id === r.agent_run_id ? this.active : null;
      return { ...toInfo(r, live ? live.stream.log : null, live?.stream.model ?? null), log: [] };
    });
  }
}

const parseJson = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === 'string' ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};

function toInfo(r: Record<string, unknown>, liveLog: string[] | null, liveModel: string | null): AgentRunInfo {
  const status = r.status as AgentRunInfo['status'];
  const startedAt = (r.started_at as string) ?? null;
  const command = r.command as AgentCommand;
  return {
    agentRunId: String(r.agent_run_id),
    sessionId: String(r.session_id),
    reqId: String(r.req_id),
    command,
    label: COMMANDS[command]?.label ?? command,
    status,
    requestedBy: String(r.requested_by_name),
    requestedAt: String(r.requested_at),
    startedAt,
    endedAt: (r.ended_at as string) ?? null,
    durationMs:
      (r.duration_ms as number) ?? (status === 'running' && startedAt ? Date.now() - Date.parse(startedAt) : null),
    exitCode: (r.exit_code as number) ?? null,
    stageKey: String(r.stage_key),
    stageStatusAtStart: (r.stage_status as string) ?? null,
    rerunOf: (r.rerun_of as string) ?? null,
    model: liveModel ?? (r.model as string) ?? null,
    numTurns: (r.num_turns as number) ?? null,
    costUsd: (r.cost_usd as number) ?? null,
    inputTokens: (r.input_tokens as number) ?? null,
    outputTokens: (r.output_tokens as number) ?? null,
    resultSubtype: (r.result_subtype as string) ?? null,
    resultText: (r.result_text as string) ?? null,
    error: (r.error as string) ?? null,
    permissionDenials: parseJson(r.permission_denials_json, []),
    filesChanged: parseJson(r.files_changed_json, []),
    log: liveLog ?? parseJson(r.log_json, []),
    cancelledBy: (r.cancelled_by_name as string) ?? null,
    workflowId: (r.workflow_id as string) ?? null,
    gitBranch: (r.git_branch as string) ?? null,
    gitHead: (r.git_head as string) ?? null,
    resumeCommand: `claude --resume ${String(r.session_id)}`,
    phase: (r.phase as AgentRunInfo['phase']) ?? null,
    planProposalId: (r.plan_proposal_id as number) ?? null,
    proposals: parseJson(r.proposals_json, null),
    mcpToolCalls: (r.mcp_tool_calls as number) ?? 0,
  };
}

type ProposalCounts = { written: number; pending: number; invalid: number; plan: boolean };
