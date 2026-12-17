// Agent analytics from the recorded executions and tool calls. Token totals only add up executions that reported
// tokens; `withTokens` says how many did, so a partial total is never shown as the whole.
import type { AgentAnalytics, AgentAnalyticsRow, ToolAnalyticsRow } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function agentAnalytics(db: Db, opts: { from?: string; to?: string } = {}, now = new Date()): AgentAnalytics {
  const where: string[] = [];
  const args: string[] = [];
  if (opts.from) {
    where.push('started_at >= ?');
    args.push(opts.from);
  }
  if (opts.to) {
    where.push('started_at <= ?');
    args.push(opts.to);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const execs = db
    .prepare(
      `SELECT agent_name, status, started_at, duration_ms, tool_calls, tool_failures, input_tokens, output_tokens, model
       FROM agent_execution ${clause} ORDER BY started_at`,
    )
    .all(...args) as Row[];
  const names = [...new Set(execs.map((e) => String(e.agent_name)))];
  const agents: AgentAnalyticsRow[] = names.map((name) => {
    const mine = execs.filter((e) => e.agent_name === name);
    const count = (st: string) => mine.filter((e) => e.status === st).length;
    const completed = count('completed');
    const finished = completed + count('failed') + count('cancelled');
    const durations = mine
      .filter((e) => e.status === 'completed' && e.duration_ms !== null)
      .map((e) => Number(e.duration_ms));
    const tokened = mine.filter((e) => e.input_tokens !== null || e.output_tokens !== null);
    const sum = (k: string) => (tokened.length ? tokened.reduce((a, e) => a + (num(e[k]) ?? 0), 0) : null);
    const starts = mine.map((e) => s(e.started_at)).filter((v): v is string => v !== null);
    return {
      agentName: name,
      executions: mine.length,
      completed,
      failed: count('failed'),
      cancelled: count('cancelled'),
      unknown: count('unknown'),
      running: count('running') + count('queued'),
      successRate: finished ? Math.round((completed / finished) * 1000) / 10 : null,
      avgDurationMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
      medianDurationMs: median(durations),
      toolCalls: mine.reduce((a, e) => a + Number(e.tool_calls ?? 0), 0),
      toolFailures: mine.reduce((a, e) => a + Number(e.tool_failures ?? 0), 0),
      inputTokens: sum('input_tokens'),
      outputTokens: sum('output_tokens'),
      withTokens: tokened.length,
      models: [...new Set(mine.map((e) => s(e.model)).filter((m): m is string => m !== null))],
      firstSeen: starts[0] ?? null,
      lastSeen: starts.at(-1) ?? null,
    };
  });
  agents.sort((a, b) => b.executions - a.executions || a.agentName.localeCompare(b.agentName));

  const tools: ToolAnalyticsRow[] = (
    db
      .prepare(
        `SELECT tool_name, COUNT(*) AS calls, SUM(status = 'completed') AS completed, SUM(status = 'failed') AS failed,
           SUM(status NOT IN ('completed','failed')) AS unfinished,
           AVG(CASE WHEN status = 'completed' THEN duration_ms END) AS avg_ms,
           (SELECT t2.error_message FROM tool_execution t2 WHERE t2.tool_name = t.tool_name AND t2.status = 'failed'
            ORDER BY t2.started_at DESC LIMIT 1) AS last_error,
           MAX(CASE WHEN status = 'failed' THEN started_at END) AS last_failed_at
         FROM tool_execution t ${clause} GROUP BY tool_name ORDER BY calls DESC, tool_name`,
      )
      .all(...args) as Row[]
  ).map((r) => ({
    toolName: String(r.tool_name),
    calls: Number(r.calls),
    completed: Number(r.completed ?? 0),
    failed: Number(r.failed ?? 0),
    unfinished: Number(r.unfinished ?? 0),
    avgDurationMs: r.avg_ms === null || r.avg_ms === undefined ? null : Math.round(Number(r.avg_ms)),
    lastError: s(r.last_error),
    lastFailedAt: s(r.last_failed_at),
  }));

  const days = new Map<string, { executions: number; failed: number }>();
  for (const e of execs) {
    const day = s(e.started_at)?.slice(0, 10);
    if (!day) continue;
    const d = days.get(day) ?? { executions: 0, failed: 0 };
    d.executions++;
    if (e.status === 'failed') d.failed++;
    days.set(day, d);
  }
  return {
    generatedAt: now.toISOString(),
    events: (db.prepare('SELECT COUNT(*) AS n FROM agent_event').get() as { n: number }).n,
    agents,
    tools,
    perDay: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v })),
  };
}
