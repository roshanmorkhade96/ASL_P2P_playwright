// Read models for the agent pages. Time-dependent staleness ("no events for N hours") is applied here, at read time,
// so the stored projection stays a pure function of the events.
import fs from 'node:fs';
import path from 'node:path';
import {
  MONITORED_AGENTS,
  type AgentCard,
  type AgentExecution,
  type AgentExecutionDetail,
  type AgentMetrics,
  type ApprovalRecord,
  type ArtifactInfo,
  type CollectorStatus,
  type ExecutionStatus,
  type StageCheck,
  type TimelineEvent,
  type ToolCall,
  type WorkflowDetail,
  type WorkflowStatus,
  type WorkflowSummary,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

/** A running execution with no event for this long is shown as unknown (its end was not recorded). */
export const EXECUTION_STALE_MS = 2 * 3600_000;
export const WORKFLOW_STALE_MS = 12 * 3600_000;

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

function execFromRow(r: Row, lastEventAt: string | null, now: number): AgentExecution {
  let status = r.status as ExecutionStatus;
  let reason = str(r.status_reason);
  if (
    (status === 'running' || status === 'queued') &&
    lastEventAt &&
    now - Date.parse(lastEventAt) > EXECUTION_STALE_MS
  ) {
    status = 'unknown';
    reason = `no event since ${lastEventAt}`;
  }
  return {
    executionId: r.execution_id as string,
    agentId: str(r.agent_id),
    agentName: r.agent_name as string,
    workflowId: str(r.workflow_id),
    sessionId: str(r.session_id),
    status,
    statusReason: reason,
    taskSummary: str(r.task_summary),
    startedAt: str(r.started_at),
    endedAt: str(r.ended_at),
    durationMs: num(r.duration_ms),
    toolCalls: (r.tool_calls as number) ?? 0,
    toolFailures: (r.tool_failures as number) ?? 0,
    retries: (r.retries as number) ?? 0,
    inputTokens: num(r.input_tokens),
    outputTokens: num(r.output_tokens),
    cacheReadTokens: num(r.cache_read_tokens),
    cacheCreationTokens: num(r.cache_creation_tokens),
    model: str(r.model),
    lastError: str(r.last_error),
    jiraIssueId: str(r.jira_issue_id),
  };
}

const EXEC_SELECT = `
  SELECT e.*, w.jira_issue_id,
    (SELECT MAX(ts) FROM agent_event ev WHERE ev.execution_id = e.execution_id) AS last_event_at
  FROM agent_execution e LEFT JOIN workflow w ON w.workflow_id = e.workflow_id`;

export interface ExecutionFilters {
  agent?: string;
  status?: string;
  workflowId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export function listExecutions(db: Db, f: ExecutionFilters = {}, now = Date.now()): AgentExecution[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, value: string) => {
    where.push(clause);
    args.push(value);
  };
  if (f.agent) add('e.agent_name = ?', f.agent);
  if (f.workflowId) add('e.workflow_id = ?', f.workflowId);
  if (f.from) add('e.started_at >= ?', f.from);
  if (f.to) add('e.started_at <= ?', f.to);
  const rows = db
    .prepare(`${EXEC_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.started_at DESC LIMIT ?`)
    .all(...args, f.limit ?? 200) as Row[];
  const list = rows.map((r) => execFromRow(r, str(r.last_event_at), now));
  return f.status ? list.filter((e) => e.status === f.status) : list;
}

export function toolCalls(db: Db, where: string, arg: string): ToolCall[] {
  return (
    db.prepare(`SELECT * FROM tool_execution WHERE ${where} ORDER BY COALESCE(started_at, ended_at)`).all(arg) as Row[]
  ).map((t) => ({
    toolExecutionId: t.tool_execution_id as string,
    executionId: str(t.execution_id),
    toolName: t.tool_name as string,
    status: t.status as ToolCall['status'],
    startedAt: str(t.started_at),
    endedAt: str(t.ended_at),
    durationMs: num(t.duration_ms),
    inputSummary: str(t.input_summary),
    errorMessage: str(t.error_message),
  }));
}

export type GitStates = (paths: string[]) => Promise<Map<string, ArtifactInfo['gitState']>>;

async function artifacts(db: Db, where: string, arg: string, gitStates: GitStates): Promise<ArtifactInfo[]> {
  const rows = db.prepare(`SELECT * FROM artifact WHERE ${where} ORDER BY observed_at`).all(arg) as Row[];
  const states = await gitStates(rows.map((r) => r.path as string));
  return rows.map((r) => ({
    path: r.path as string,
    kind: (r.kind as string) ?? 'other',
    toolName: str(r.tool_name),
    executionId: str(r.execution_id),
    workflowId: str(r.workflow_id),
    observedAt: r.observed_at as string,
    gitState: states.get(r.path as string) ?? 'unknown',
  }));
}

export async function executionDetail(
  db: Db,
  id: string,
  gitStates: GitStates,
  now = Date.now(),
): Promise<AgentExecutionDetail | null> {
  const r = db.prepare(`${EXEC_SELECT} WHERE e.execution_id = ?`).get(id) as Row | undefined;
  if (!r) return null;
  const tools = toolCalls(db, 'execution_id = ?', id);
  return {
    ...execFromRow(r, str(r.last_event_at), now),
    tools,
    artifacts: await artifacts(db, 'execution_id = ?', id, gitStates),
    pagesVisited: [
      ...new Set(
        tools.filter((t) => t.toolName.endsWith('__browser_navigate') && t.inputSummary).map((t) => t.inputSummary!),
      ),
    ],
    filesRead: [
      ...new Set(
        tools.filter((t) => /^(Read|Glob|Grep)$/.test(t.toolName) && t.inputSummary).map((t) => t.inputSummary!),
      ),
    ],
  };
}

export function agentCards(db: Db, now = Date.now()): AgentCard[] {
  const all = listExecutions(db, { limit: 5000 }, now);
  const known = new Set<string>(MONITORED_AGENTS.map((a) => a.name));
  const extra = [...new Set(all.map((e) => e.agentName).filter((n) => !known.has(n)))].map((name) => ({
    name,
    label: name,
    role: 'Other subagent (not one of the framework agents)',
  }));
  return [...MONITORED_AGENTS, ...extra].map((a) => {
    const mine = all.filter((e) => e.agentName === a.name);
    const current = mine.find((e) => e.status === 'running' || e.status === 'queued') ?? null;
    const last = mine.find((e) => e !== current) ?? null;
    const done = mine.filter((e) => e.durationMs !== null && e.status === 'completed');
    const count = (s: ExecutionStatus) => mine.filter((e) => e.status === s).length;
    return {
      name: a.name,
      label: a.label,
      role: a.role,
      status: !mine.length
        ? 'not_observed'
        : current
          ? (current.status as 'running' | 'queued')
          : last?.status === 'unknown'
            ? 'unknown'
            : 'idle',
      current,
      last,
      totals: {
        runs: mine.length,
        completed: count('completed'),
        failed: count('failed'),
        cancelled: count('cancelled'),
        unknown: count('unknown'),
        avgDurationMs: done.length ? Math.round(done.reduce((n, e) => n + (e.durationMs ?? 0), 0) / done.length) : null,
      },
    };
  });
}

function wfFromRow(r: Row, now: number): WorkflowSummary {
  let status = r.status as WorkflowStatus;
  let reason = str(r.status_reason);
  const last = str(r.last_event_at);
  if (status !== 'ended' && last && now - Date.parse(last) > WORKFLOW_STALE_MS) {
    status = 'unknown';
    reason = `no event since ${last}`;
  }
  return {
    workflowId: r.workflow_id as string,
    sessionId: str(r.session_id),
    command: str(r.command),
    jiraIssueId: str(r.jira_issue_id),
    branch: str(r.branch),
    status,
    statusReason: reason,
    currentStage: str(r.current_stage),
    startedAt: str(r.started_at),
    endedAt: str(r.ended_at),
    lastEventAt: last,
    agents: str(r.agents)?.split(',').filter(Boolean) ?? [],
    executions: (r.executions as number) ?? 0,
    approvalsPending: (r.pending as number) ?? 0,
  };
}

const WF_SELECT = `
  SELECT w.*,
    (SELECT MAX(ts) FROM agent_event ev WHERE ev.workflow_id = w.workflow_id) AS last_event_at,
    (SELECT GROUP_CONCAT(DISTINCT agent_name) FROM agent_execution e WHERE e.workflow_id = w.workflow_id) AS agents,
    (SELECT COUNT(*) FROM agent_execution e WHERE e.workflow_id = w.workflow_id) AS executions,
    (SELECT COUNT(*) FROM approval a WHERE a.workflow_id = w.workflow_id AND a.decided_at IS NULL) AS pending
  FROM workflow w`;

export interface WorkflowFilters {
  jira?: string;
  agent?: string;
  status?: string;
  branch?: string;
  executionId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export function listWorkflows(db: Db, f: WorkflowFilters = {}, now = Date.now()): WorkflowSummary[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, value: string) => {
    where.push(clause);
    args.push(value);
  };
  if (f.jira) add('w.jira_issue_id = ?', f.jira);
  if (f.branch) add('w.branch = ?', f.branch);
  if (f.from) add('w.started_at >= ?', f.from);
  if (f.to) add('w.started_at <= ?', f.to);
  if (f.agent)
    add('EXISTS (SELECT 1 FROM agent_execution e WHERE e.workflow_id = w.workflow_id AND e.agent_name = ?)', f.agent);
  if (f.executionId)
    add(
      'EXISTS (SELECT 1 FROM agent_execution e WHERE e.workflow_id = w.workflow_id AND e.execution_id = ?)',
      f.executionId,
    );
  const rows = db
    .prepare(`${WF_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY w.started_at DESC LIMIT ?`)
    .all(...args, f.limit ?? 200) as Row[];
  const list = rows.map((r) => wfFromRow(r, now));
  return f.status ? list.filter((w) => w.status === f.status) : list;
}

function approvalsOf(db: Db, workflowId: string): ApprovalRecord[] {
  return (
    db.prepare('SELECT * FROM approval WHERE workflow_id = ? ORDER BY requested_at').all(workflowId) as Row[]
  ).map((a) => ({
    approvalId: a.approval_id as number,
    workflowId: str(a.workflow_id),
    gate: str(a.gate),
    header: str(a.header),
    question: str(a.question),
    options: (() => {
      try {
        return JSON.parse(str(a.options_json) ?? '[]') as string[];
      } catch {
        return [];
      }
    })(),
    decision: str(a.decision),
    actor: str(a.actor),
    requestedAt: str(a.requested_at),
    decidedAt: str(a.decided_at),
  }));
}

/** The expected lifecycle (brief, section 7) and, per step, whether an event for it was recorded. */
function stagesOf(
  w: WorkflowSummary,
  timeline: TimelineEvent[],
  execs: AgentExecution[],
  approvals: ApprovalRecord[],
): StageCheck[] {
  const firstEvent = (pred: (e: TimelineEvent) => boolean) => timeline.find(pred) ?? null;
  const exec = (name: string) =>
    execs.filter((e) => e.agentName === name).sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? ''))[0];
  const agentStage = (stage: string, name: string): StageCheck => {
    const e = exec(name);
    return {
      stage,
      observed: !!e,
      at: e?.startedAt ?? null,
      detail: e ? `${e.status}${e.taskSummary ? ` · ${e.taskSummary}` : ''}` : null,
    };
  };
  const decided = approvals.filter((a) => a.decidedAt);
  const commit = firstEvent((e) => e.eventType === 'code_committed');
  const pr = firstEvent((e) => e.eventType === 'pull_request_created');
  const run = firstEvent((e) => e.eventType.startsWith('test_execution_') && e.eventType !== 'test_execution_started');
  return [
    {
      stage: 'Jira story / requirement',
      observed: !!(w.jiraIssueId || w.command),
      at: w.command ? w.startedAt : null,
      detail: w.jiraIssueId ?? (w.command ? `${w.command} (no Jira key)` : null),
    },
    agentStage('Test case writer', 'test-case-writer'),
    agentStage('Planner', 'playwright-test-planner'),
    agentStage('Generator', 'playwright-test-generator'),
    agentStage('Healer', 'playwright-test-healer'),
    {
      stage: 'Human review (gates)',
      observed: decided.length > 0,
      at: decided[0]?.decidedAt ?? null,
      detail: decided.length
        ? decided.map((a) => `${a.gate ?? a.header ?? 'question'}: ${a.decision ?? '?'}`).join(' · ')
        : null,
    },
    { stage: 'Git commit', observed: !!commit, at: commit?.ts ?? null, detail: commit?.gitCommitSha ?? null },
    { stage: 'Pull request', observed: !!pr, at: pr?.ts ?? null, detail: pr?.pullRequestUrl ?? null },
    {
      stage: 'GitHub Actions',
      observed: false,
      at: null,
      detail: 'not linked yet (needs the GitHub integration, phase 5)',
    },
    { stage: 'Playwright execution', observed: !!run, at: run?.ts ?? null, detail: run?.summary ?? null },
    { stage: 'Reports', observed: false, at: null, detail: 'not linked yet (result ingestion, phase 4)' },
  ];
}

export function timelineOf(db: Db, workflowId: string): TimelineEvent[] {
  return (
    db
      .prepare(
        `SELECT ev.*, e.agent_name AS exec_agent FROM agent_event ev
         LEFT JOIN agent_execution e ON e.execution_id = ev.execution_id
         WHERE ev.workflow_id = ? ORDER BY ev.ts, ev.seq LIMIT 5000`,
      )
      .all(workflowId) as Row[]
  ).map((e) => ({
    seq: e.seq as number,
    eventId: e.event_id as string,
    ts: e.ts as string,
    eventType: e.event_type as string,
    agentName: str(e.exec_agent) ?? str(e.agent_type),
    executionId: str(e.execution_id),
    toolName: str(e.tool_name),
    status: str(e.status),
    durationMs: num(e.duration_ms),
    summary: str(e.input_summary),
    artifactPath: str(e.artifact_path),
    errorMessage: str(e.error_message),
    gitCommitSha: str(e.git_commit_sha),
    pullRequestUrl: str(e.pull_request_url),
  }));
}

export async function workflowDetail(
  db: Db,
  id: string,
  gitStates: GitStates,
  now = Date.now(),
): Promise<WorkflowDetail | null> {
  const r = db.prepare(`${WF_SELECT} WHERE w.workflow_id = ?`).get(id) as Row | undefined;
  if (!r) return null;
  const workflow = wfFromRow(r, now);
  const executions = listExecutions(db, { workflowId: id, limit: 1000 }, now).reverse();
  const approvals = approvalsOf(db, id);
  const timeline = timelineOf(db, id);
  return {
    workflow,
    stages: stagesOf(workflow, timeline, executions, approvals),
    executions,
    approvals,
    artifacts: await artifacts(db, 'workflow_id = ?', id, gitStates),
    timeline,
  };
}

export function agentMetrics(db: Db, now = Date.now()): AgentMetrics | null {
  const total = (db.prepare('SELECT COUNT(*) AS n FROM agent_event').get() as { n: number }).n;
  if (!total) return null;
  const wfs = listWorkflows(db, { limit: 100000 }, now);
  const execs = listExecutions(db, { limit: 100000 }, now);
  const finished = execs.filter((e) => ['completed', 'failed', 'cancelled'].includes(e.status));
  const durations = execs.filter((e) => e.status === 'completed' && e.durationMs !== null).map((e) => e.durationMs!);
  return {
    workflows: wfs.length,
    workflowsRunning: wfs.filter((w) => w.status === 'running' || w.status === 'waiting_approval').length,
    workflowsEnded: wfs.filter((w) => w.status === 'ended').length,
    executions: execs.length,
    executionsCompleted: execs.filter((e) => e.status === 'completed').length,
    executionsFailed: execs.filter((e) => e.status === 'failed').length,
    running: execs.filter((e) => e.status === 'running').length,
    pendingApprovals: wfs
      .filter((w) => w.status !== 'ended' && w.status !== 'unknown')
      .reduce((n, w) => n + w.approvalsPending, 0),
    avgExecutionMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    successRate: finished.length
      ? Math.round((execs.filter((e) => e.status === 'completed').length / finished.length) * 1000) / 10
      : null,
  };
}

export function collectorStatus(
  db: Db,
  root: string,
  spoolDir: string,
  lastIngestAt: string | null,
  lastError: string | null,
): CollectorStatus {
  let hookInstalled = false;
  try {
    hookInstalled = fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8').includes('agent-events.mjs');
  } catch {
    hookInstalled = false;
  }
  const files = fs.existsSync(spoolDir) ? fs.readdirSync(spoolDir).filter((f) => f.endsWith('.jsonl')).length : 0;
  const stats = db.prepare('SELECT COUNT(*) AS n, MAX(ts) AS last FROM agent_event').get() as {
    n: number;
    last: string | null;
  };
  const errors = db.prepare('SELECT COUNT(*) AS n FROM ingest_error').get() as { n: number };
  const lastErr = db.prepare('SELECT file, error FROM ingest_error ORDER BY error_id DESC LIMIT 1').get() as
    { file: string; error: string } | undefined;
  return {
    hookInstalled,
    spoolDir: path.relative(root, spoolDir).split(path.sep).join('/'),
    spoolFiles: files,
    totalEvents: stats.n,
    lastEventAt: stats.last,
    lastIngestAt,
    ingestErrors: errors.n,
    lastIngestError: lastError ?? (lastErr ? `${lastErr.file}: ${lastErr.error}` : null),
  };
}
