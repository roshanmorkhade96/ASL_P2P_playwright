// The hook's spool record (written by .claude/hooks/agent-events.mjs) and its mapping to an agent_event row.

export interface SpoolRecord {
  v: 1;
  id: string;
  ts: string;
  hook: string;
  session: string;
  agentId: string | null;
  agentType: string | null;
  tool?: string | null;
  toolUseId?: string | null;
  data?: Record<string, unknown>;
}

const HOOKS = new Set([
  'SessionStart',
  'SessionEnd',
  'Stop',
  'SubagentStart',
  'SubagentStop',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
]);

const isStr = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
// An empty string means "not set" (Claude Code sends agent_type "" for a forked subagent).
const optStr = (v: unknown, max = 500) => v === null || v === undefined || v === '' || isStr(v, max);

/** Validate one parsed line. Returns an error message, or null when it is a usable record. */
export function validateRecord(r: unknown): string | null {
  if (!r || typeof r !== 'object') return 'not an object';
  const o = r as Record<string, unknown>;
  if (o.v !== 1) return `unsupported record version ${String(o.v)}`;
  if (!isStr(o.id, 100)) return 'missing id';
  if (!isStr(o.ts, 40) || Number.isNaN(Date.parse(o.ts))) return 'missing or invalid ts';
  if (!isStr(o.hook, 40) || !HOOKS.has(o.hook)) return `unknown hook "${String(o.hook)}"`;
  if (!isStr(o.session, 200)) return 'missing session';
  if (!optStr(o.agentId, 200) || !optStr(o.agentType, 200) || !optStr(o.tool, 200) || !optStr(o.toolUseId, 200))
    return 'invalid agent or tool fields';
  if (o.data !== undefined && (typeof o.data !== 'object' || o.data === null || Array.isArray(o.data)))
    return 'invalid data';
  return null;
}

export interface EventRow {
  event_id: string;
  ts: string;
  session_id: string;
  agent_id: string | null;
  agent_type: string | null;
  hook_event: string;
  tool_name: string | null;
  tool_use_id: string | null;
  event_type: string;
  status: string | null;
  duration_ms: number | null;
  jira_issue_id: string | null;
  input_summary: string | null;
  output_summary: string | null;
  artifact_path: string | null;
  error_message: string | null;
  git_commit_sha: string | null;
  pull_request_url: string | null;
  branch: string | null;
  details_json: string;
}

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
export const FILE_READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
export const AGENT_TOOLS = new Set(['Agent', 'Task']);
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

/** The event type the dashboard shows for a hook record (the brief's vocabulary, plus session_* and turn_ended). */
export function eventTypeOf(r: SpoolRecord): string {
  const d = r.data ?? {};
  const tool = r.tool ?? '';
  switch (r.hook) {
    case 'SessionStart':
      return 'session_started';
    case 'SessionEnd':
      return 'session_ended';
    case 'Stop':
      return 'turn_ended';
    case 'SubagentStart':
      return 'agent_started';
    case 'SubagentStop':
      return 'agent_completed';
    case 'UserPromptSubmit':
      return 'workflow_started';
  }
  const failed = r.hook === 'PostToolUseFailure';
  const pre = r.hook === 'PreToolUse';
  if (AGENT_TOOLS.has(tool)) {
    if (pre) return 'agent_queued';
    if (failed) return d.interrupt === true ? 'agent_cancelled' : 'agent_failed';
    return 'agent_returned';
  }
  if (tool === 'AskUserQuestion') return pre ? 'approval_requested' : failed ? 'approval_failed' : 'approval_completed';
  if (SHELL_TOOLS.has(tool)) {
    const kind = d.kind;
    if (kind === 'playwright-test')
      return pre ? 'test_execution_started' : failed ? 'test_execution_failed' : 'test_execution_completed';
    if (pre) return 'tool_called';
    if (failed) return 'tool_failed';
    if (kind === 'git-commit') return 'code_committed';
    if (kind === 'gh-pr-create') return 'pull_request_created';
    if (kind === 'gh-pr-merge') return 'pull_request_merged';
    if (kind === 'git-push') return 'code_pushed';
    return 'tool_completed';
  }
  if (FILE_WRITE_TOOLS.has(tool) && r.hook === 'PostToolUse') return 'artifact_generated';
  return pre ? 'tool_called' : failed ? 'tool_failed' : 'tool_completed';
}

function summaryOf(r: SpoolRecord): string | null {
  const d = r.data ?? {};
  if (r.hook === 'UserPromptSubmit') return [s(d.command), s(d.jiraKey) ?? s(d.target)].filter(Boolean).join(' ');
  if (AGENT_TOOLS.has(r.tool ?? '') && r.hook === 'PreToolUse')
    return [s(d.subagentType), s(d.description)].filter(Boolean).join(': ');
  if (r.tool === 'AskUserQuestion' && Array.isArray(d.questions))
    return (
      (d.questions as { question?: string }[])
        .map((q) => q.question)
        .filter(Boolean)
        .join(' / ') || null
    );
  if (SHELL_TOOLS.has(r.tool ?? '')) {
    const counts = ['passed', 'failed', 'flaky', 'skipped']
      .filter((k) => typeof d[k] === 'number')
      .map((k) => `${String(d[k])} ${k}`)
      .join(', ');
    return [s(d.kind), counts].filter(Boolean).join(': ');
  }
  return s(d.summary) ?? s(d.path) ?? (s(d.pattern) ? `pattern ${String(d.pattern)}` : null);
}

export function toEventRow(r: SpoolRecord): EventRow {
  const d = r.data ?? {};
  const type = eventTypeOf(r);
  const answers = r.tool === 'AskUserQuestion' && d.answers && typeof d.answers === 'object' ? d.answers : null;
  return {
    event_id: r.id,
    ts: new Date(r.ts).toISOString(),
    session_id: r.session,
    agent_id: r.agentId || null,
    agent_type: r.agentType || null,
    hook_event: r.hook,
    tool_name: r.tool || null,
    tool_use_id: r.toolUseId || null,
    event_type: type,
    status:
      r.hook === 'PostToolUseFailure'
        ? d.interrupt === true
          ? 'cancelled'
          : 'failed'
        : r.hook === 'PreToolUse'
          ? 'started'
          : r.hook === 'PostToolUse'
            ? 'completed'
            : null,
    duration_ms: n(d.durationMs),
    jira_issue_id: s(d.jiraKey),
    input_summary: summaryOf(r),
    output_summary: answers ? JSON.stringify(answers).slice(0, 1000) : null,
    artifact_path: FILE_WRITE_TOOLS.has(r.tool ?? '') ? s(d.path) : null,
    error_message: s(d.error),
    git_commit_sha: s(d.sha),
    pull_request_url: s(d.prUrl),
    branch: s(d.branch),
    details_json: JSON.stringify(d).slice(0, 8000),
  };
}
