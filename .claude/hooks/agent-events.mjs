#!/usr/bin/env node
// Claude Code hook (async, record-only) for the QA Command Center (dashboard/).
//
// Appends one sanitized JSON line per relevant event to .dashboard/events/<UTC date>.jsonl. The dashboard server reads
// those files; this script never talks to it, so a stopped dashboard loses nothing and blocks nothing.
//
// Guarantees:
//  - Never blocks or changes the session: wired with "async": true, prints nothing, always exits 0.
//  - Never records prompt text, file contents, command lines, tool output or typed values. It keeps names, paths,
//    durations, statuses, gate questions and answers, and short summaries; every string goes through redact().
//  - Off switch: QA_DASHBOARD_EVENTS=off in the environment.
//
// Event fields used (Claude Code hooks reference): hook_event_name, session_id, agent_id / agent_type (set when the
// hook fires inside a subagent), tool_name, tool_input, tool_response, tool_use_id, duration_ms, error, is_interrupt,
// prompt, source, reason, agent_transcript_path.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.env.QA_DASHBOARD_ROOT || path.join(import.meta.dirname, '..', '..'));
const SPOOL = process.env.QA_DASHBOARD_SPOOL || path.join(ROOT, '.dashboard', 'events');
const MAX_STDIN = 32 * 1024 * 1024;

/** The gated workflows (.claude/commands/*.md). Other prompts are not recorded at all. */
const WORKFLOW_COMMANDS = new Set([
  'new-requirement',
  'agentic-test',
  'heal-tests',
  'plan-requirement',
  'write-cases',
  'automate-requirement',
]);
/** A dashboard requirement / workflow ID (Requirement Studio): an ID, never prompt text. */
const REQ_ID = /^REQ-\d{4}-\d{3,6}$/;
const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const FILE_READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
const AGENT_TOOLS = new Set(['Agent', 'Task']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

// ---------------------------------------------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------------------------------------------
const SECRET_KEY = /TOKEN|SECRET|PASS|KEY|WEBHOOK|CREDENTIAL|AUTH/i;

function secretValues() {
  const values = new Set();
  const add = (k, v) => {
    const s = String(v ?? '').trim();
    if (SECRET_KEY.test(k) && s.length >= 6) values.add(s);
  };
  for (const [k, v] of Object.entries(process.env)) add(k, v);
  try {
    for (const name of fs.readdirSync(ROOT)) {
      if (!/^\.env(\..+)?$/.test(name) || name === '.env.example') continue;
      for (const line of fs.readFileSync(path.join(ROOT, name), 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (m) add(m[1], m[2].replace(/^(['"])(.*)\1$/, '$2'));
      }
    }
  } catch {
    // no .env: nothing extra to redact
  }
  return [...values].sort((a, b) => b.length - a.length);
}

let SECRETS = null;
export function redact(text) {
  if (typeof text !== 'string') return text;
  SECRETS ??= secretValues();
  let out = text;
  for (const s of SECRETS) out = out.split(s).join('***');
  return out
    .replace(/(authorization:\s*)(basic|bearer|token)\s+\S+/gi, '$1$2 ***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g, '***')
    .replace(/\b(api[_-]?key|token|password|secret)=([^\s&]+)/gi, '$1=***');
}

const clip = (s, n) => {
  if (s === undefined || s === null) return null;
  const t = redact(String(s)).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------
export function repoPath(p) {
  if (typeof p !== 'string' || !p) return null;
  const abs = path.resolve(ROOT, p);
  const rel = path.relative(ROOT, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return `<outside repo>/${path.basename(abs)}`;
  return rel.split(path.sep).join('/');
}

function gitBranch() {
  try {
    const head = fs.readFileSync(path.join(ROOT, '.git', 'HEAD'), 'utf8').trim();
    const m = head.match(/^ref: refs\/heads\/(.+)$/);
    return m ? m[1] : head.slice(0, 12);
  } catch {
    return null;
  }
}

const KEY = /^[A-Z][A-Z0-9]{1,9}-\d+$/;

/** "/new-requirement P2P-12" -> { command, jiraKey, target }. Free text is reduced to a short, redacted label. */
export function parseCommand(name, args) {
  const command = `/${name}`;
  const first =
    String(args ?? '')
      .trim()
      .split(/\s+/)[0] ?? '';
  const out = { command, jiraKey: null, target: null };
  if (REQ_ID.test(first)) out.reqId = first;
  if (name === 'new-requirement' && KEY.test(first)) out.jiraKey = first;
  else if (/^(requirements|tests|test-cases)\/[\w./-]+$/.test(first)) out.target = first;
  else if (name === 'heal-tests' && KEY.test(first))
    out.target = first; // a case ID
  else if (first) out.target = clip(String(args).trim(), 60);
  return out;
}

/** Classify a shell command into the few kinds the dashboard shows. Returns null for everything else. */
export function classifyShell(command) {
  const c = String(command ?? '').trim();
  if (/^git\s+commit\b/.test(c)) return 'git-commit';
  if (/^git\s+push\b/.test(c)) return 'git-push';
  if (/^gh\s+pr\s+create\b/.test(c)) return 'gh-pr-create';
  if (/^gh\s+pr\s+merge\b/.test(c)) return 'gh-pr-merge';
  if (
    /^(npx\s+playwright\s+test|npm\s+(run\s+)?test(:[\w-]+)?|node\s+scripts\/run-by-priority\.mjs)\b/.test(c) &&
    !/--list\b/.test(c)
  )
    return 'playwright-test';
  return null;
}

function shellOutput(response) {
  if (typeof response === 'string') return response;
  if (response && typeof response === 'object')
    return [response.stdout, response.stderr, response.output].filter((x) => typeof x === 'string').join('\n');
  return '';
}

/** Facts from a shell command's output: commit SHA, PR URL, Playwright's summary counts. */
export function shellFacts(kind, output) {
  const out = {};
  const text = String(output ?? '').slice(-20_000);
  if (kind === 'git-commit') out.sha = text.match(/^\[[^\]\s]+(?:\s+\([^)]*\))?\s+([0-9a-f]{7,40})\]/m)?.[1] ?? null;
  if (kind === 'gh-pr-create' || kind === 'gh-pr-merge')
    out.prUrl = text.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/)?.[0] ?? null;
  if (kind === 'playwright-test') {
    for (const m of text.matchAll(/^\s*(\d+)\s+(passed|failed|flaky|skipped|did not run|interrupted)\b/gm))
      out[m[2].replace(/\s+/g, '_')] = Number(m[1]);
  }
  return out;
}

/** Short, non-sensitive description of a Playwright MCP call. Typed text and evaluated code are never kept. */
export function mcpSummary(tool, input = {}) {
  const short = tool.replace(/^mcp__playwright-test__/, '');
  if (short === 'browser_navigate' && typeof input.url === 'string') {
    try {
      const u = new URL(input.url);
      return `${u.origin}${u.pathname}`;
    } catch {
      return clip(input.url.split(/[?#]/)[0], 200);
    }
  }
  if (Array.isArray(input.locations)) return clip(input.locations.join(', '), 200);
  if (typeof input.fileName === 'string') return repoPath(input.fileName);
  if (typeof input.filePath === 'string') return repoPath(input.filePath);
  if (typeof input.element === 'string') return clip(input.element, 100);
  if (typeof input.test === 'string') return clip(input.test, 160);
  return null;
}

/** Token totals from a subagent transcript (JSONL). Messages repeat per content block, so count each id once. */
export function transcriptUsage(file) {
  try {
    if (!file || fs.statSync(file).size > 64 * 1024 * 1024) return null;
    const byId = new Map();
    let model = null;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.includes('"usage"')) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      const msg = rec.message;
      if (!msg?.usage) continue;
      byId.set(msg.id ?? rec.uuid ?? byId.size, msg.usage);
      if (typeof msg.model === 'string') model = msg.model;
    }
    if (!byId.size) return null;
    const sum = (k) => [...byId.values()].reduce((n, u) => n + (Number(u[k]) || 0), 0);
    return {
      input: sum('input_tokens'),
      output: sum('output_tokens'),
      cacheRead: sum('cache_read_input_tokens'),
      cacheCreation: sum('cache_creation_input_tokens'),
      messages: byId.size,
      model,
    };
  } catch {
    return null;
  }
}

/** Numbers the Agent tool reports back, when it reports any (the shape is not documented; keys are checked). */
function agentResponseFacts(resp) {
  if (!resp || typeof resp !== 'object') return {};
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    agentId: typeof resp.agentId === 'string' ? resp.agentId : undefined,
    totalDurationMs: n(resp.totalDurationMs),
    totalTokens: n(resp.totalTokens),
    totalToolUseCount: n(resp.totalToolUseCount),
    usage:
      resp.usage && typeof resp.usage === 'object'
        ? { input: n(resp.usage.input_tokens), output: n(resp.usage.output_tokens) }
        : undefined,
  };
}

/** Gate questions from AskUserQuestion's input. */
function questionsOf(input) {
  const qs = Array.isArray(input?.questions) ? input.questions : [];
  return qs.slice(0, 4).map((q) => ({
    header: clip(q?.header, 40),
    question: clip(q?.question, 400),
    options: (Array.isArray(q?.options) ? q.options : []).slice(0, 8).map((o) => clip(o?.label ?? o, 80)),
    multiSelect: !!q?.multiSelect,
  }));
}

/** The user's answers. The response shape is not documented, so known shapes are read and anything else is labelled. */
export function answersOf(response) {
  if (typeof response === 'string') return { text: clip(response, 400) };
  if (!response || typeof response !== 'object') return null;
  const answers = response.answers ?? response.result?.answers;
  if (answers && typeof answers === 'object' && !Array.isArray(answers)) {
    return Object.fromEntries(
      Object.entries(answers)
        .slice(0, 4)
        .map(([q, a]) => [clip(q, 300), clip(Array.isArray(a) ? a.join(', ') : a, 300)]),
    );
  }
  if (Array.isArray(answers))
    return { answers: clip(answers.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' | '), 400) };
  return { unrecognisedShape: Object.keys(response).slice(0, 10).join(',') };
}

// ---------------------------------------------------------------------------------------------------------------
// Build the record
// ---------------------------------------------------------------------------------------------------------------
export function buildRecord(input, now = new Date()) {
  const hook = input?.hook_event_name;
  if (typeof hook !== 'string' || typeof input.session_id !== 'string') return null;
  const base = {
    v: 1,
    id: crypto.randomUUID(),
    ts: now.toISOString(),
    hook,
    session: input.session_id,
    agentId: typeof input.agent_id === 'string' && input.agent_id ? input.agent_id : null,
    // A forked subagent has no named type: Claude Code sends agent_type "" for it.
    agentType: typeof input.agent_type === 'string' && input.agent_type ? input.agent_type : null,
  };

  switch (hook) {
    case 'SessionStart':
      return { ...base, data: { source: clip(input.source, 20), branch: gitBranch() } };
    case 'SessionEnd':
      return { ...base, data: { reason: clip(input.reason, 40) } };
    case 'Stop':
      return { ...base, data: {} };
    case 'SubagentStart':
      return { ...base, data: {} };
    case 'SubagentStop':
      return { ...base, data: { usage: transcriptUsage(input.agent_transcript_path) } };
    case 'UserPromptSubmit': {
      const m = String(input.prompt ?? '').match(/^\s*\/([a-z][\w-]*)(?:\s+([\s\S]*))?$/);
      if (!m || !WORKFLOW_COMMANDS.has(m[1])) return null; // ordinary prompts are never recorded
      return { ...base, data: { ...parseCommand(m[1], m[2]), via: 'prompt', branch: gitBranch() } };
    }
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return toolRecord(base, hook, input);
    default:
      return null;
  }
}

function toolRecord(base, hook, input) {
  const tool = typeof input.tool_name === 'string' ? input.tool_name : null;
  if (!tool) return null;
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const rec = { ...base, tool, toolUseId: typeof input.tool_use_id === 'string' ? input.tool_use_id : null };
  const durationMs = typeof input.duration_ms === 'number' ? Math.round(input.duration_ms) : null;
  const failure =
    hook === 'PostToolUseFailure'
      ? { error: clip(String(input.error ?? '').split('\n')[0], 300), interrupt: input.is_interrupt === true }
      : {};
  const post = hook !== 'PreToolUse';

  if (tool === 'Skill') {
    const name = String(ti.skill ?? '').replace(/^.*:/, '');
    if (!WORKFLOW_COMMANDS.has(name) || hook !== 'PreToolUse') return null;
    return {
      ...rec,
      hook: 'UserPromptSubmit',
      data: { ...parseCommand(name, ti.args), via: 'skill', branch: gitBranch() },
    };
  }
  if (AGENT_TOOLS.has(tool)) {
    if (!post)
      return {
        ...rec,
        data: {
          subagentType: clip(ti.subagent_type ?? 'general-purpose', 80),
          description: clip(ti.description, 160),
          background: ti.run_in_background === true,
        },
      };
    return {
      ...rec,
      data: { durationMs, ...failure, ...(hook === 'PostToolUse' ? agentResponseFacts(input.tool_response) : {}) },
    };
  }
  if (FILE_WRITE_TOOLS.has(tool)) {
    return { ...rec, data: { path: repoPath(ti.file_path ?? ti.notebook_path), durationMs, ...failure } };
  }
  if (FILE_READ_TOOLS.has(tool)) {
    if (!base.agentId || !post) return null; // only what subagents inspect, once per call
    return {
      ...rec,
      data: {
        path: repoPath(ti.file_path ?? ti.path ?? '.'),
        pattern: tool === 'Read' ? null : clip(ti.pattern, 80),
        durationMs,
        ...failure,
      },
    };
  }
  if (tool === 'AskUserQuestion') {
    if (!post) return { ...rec, data: { questions: questionsOf(ti) } };
    return {
      ...rec,
      data: { durationMs, ...failure, answers: hook === 'PostToolUse' ? answersOf(input.tool_response) : null },
    };
  }
  if (SHELL_TOOLS.has(tool)) {
    const kind = classifyShell(ti.command);
    if (!kind) return null;
    if (!post) return { ...rec, data: { kind } };
    const output = hook === 'PostToolUse' ? shellOutput(input.tool_response) : String(input.error ?? '');
    return { ...rec, data: { kind, durationMs, ...failure, ...shellFacts(kind, output) } };
  }
  if (tool.startsWith('mcp__playwright-test__')) {
    return { ...rec, data: { summary: mcpSummary(tool, ti), durationMs, ...failure } };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Main: read stdin, append one line, exit 0 whatever happens.
// ---------------------------------------------------------------------------------------------------------------
async function main() {
  if (String(process.env.QA_DASHBOARD_EVENTS ?? '').toLowerCase() === 'off') return;
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_STDIN) return; // too large to be worth parsing (e.g. a huge tool output); skip
    chunks.push(chunk);
  }
  const record = buildRecord(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  if (!record) return;
  fs.mkdirSync(SPOOL, { recursive: true });
  fs.appendFileSync(path.join(SPOOL, `${record.ts.slice(0, 10)}.jsonl`), `${JSON.stringify(record)}\n`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  main()
    .catch((err) => {
      // Recording is best-effort: never disturb the session. Leave a trace (message only) for the dashboard.
      try {
        fs.mkdirSync(SPOOL, { recursive: true });
        fs.appendFileSync(
          path.join(SPOOL, 'hook-errors.log'),
          `${new Date().toISOString()} ${redact(String(err?.message ?? err))
            .split('\n')[0]
            .slice(0, 300)}\n`,
        );
      } catch {
        // nothing else to do
      }
    })
    .finally(() => process.exit(0));
}
