// Builds workflows, agent executions, tool calls, artifacts and approvals from the recorded events of one session.
// The projection is rebuilt from scratch on every ingest for that session, ordered by (ts, seq): a late or out-of-order
// event simply lands in its place, and the result is always what the events say, nothing more.
import type { Db } from '../db/index.ts';
import { AGENT_TOOLS, FILE_READ_TOOLS } from './records.ts';

interface EventDbRow {
  seq: number;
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
  artifact_path: string | null;
  error_message: string | null;
  branch: string | null;
  details_json: string | null;
}

interface Wf {
  id: string;
  command: string | null;
  via: string | null;
  jira: string | null;
  /** Requirement Studio workflow ID (REQ-<year>-<nnn>) named by /plan-requirement or /write-cases. */
  reqId: string | null;
  branch: string | null;
  status: string;
  reason: string | null;
  stage: string | null;
  startedAt: string;
  endedAt: string | null;
  executions: number;
  updatedAt: string;
}

interface Ex {
  id: string;
  agentId: string | null;
  toolUseId: string | null;
  background: boolean;
  workflowId: string | null;
  agentName: string;
  status: string;
  reason: string | null;
  task: string | null;
  queuedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  toolCalls: number;
  toolFailures: number;
  retries: number;
  failedTools: Set<string>;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheRead: number | null;
  cacheCreation: number | null;
  model: string | null;
  lastError: string | null;
}

interface Tool {
  id: string;
  executionId: string | null;
  workflowId: string | null;
  toolName: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  inputSummary: string | null;
  error: string | null;
}

export const AGENT_LABEL: Record<string, string> = {
  'test-case-writer': 'Test case writer',
  'playwright-test-planner': 'Planner',
  'playwright-test-generator': 'Generator',
  'playwright-test-healer': 'Healer',
};

/** Which gate of .claude/workflow/gated-automation.md a question belongs to, from its wording. */
export function gateOf(question: string | null, options: string[]): string | null {
  const q = question ?? '';
  if (/approve these test cases/i.test(q)) return 'Gate 1 · cases';
  if (/approve this automation plan/i.test(q)) return 'Gate 2 · plan';
  if (/accept these code changes/i.test(q)) return 'Gate 3 · code';
  if (options.some((o) => /^apply$/i.test(o)) && options.some((o) => /^skip$/i.test(o))) return 'Gate 4 · fix';
  if (/open a pull request|commit, push/i.test(q)) return 'Gate 5 · PR';
  if (/merge it into main/i.test(q)) return 'Gate 6 · merge';
  return null;
}

export function artifactKind(p: string): string {
  if (/^tests\/.*\.spec\.ts$/.test(p)) return 'spec';
  if (p.startsWith('src/pages/')) return 'page-object';
  if (p.startsWith('src/fixtures/')) return 'fixture';
  if (p.startsWith('src/data/')) return 'test-data';
  if (p.startsWith('src/flows/')) return 'flow';
  if (p.startsWith('test-cases/')) return 'test-case';
  if (p.startsWith('requirements/')) return 'requirement';
  if (p.startsWith('specs/') || p.endsWith('plan.md')) return 'plan';
  return 'other';
}

const ms = (a: string | null, b: string | null) => (a && b ? Math.max(0, Date.parse(b) - Date.parse(a)) : null);
const parse = (j: string | null): Record<string, unknown> => {
  try {
    return j ? (JSON.parse(j) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Events that make a session worth a workflow row even without a slash command. */
const MEANINGFUL = /^(agent_|approval_|artifact_|test_execution_|code_|pull_request_|tool_)/;

export function rebuildSession(db: Db, sessionId: string): void {
  const events = db
    .prepare('SELECT * FROM agent_event WHERE session_id = ? ORDER BY ts, seq')
    .all(sessionId) as unknown as EventDbRow[];

  const workflows: Wf[] = [];
  const executions = new Map<string, Ex>();
  const byAgent = new Map<string, Ex>();
  const byToolUse = new Map<string, Ex>();
  const queued: Ex[] = [];
  const tools = new Map<string, Tool>();
  const artifacts = new Map<
    string,
    { path: string; tool: string | null; exec: string | null; wf: string | null; at: string }
  >();
  const approvals: {
    wf: string | null;
    key: string;
    gate: string | null;
    header: string | null;
    question: string | null;
    options: string[];
    decision: string | null;
    actor: string | null;
    requestedAt: string | null;
    decidedAt: string | null;
  }[] = [];
  const assign: { seq: number; wf: string | null; ex: string | null }[] = [];
  let wf: Wf | null = null;

  const newWf = (id: string, at: string, cmd: Record<string, unknown> | null): Wf => {
    const w: Wf = {
      id,
      command: cmd ? (cmd.command as string) : null,
      via: cmd ? ((cmd.via as string) ?? null) : null,
      jira: cmd ? ((cmd.jiraKey as string) ?? null) : null,
      reqId: cmd && typeof cmd.reqId === 'string' && /^REQ-\d{4}-\d{3,6}$/.test(cmd.reqId) ? cmd.reqId : null,
      branch: cmd ? ((cmd.branch as string) ?? null) : null,
      status: 'running',
      reason: null,
      stage: cmd ? 'Started' : null,
      startedAt: at,
      endedAt: null,
      executions: 0,
      updatedAt: at,
    };
    workflows.push(w);
    return w;
  };

  const newEx = (id: string, agentName: string, at: string, status: string): Ex => {
    const e: Ex = {
      id,
      agentId: null,
      toolUseId: null,
      background: false,
      workflowId: wf?.id ?? null,
      agentName,
      status,
      reason: null,
      task: null,
      queuedAt: status === 'queued' ? at : null,
      startedAt: status === 'running' ? at : null,
      endedAt: null,
      toolCalls: 0,
      toolFailures: 0,
      retries: 0,
      failedTools: new Set(),
      inputTokens: null,
      outputTokens: null,
      cacheRead: null,
      cacheCreation: null,
      model: null,
      lastError: null,
    };
    executions.set(id, e);
    if (wf) wf.executions++;
    return e;
  };

  /** The subagent an event fired in; created on first sight if its SubagentStart was not recorded. */
  const execFor = (ev: EventDbRow): Ex | null => {
    if (!ev.agent_id) return null;
    let e = byAgent.get(ev.agent_id);
    if (!e) {
      e = newEx(`ex-${ev.agent_id}`, ev.agent_type ?? 'unknown', ev.ts, 'running');
      e.agentId = ev.agent_id;
      e.reason = 'start event not recorded';
      byAgent.set(ev.agent_id, e);
    }
    return e;
  };

  const finish = (e: Ex, status: string, at: string, reason: string | null) => {
    if (e.status === 'completed' || e.status === 'failed' || e.status === 'cancelled') return;
    e.status = status;
    e.endedAt = at;
    e.reason = reason;
    e.startedAt ??= e.queuedAt;
  };

  for (const ev of events) {
    const d = parse(ev.details_json);

    // --- which workflow ---------------------------------------------------------------------------------------
    if (ev.event_type === 'workflow_started') {
      const sameCommandJustStarted =
        wf &&
        wf.command === d.command &&
        wf.executions === 0 &&
        d.via === 'skill' &&
        Date.parse(ev.ts) - Date.parse(wf.startedAt) < 120_000;
      if (!sameCommandJustStarted) {
        if (wf && wf.status !== 'ended') {
          wf.status = 'ended';
          wf.reason = 'the next command started';
          wf.endedAt = ev.ts;
        }
        wf = newWf(`wf-${ev.event_id}`, ev.ts, d);
      }
    } else if (!wf && MEANINGFUL.test(ev.event_type)) {
      wf = newWf(`session-${sessionId}`, ev.ts, null);
    }
    if (wf) {
      wf.updatedAt = ev.ts;
      if (!wf.branch && ev.branch) wf.branch = ev.branch;
    }

    let ex: Ex | null = null;
    const tool = ev.tool_name ?? '';

    // --- agents -----------------------------------------------------------------------------------------------
    if (ev.event_type === 'agent_queued') {
      ex = newEx(
        `ex-q-${ev.tool_use_id ?? ev.event_id}`,
        (d.subagentType as string) ?? 'general-purpose',
        ev.ts,
        'queued',
      );
      ex.toolUseId = ev.tool_use_id;
      ex.task = (d.description as string) ?? null;
      ex.background = d.background === true;
      if (ev.tool_use_id) byToolUse.set(ev.tool_use_id, ex);
      queued.push(ex);
      if (wf) wf.stage = `${AGENT_LABEL[ex.agentName] ?? ex.agentName} queued`;
    } else if (ev.event_type === 'agent_started' && ev.agent_id) {
      ex = byAgent.get(ev.agent_id) ?? null;
      if (ex) {
        if (ex.status !== 'running') {
          ex.status = 'running'; // resumed
          ex.endedAt = null;
          ex.reason = 'resumed';
        }
      } else {
        // A forked subagent starts with no type; it matches the Agent call launched as "fork".
        const name = ev.agent_type ?? 'fork';
        const i = queued.findIndex((q) => q.agentName === name);
        ex = i >= 0 ? queued.splice(i, 1)[0] : newEx(`ex-${ev.agent_id}`, ev.agent_type ?? 'unknown', ev.ts, 'running');
        ex.agentId = ev.agent_id;
        ex.status = 'running';
        ex.startedAt = ev.ts;
        byAgent.set(ev.agent_id, ex);
      }
      if (wf) wf.stage = `${AGENT_LABEL[ex.agentName] ?? ex.agentName} running`;
    } else if (ev.event_type === 'agent_completed' && ev.agent_id) {
      ex = execFor(ev)!;
      finish(ex, 'completed', ev.ts, null);
      const u = d.usage as Record<string, unknown> | null | undefined;
      if (u && typeof u === 'object') {
        ex.inputTokens = (u.input as number) ?? null;
        ex.outputTokens = (u.output as number) ?? null;
        ex.cacheRead = (u.cacheRead as number) ?? null;
        ex.cacheCreation = (u.cacheCreation as number) ?? null;
        ex.model = (u.model as string) ?? null;
      }
      if (wf) wf.stage = `${AGENT_LABEL[ex.agentName] ?? ex.agentName} finished`;
    } else if (AGENT_TOOLS.has(tool) && ev.hook_event !== 'PreToolUse') {
      ex = (ev.tool_use_id && byToolUse.get(ev.tool_use_id)) || null;
      if (ex && ev.event_type === 'agent_returned' && ex.background) {
        // A background agent's tool call returns at launch; its end comes from SubagentStop.
      } else if (ex) {
        if (ev.event_type === 'agent_returned') finish(ex, 'completed', ev.ts, 'Agent tool returned (no stop event)');
        else {
          finish(ex, ev.event_type === 'agent_cancelled' ? 'cancelled' : 'failed', ev.ts, null);
          ex.lastError = ev.error_message;
        }
        const qi = queued.indexOf(ex);
        if (qi >= 0) queued.splice(qi, 1);
      }
    }

    // --- tools (subagent or main thread) ----------------------------------------------------------------------
    const isToolEvent =
      ev.hook_event === 'PreToolUse' || ev.hook_event === 'PostToolUse' || ev.hook_event === 'PostToolUseFailure';
    if (isToolEvent && !AGENT_TOOLS.has(tool)) {
      ex = execFor(ev);
      const key = ev.tool_use_id ?? ev.event_id;
      let t = tools.get(key);
      const isCallStart = ev.hook_event === 'PreToolUse' || !t;
      if (isCallStart && ex) {
        if (ex.failedTools.has(tool)) {
          ex.retries++;
          ex.failedTools.delete(tool);
        }
      }
      if (!t) {
        t = {
          id: key,
          executionId: ex?.id ?? null,
          workflowId: wf?.id ?? null,
          toolName: tool,
          status: 'started',
          startedAt: ev.hook_event === 'PreToolUse' ? ev.ts : null,
          endedAt: null,
          durationMs: null,
          inputSummary: ev.input_summary,
          error: null,
        };
        tools.set(key, t);
      }
      if (ev.hook_event !== 'PreToolUse') {
        t.status = ev.hook_event === 'PostToolUseFailure' ? 'failed' : 'completed';
        t.endedAt = ev.ts;
        t.durationMs = ev.duration_ms ?? ms(t.startedAt, ev.ts);
        t.startedAt ??= t.durationMs !== null ? new Date(Date.parse(ev.ts) - t.durationMs).toISOString() : null;
        t.inputSummary ??= ev.input_summary;
        t.error = ev.error_message;
        if (ex) {
          ex.toolCalls++;
          if (t.status === 'failed') {
            ex.toolFailures++;
            ex.lastError = ev.error_message;
            ex.failedTools.add(tool);
          }
        }
      }
      if (ev.event_type === 'artifact_generated' && ev.artifact_path) {
        artifacts.set(`${wf?.id ?? ''}|${ev.artifact_path}`, {
          path: ev.artifact_path,
          tool,
          exec: ex?.id ?? null,
          wf: wf?.id ?? null,
          at: ev.ts,
        });
      }
      if (wf && ev.event_type === 'test_execution_started') wf.stage = 'Playwright run';
      if (wf && ev.event_type === 'code_committed') wf.stage = 'Committed';
      if (wf && ev.event_type === 'pull_request_created') wf.stage = 'Pull request opened';
      if (wf && ev.event_type === 'pull_request_merged') wf.stage = 'Pull request merged';
    }

    // --- approvals (main thread asks the person) -----------------------------------------------------------------
    if (tool === 'AskUserQuestion') {
      const key = ev.tool_use_id ?? '';
      if (ev.event_type === 'approval_requested') {
        const qs = Array.isArray(d.questions)
          ? (d.questions as { header?: string; question?: string; options?: string[] }[])
          : [];
        for (const [i, q] of qs.entries()) {
          approvals.push({
            wf: wf?.id ?? null,
            key: `${key || ev.event_id}#${i}`,
            gate: gateOf(q.question ?? null, q.options ?? []),
            header: q.header ?? null,
            question: q.question ?? null,
            options: q.options ?? [],
            decision: null,
            actor: null,
            requestedAt: ev.ts,
            decidedAt: null,
          });
        }
        if (wf) {
          wf.status = 'waiting_approval';
          wf.stage = approvals.at(-1)?.gate ?? 'Question to the user';
        }
      } else {
        // Close the matching requests (by tool_use_id; otherwise the oldest still-open ones).
        const open = approvals.filter((a) => a.decidedAt === null && (key ? a.key.startsWith(`${key}#`) : true));
        const answers = parse(ev.details_json).answers as Record<string, string> | null | undefined;
        for (const a of key ? open : open.slice(0, 1)) {
          a.decidedAt = ev.ts;
          if (ev.event_type === 'approval_failed') {
            a.decision = `(no answer: ${ev.error_message ?? 'question failed'})`;
          } else {
            const byQuestion = answers && a.question ? answers[a.question] : undefined;
            a.decision =
              byQuestion ??
              (answers
                ? Object.values(answers)
                    .filter((v) => typeof v === 'string')
                    .join(' | ') || null
                : null) ??
              '(answered; response not recognised)';
            a.actor = 'user in the Claude Code session';
          }
        }
        if (wf && wf.status === 'waiting_approval' && !approvals.some((a) => a.wf === wf!.id && a.decidedAt === null))
          wf.status = 'running';
      }
    }

    // --- session/turn state -------------------------------------------------------------------------------------
    if (ev.event_type === 'turn_ended' && wf && wf.status === 'running') wf.status = 'waiting_user';
    else if (ev.event_type === 'session_ended') {
      for (const e of executions.values())
        if (e.status === 'running' || e.status === 'queued')
          finish(e, 'unknown', ev.ts, 'session ended without a stop event');
      for (const w of workflows)
        if (w.status !== 'ended') {
          w.status = 'ended';
          w.reason = 'session ended';
          w.endedAt = ev.ts;
        }
    } else if (
      wf &&
      wf.status === 'waiting_user' &&
      !['turn_ended', 'session_started', 'session_ended'].includes(ev.event_type)
    ) {
      wf.status = 'running';
    }

    assign.push({ seq: ev.seq, wf: wf?.id ?? null, ex: ex?.id ?? null });
  }

  // --- write --------------------------------------------------------------------------------------------------------
  const run = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
  db.exec('BEGIN');
  try {
    for (const t of ['tool_execution', 'artifact', 'approval', 'agent_execution', 'workflow'])
      run(`DELETE FROM ${t} WHERE session_id = ?`, sessionId);
    for (const w of workflows)
      run(
        `INSERT INTO workflow (workflow_id, session_id, command, jira_issue_id, req_id, branch, status, status_reason, current_stage, started_at, ended_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        w.id,
        sessionId,
        w.command,
        w.jira,
        w.reqId,
        w.branch,
        w.status,
        w.reason,
        w.stage,
        w.startedAt,
        w.endedAt,
        w.updatedAt,
      );
    for (const e of executions.values())
      run(
        `INSERT INTO agent_execution (execution_id, workflow_id, session_id, agent_id, agent_name, status, status_reason, task_summary,
           started_at, ended_at, duration_ms, tool_calls, tool_failures, retries, input_tokens, output_tokens,
           cache_read_tokens, cache_creation_tokens, model, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        e.id,
        e.workflowId,
        sessionId,
        e.agentId,
        e.agentName,
        e.status,
        e.reason,
        e.task,
        e.startedAt ?? e.queuedAt,
        e.endedAt,
        ms(e.startedAt ?? e.queuedAt, e.endedAt),
        e.toolCalls,
        e.toolFailures,
        e.retries,
        e.inputTokens,
        e.outputTokens,
        e.cacheRead,
        e.cacheCreation,
        e.model,
        e.lastError,
      );
    for (const t of tools.values())
      run(
        `INSERT INTO tool_execution (tool_execution_id, execution_id, workflow_id, session_id, tool_name, status, started_at, ended_at, duration_ms, input_summary, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        `${sessionId}:${t.id}`,
        t.executionId,
        t.workflowId,
        sessionId,
        t.toolName,
        t.status,
        t.startedAt,
        t.endedAt,
        t.durationMs,
        t.inputSummary,
        t.error,
      );
    for (const a of artifacts.values())
      run(
        `INSERT INTO artifact (execution_id, workflow_id, session_id, path, kind, state, observed_at, tool_name)
         VALUES (?, ?, ?, ?, ?, 'generated', ?, ?)`,
        a.exec,
        a.wf,
        sessionId,
        a.path,
        artifactKind(a.path),
        a.at,
        a.tool,
      );
    for (const a of approvals)
      run(
        `INSERT INTO approval (workflow_id, session_id, gate, header, subject, question, options_json, decision, actor, requested_at, decided_at, source)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'hook')`,
        a.wf,
        sessionId,
        a.gate,
        a.header,
        a.question,
        JSON.stringify(a.options),
        a.decision,
        a.actor,
        a.requestedAt,
        a.decidedAt,
      );
    const upd = db.prepare('UPDATE agent_event SET workflow_id = ?, execution_id = ? WHERE seq = ?');
    for (const x of assign) upd.run(x.wf, x.ex, x.seq);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Read paths of a subagent (FILE_READ_TOOLS) are kept as tool calls; exported for the detail view. */
export const READ_TOOLS = FILE_READ_TOOLS;
