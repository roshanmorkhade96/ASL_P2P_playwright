// Live progress for a running agent run. There is no true "% complete" for an LLM session, so the percentage bar here
// is time-elapsed / budget (the agent-runs server kills a run at its timeout, so this is the real ceiling). Below the
// bar we show counters that move in real time and a "stalled" badge when no activity has been recorded for a while.
import { AlertTriangle, Clock, FileEdit, Terminal, Zap } from 'lucide-react';
import type { AgentRunInfo } from '@shared/types';
import { useNow } from '../lib/api';
import { duration } from './AgentRunControl';
import { Badge } from './ui/primitives';

const DEFAULT_TIMEOUT_MINUTES = 90;
const STALL_SECONDS = 60;

/**
 * Pull the last-event time from the activity log. Lines look like "07:40:07 Grep …" — a UTC HH:MM:SS prefix without
 * the date. We reconstruct the absolute time using the run's start date, and advance by a day if the parsed time is
 * before the start (i.e. the run crossed midnight UTC).
 */
function parseLastLogTime(log: string[], startedAt: string | null): number | null {
  if (!startedAt) return null;
  const startMs = Date.parse(startedAt);
  const datePart = startedAt.slice(0, 10); // YYYY-MM-DD
  for (let i = log.length - 1; i >= 0; i--) {
    const m = /^(\d{1,2}):(\d{2}):(\d{2})/.exec(log[i]);
    if (!m) continue;
    let t = Date.parse(`${datePart}T${m[1].padStart(2, '0')}:${m[2]}:${m[3]}Z`);
    if (Number.isNaN(t)) continue;
    // Walk forward one day at a time if the log is before the run's start (midnight crossings).
    while (t < startMs) t += 86_400_000;
    return t;
  }
  return null;
}

export function RunProgress({
  run,
  timeoutMinutes = DEFAULT_TIMEOUT_MINUTES,
}: {
  run: AgentRunInfo;
  timeoutMinutes?: number;
}) {
  const now = useNow(1000);
  if (!run.startedAt) return null;
  const startedMs = Date.parse(run.startedAt);
  const elapsedMs = Math.max(0, now - startedMs);
  const budgetMs = timeoutMinutes * 60_000;
  const pct = Math.min(100, Math.round((elapsedMs / budgetMs) * 1000) / 10);
  const lastEventMs = parseLastLogTime(run.log, run.startedAt) ?? startedMs;
  const idleSec = Math.max(0, Math.round((now - lastEventMs) / 1000));
  const stalled = idleSec >= STALL_SECONDS && run.status === 'running';
  // Each log line is one tool call in the format "HH:MM:SS Tool args"; MCP calls are counted separately on the server.
  const loggedToolCalls = run.log.filter((l) =>
    /^\d{1,2}:\d{2}:\d{2}\s+(Read|Edit|Write|Bash|Grep|Glob|WebFetch|WebSearch|Task|Skill|mcp__)/.test(l),
  ).length;
  const toolCalls = Math.max(loggedToolCalls, run.mcpToolCalls) + run.permissionDenials.length;

  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-2">Live progress</span>
        {stalled && (
          <Badge tone="warning">
            <AlertTriangle className="h-3 w-3" aria-hidden /> No activity for {idleSec}s
          </Badge>
        )}
        <span className="ml-auto text-xs text-ink-2">
          Elapsed {duration(elapsedMs)} of {timeoutMinutes}m budget
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-border"
        role="progressbar"
        aria-label="Time used of run budget"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className={`h-full transition-all ${stalled ? 'bg-warning' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="flex flex-wrap gap-2 pt-1 text-xs">
        <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1">
          <Clock className="h-3 w-3" aria-hidden /> {pct.toFixed(1)}% of budget
        </span>
        <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1">
          <Zap className="h-3 w-3" aria-hidden /> {run.numTurns ?? 0} turn{run.numTurns === 1 ? '' : 's'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1">
          <Terminal className="h-3 w-3" aria-hidden /> {toolCalls} tool call{toolCalls === 1 ? '' : 's'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1">
          <FileEdit className="h-3 w-3" aria-hidden /> {run.filesChanged.length} file
          {run.filesChanged.length === 1 ? '' : 's'} changed
        </span>
        <span className="ml-auto text-ink-3">Last activity {idleSec < 5 ? 'just now' : `${idleSec}s ago`}</span>
      </div>
    </div>
  );
}
