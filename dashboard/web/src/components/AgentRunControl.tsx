// Agent Execution Manager in the UI: start a fixed agent command for a requirement, follow it live, stop it, and
// read what it did. The server decides everything (eligibility, permission, one run at a time); this only shows it.
import { AlertTriangle, Bot, ExternalLink, Play, RotateCcw, Square, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { AgentCommandEligibility, AgentRunInfo, AgentRunStatus, RequirementAgentCommands } from '@shared/types';
import { apiPost, ApiError, useApi, useNow } from '../lib/api';
import { useAgentRunsReload, useLifecycleReload } from '../lib/live';
import { href } from '../lib/router';
import { cn, formatDateTime, timeAgo } from '../lib/utils';
import { AgentProposals } from './AgentProposals';
import { RunProgress } from './RunProgress';
import { Badge, Button, type BadgeTone } from './ui/primitives';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));

const STATUS: Record<AgentRunStatus, { tone: BadgeTone; label: string }> = {
  running: { tone: 'accent', label: 'Running' },
  completed: { tone: 'good', label: 'Completed' },
  needs_human: { tone: 'warning', label: 'Needs a person' },
  failed: { tone: 'critical', label: 'Failed' },
  cancelled: { tone: 'neutral', label: 'Stopped' },
  interrupted: { tone: 'warning', label: 'Interrupted' },
};

export function AgentRunBadge({ status }: { status: AgentRunStatus }) {
  const s = STATUS[status] ?? { tone: 'neutral' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function duration(ms: number | null): string {
  if (ms === null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function Elapsed({ run }: { run: AgentRunInfo }) {
  const now = useNow(1000);
  if (run.status !== 'running' || !run.startedAt) return <>{duration(run.durationMs)}</>;
  return <>{duration(now - Date.parse(run.startedAt))}</>;
}

/** One-click re-plan for a requirement whose plan is stale for cases approved after it. */
function StalePlanReplan({ reqId, canStart, onDone }: { reqId: string; canStart: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const replan = async () => {
    const confirmed = window.confirm(
      `Replan ${reqId} for the newly approved cases?\n\n` +
        `This will:\n` +
        `• Request changes on the current approved plan with reason "Cases approved after plan — update coverage."\n` +
        `• Start /plan-requirement in the background to rewrite the plan.\n\n` +
        `Afterwards you will approve the new plan on the Test Plan tab, then Start automation again.`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const planView = (await (await fetch(`/api/requirements/${encodeURIComponent(reqId)}/plan`)).json()) as {
        contentHash: string | null;
        status: string | null;
      };
      if (!planView.contentHash) throw new Error('Cannot read the current plan hash.');
      await apiPost(`/api/requirements/${encodeURIComponent(reqId)}/plan/decision`, {
        decision: 'request_changes',
        comment: 'Cases approved after this plan — update coverage so automation can proceed.',
        contentHash: planView.contentHash,
      });
      await apiPost('/api/agent-runs', { reqId, command: '/plan-requirement', confirm: true });
      setDone(true);
      onDone();
    } catch (e: unknown) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-good/40 bg-good/10 p-2 text-xs text-good-ink">
        ✓ Plan sent back and planner started. Watch its progress below; approve the new plan when it finishes, then
        Start automation again.
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning-tint/40 p-2 text-xs">
      <AlertTriangle className="h-4 w-4 text-warning-ink" aria-hidden />
      <span className="text-ink">The plan is out of date for your newly approved cases.</span>
      <Button size="sm" variant="primary" disabled={!canStart || busy} onClick={() => void replan()}>
        <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {busy ? 'Replanning…' : 'Replan for new cases'}
      </Button>
      <a className="text-accent hover:underline" href={href('/requirements', { id: reqId, tab: 'plan' })}>
        or open the Test Plan tab
      </a>
      {error && (
        <p role="alert" className="w-full text-critical-ink">
          {error}
        </p>
      )}
    </div>
  );
}

/** Where to review a file the run changed. */
function reviewLink(reqId: string, p: string): string | null {
  if (/^(tests|src)\//.test(p)) return href('/code', { req: reqId, file: p });
  if (p === `test-plans/${reqId}.md`) return href('/requirements', { id: reqId, tab: 'plan' });
  if (p.startsWith('test-cases/')) return href('/requirements', { id: reqId, tab: 'cases' });
  return null;
}

// --- confirm -------------------------------------------------------------------------------------------------------------
function ConfirmStart({
  reqId,
  el,
  timeoutMinutes,
  maxBudgetUsd,
  rerunOf,
  onClose,
  onStarted,
}: {
  reqId: string;
  el: AgentCommandEligibility;
  timeoutMinutes: number;
  maxBudgetUsd: number | null;
  rerunOf: string | null;
  onClose: () => void;
  onStarted: (r: AgentRunInfo) => void;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    setError(null);
    apiPost<AgentRunInfo>('/api/agent-runs', { reqId, command: el.command, confirm: true, rerunOf })
      .then(onStarted)
      .catch((err: unknown) => setError(errText(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-20" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[calc(100vh-6rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center border-b border-border px-4 py-3">
          <h2 id={titleId} className="text-sm font-semibold">
            Start the {el.label.toLowerCase()} for {reqId}?
          </h2>
          <button className="ml-auto cursor-pointer p-1 text-ink-2" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          {el.phaseLabel && <p className="font-medium">{el.phaseLabel}</p>}
          <p>
            Runs <code className="rounded bg-surface-2 px-1">{`${el.command} ${reqId}`}</code> in Claude Code on this
            machine, in the background, with your Claude account.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-ink-2">
            <li>It may write only: {el.writes}. Every other write, shell command or question is refused, not asked.</li>
            <li>
              Nobody can answer prompts during the run. If a gate needs a person, the run stops there and shows what it
              needs; it never answers Yes for you.
            </li>
            <li>Approvals stay here: you review its output in the dashboard afterwards.</li>
            <li>
              Stops by itself after {timeoutMinutes} minutes
              {maxBudgetUsd ? `, or at $${maxBudgetUsd} of API usage` : ''}. You can stop it at any time.
            </li>
          </ul>
          {el.warnings.map((w) => (
            <p key={w} className="flex gap-2 rounded-md bg-warning-tint p-2 text-warning-ink">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {w}
            </p>
          ))}
          {error && (
            <p role="alert" className="text-critical-ink">
              {error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-surface px-4 py-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={start}>
            <Play className="h-4 w-4" aria-hidden /> {busy ? 'Starting…' : `Start ${el.label.toLowerCase()}`}
          </Button>
        </div>
      </div>
    </div>
  );
}

// --- what needs a person ---------------------------------------------------------------------------------------------------
/** Parse a markdown "## Needs a person" section into enumerated items. */
function parseNeedsItems(text: string | null): { title: string; body: string }[] {
  if (!text) return [];
  const section = /^#*\s*needs a person\b[\s\S]*$/im.exec(text)?.[0];
  if (!section) return [];
  const items: { title: string; body: string }[] = [];
  const re = /(^|\n)\s*(?:\d+\.|[-*])\s+\*\*([^*]+?)\*\*[.:]?\s*([^\n]*(?:\n(?!\s*(?:\d+\.|[-*])).+)*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(section)) !== null) items.push({ title: m[2].trim(), body: m[3].trim() });
  return items;
}

/**
 * Infer which lifecycle tab resolves a Needs-a-person item, so we can offer a direct link. Word boundaries keep
 * "planner" from being treated as "plan" (and similar mis-hits for "cases"/"review").
 */
function targetTab(title: string): { label: string; tab: string } | null {
  const t = title.toLowerCase();
  if (/\b(plans?|replan|test plan)\b/.test(t)) return { label: 'Open Test Plan tab', tab: 'plan' };
  if (/\b(cases?|approve|scope)\b/.test(t)) return { label: 'Open Test Cases tab', tab: 'cases' };
  if (/\b(shared data|demo data|unattended)\b/.test(t)) return { label: 'Open Overview tab', tab: 'overview' };
  if (/\b(locator|automation|proposal)\b/.test(t)) return { label: 'Open Automation tab', tab: 'automation' };
  return null;
}

/** The lifecycle tab the user is currently on, read from the URL hash (/#/requirements?id=…&tab=…). */
function currentTabFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const m = /[#&?]tab=([^&]+)/.exec(window.location.hash);
  return m ? decodeURIComponent(m[1]) : null;
}

function NeedsPerson({ run, onRerun, reqId }: { run: AgentRunInfo; onRerun?: () => void; reqId?: string }) {
  const needs = run.permissionDenials.filter((d) => d.needsPerson);
  const other = run.permissionDenials.filter((d) => !d.needsPerson);
  const items = parseNeedsItems(run.resultText);
  const currentTab = currentTabFromHash();
  return (
    <div className="space-y-3 rounded-md border border-warning/40 bg-warning-tint/40 p-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-warning-ink">
        <AlertTriangle className="h-4 w-4" aria-hidden /> The run stopped where a person is needed
      </p>
      {needs.length > 0 && (
        <ul className="space-y-1 text-xs">
          {needs.map((d, i) => (
            <li key={i}>
              <span className="font-medium">{d.tool}</span> {d.target && <code className="text-xs">{d.target}</code>}
              {d.reason && <span className="block text-ink-2">{d.reason}</span>}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 ? (
        <ol className="space-y-2">
          {items.map((it, i) => {
            const link = reqId ? targetTab(it.title) : null;
            return (
              <li key={i} className="rounded-md bg-surface p-2">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-warning-ink text-xs font-bold text-white">
                    {i + 1}
                  </span>
                  <div className="flex-1">
                    <p className="font-medium text-ink">{it.title}</p>
                    {it.body && <p className="mt-1 text-xs text-ink-2">{it.body}</p>}
                  </div>
                  {link && reqId && link.tab !== currentTab && (
                    <a
                      className="shrink-0 text-xs text-accent hover:underline"
                      href={`#/requirements?id=${encodeURIComponent(reqId)}&tab=${link.tab}`}
                    >
                      → {link.label}
                    </a>
                  )}
                  {link && reqId && link.tab === currentTab && (
                    <span className="shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent">
                      Act on this tab ↓
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        /^#*\s*needs a person\b[\s\S]*$/im.exec(run.resultText ?? '') && (
          <pre className="max-h-48 overflow-auto text-xs whitespace-pre-wrap text-ink">
            {/^#*\s*needs a person\b[\s\S]*$/im.exec(run.resultText ?? '')?.[0]}
          </pre>
        )
      )}
      {other.length > 0 && (
        <p className="text-xs text-ink-2">
          Also refused (outside this command’s allow-list): {other.map((d) => d.tool).join(', ')}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2 text-xs text-ink-2">
        <span>Everything you need to do is in the dashboard. When you are ready:</span>
        {onRerun && (
          <Button size="sm" variant="primary" onClick={onRerun}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Start a new run
          </Button>
        )}
      </div>
    </div>
  );
}

// --- one run, in full ----------------------------------------------------------------------------------------------------
export function AgentRunView({
  run,
  onRerun,
  timeoutMinutes,
}: {
  run: AgentRunInfo;
  onRerun?: () => void;
  timeoutMinutes?: number;
}) {
  const logRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (run.status === 'running' && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [run.log.length, run.status]);
  return (
    <div className="space-y-3 text-sm">
      {run.status === 'running' && <RunProgress run={run} timeoutMinutes={timeoutMinutes} />}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-ink-3">Started by</dt>
          <dd>{run.requestedBy}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Started</dt>
          <dd>{run.startedAt ? formatDateTime(run.startedAt) : '—'}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Duration</dt>
          <dd>
            <Elapsed run={run} />
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">Model</dt>
          <dd>{run.model ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Turns</dt>
          <dd>{run.numTurns ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Tokens in / out</dt>
          <dd>
            {run.inputTokens ?? '—'} / {run.outputTokens ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">Reported cost</dt>
          <dd>{run.costUsd !== null ? `$${run.costUsd.toFixed(2)}` : '—'}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Branch</dt>
          <dd className="truncate">
            {run.gitBranch ?? '—'} {run.gitHead ? `@ ${run.gitHead.slice(0, 7)}` : ''}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={run.mcpToolCalls > 0 ? 'good' : 'warning'}>
          Playwright MCP · {run.mcpToolCalls} call{run.mcpToolCalls === 1 ? '' : 's'}
        </Badge>
        {run.mcpToolCalls === 0 &&
          (run.status === 'completed' || run.status === 'needs_human' || run.status === 'failed') && (
            <span className="text-warning-ink">
              No live-app exploration recorded for this run. If this is a planner or case-writer run, the output may be
              grounded in the requirement doc alone; review carefully.
            </span>
          )}
      </div>
      {run.cancelledBy && <p className="text-xs text-ink-2">Stopped by {run.cancelledBy}.</p>}
      {run.error && (
        <p role="alert" className="rounded-md bg-critical-tint p-2 text-critical-ink">
          {run.error}
        </p>
      )}
      {run.status === 'needs_human' && <NeedsPerson run={run} onRerun={onRerun} reqId={run.reqId ?? undefined} />}
      {run.status !== 'needs_human' && run.permissionDenials.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-2">
            Refused tool calls ({run.permissionDenials.length}): none of them stopped the run
          </summary>
          <ul className="mt-1 space-y-1">
            {run.permissionDenials.map((d, i) => (
              <li key={i}>
                <span className="font-medium">{d.tool}</span> {d.target && <code>{d.target}</code>}
                {d.resolved && <Badge tone="neutral">fixed by the agent and written again</Badge>}
                {d.reason && <span className="block text-ink-2">{d.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {run.filesChanged.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold">Files changed by this run ({run.filesChanged.length})</h4>
          <ul className="space-y-0.5 text-xs">
            {run.filesChanged.map((f) => {
              const link = reviewLink(run.reqId, f.path);
              return (
                <li key={f.path} className="flex flex-wrap items-center gap-2">
                  <Badge tone={f.change === 'added' ? 'good' : f.change === 'deleted' ? 'critical' : 'neutral'}>
                    {f.change}
                  </Badge>
                  <code>{f.path}</code>
                  {link && (
                    <a className="inline-flex items-center gap-0.5 text-accent hover:underline" href={link}>
                      review <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {run.status !== 'running' && run.filesChanged.length === 0 && (
        <p className="text-xs text-ink-2">No file in the working tree changed during this run.</p>
      )}
      {run.phase && run.status !== 'running' && (
        <div>
          <h4 className="mb-1 text-xs font-semibold">
            Proposals for a person to decide
            {run.proposals
              ? ` (${run.proposals.pending} waiting${run.proposals.invalid ? `, ${run.proposals.invalid} invalid` : ''})`
              : ''}
          </h4>
          <AgentProposals
            reqId={run.reqId}
            agentRunId={run.agentRunId}
            emptyText="This run proposed nothing (if its tests passed, there was nothing to fix)."
          />
        </div>
      )}
      <div>
        <h4 className="mb-1 text-xs font-semibold">Activity log</h4>
        <pre
          ref={logRef}
          className="max-h-72 overflow-auto rounded-md bg-surface-2 p-2 font-mono text-[11px] leading-4 whitespace-pre-wrap text-ink"
          aria-live={run.status === 'running' ? 'polite' : undefined}
        >
          {run.log.length ? run.log.join('\n') : 'No activity recorded yet.'}
        </pre>
      </div>
      {run.resultText && run.status !== 'running' && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold">Final message from the agent</summary>
          <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-surface-2 p-2 text-xs whitespace-pre-wrap">
            {run.resultText}
          </pre>
        </details>
      )}
      <p className="flex flex-wrap items-center gap-3 text-xs text-ink-2">
        <span>
          Session <code>{run.sessionId}</code>
        </span>
        {run.workflowId && (
          <a className="text-accent hover:underline" href={href('/workflows', { id: run.workflowId })}>
            Agents and tool calls in the workflow timeline
          </a>
        )}
      </p>
    </div>
  );
}

export function AgentRunDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useApi<AgentRunInfo>(`/api/agent-runs/${id}`);
  useAgentRunsReload(state.reload, state.data?.reqId ?? null, 400);
  const titleId = useId();
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="h-full w-full max-w-3xl overflow-y-auto border-l border-border bg-surface p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <Bot className="h-5 w-5 text-ink-2" aria-hidden />
          <h2 id={titleId} className="font-semibold">
            {state.data ? `${state.data.command} ${state.data.reqId}` : 'Agent run'}
          </h2>
          {state.data && <AgentRunBadge status={state.data.status} />}
          <button className="ml-auto cursor-pointer p-1 text-ink-2" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {state.error && <p className="text-sm text-critical-ink">{state.error.message}</p>}
        {state.data && <AgentRunView run={state.data} />}
      </div>
    </div>
  );
}

// --- the control on a requirement tab --------------------------------------------------------------------------------------
/**
 * Start / follow / stop one command for one requirement, with its last dashboard runs. Shown on the Test plan, Test
 * cases and Automation tabs.
 */
export function AgentCommandControl({ reqId, command }: { reqId: string; command: string }) {
  const state = useApi<RequirementAgentCommands>(`/api/requirements/${reqId}/agent-commands`);
  useAgentRunsReload(state.reload, reqId, 250);
  useLifecycleReload(state.reload, reqId);
  const [confirm, setConfirm] = useState<{ rerunOf: string | null } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const live = useApi<AgentRunInfo>(
    state.data?.state.active && state.data.state.active.reqId === reqId && state.data.state.active.command === command
      ? `/api/agent-runs/${state.data.state.active.agentRunId}`
      : null,
  );
  useAgentRunsReload(live.reload, reqId, 250);

  const d = state.data;
  if (!d) return state.error ? <p className="text-sm text-critical-ink">{state.error.message}</p> : null;
  const el = d.commands.find((c) => c.command === command);
  if (!el) return null;
  const active = d.state.active;
  const mine = active && active.reqId === reqId && active.command === command ? (live.data ?? active) : null;
  const runs = d.runs.filter((r) => r.command === command);
  const last = runs.find((r) => r.agentRunId !== mine?.agentRunId) ?? null;

  const stop = () => {
    if (!mine) return;
    setStopping(true);
    setStopError(null);
    apiPost(`/api/agent-runs/${mine.agentRunId}/cancel`)
      .catch((err: unknown) => setStopError(errText(err)))
      .finally(() => setStopping(false));
  };

  const blockedBy = [
    ...(!d.state.enabled && d.state.reason ? [d.state.reason] : []),
    ...(d.state.enabled && !d.canStart
      ? ['Your role may not start agent runs (agents.start). Sign in as a Test Lead or Senior QA.']
      : []),
    ...(active && !mine
      ? [`Another agent run is active (${active.command} ${active.reqId}); one runs at a time.`]
      : []),
    ...el.reasons,
  ];
  const canStartNow = d.state.enabled && d.canStart && !active && el.allowed;

  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Bot className="h-4 w-4 text-ink-2" aria-hidden />
        <span className="text-sm font-semibold">Run the {el.label.toLowerCase()} from here</span>
        {el.phaseLabel && !mine && <Badge tone="neutral">{el.phaseLabel}</Badge>}
        {mine && <AgentRunBadge status={mine.status} />}
        <div className="ml-auto flex items-center gap-2">
          {mine ? (
            <Button disabled={stopping} onClick={stop}>
              <Square className="h-4 w-4" aria-hidden /> {stopping ? 'Stopping…' : 'Stop'}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!canStartNow}
              title={canStartNow ? undefined : blockedBy.join(' ')}
              onClick={() => setConfirm({ rerunOf: null })}
            >
              <Play className="h-4 w-4" aria-hidden />{' '}
              {el.phase === 'plan'
                ? 'Start step 1: plan'
                : el.phase === 'build'
                  ? 'Start step 2: build'
                  : `Start ${el.label.toLowerCase()}`}
            </Button>
          )}
        </div>
      </div>
      {!mine && blockedBy.length > 0 && (
        <ul className="space-y-0.5 text-xs text-ink-2">
          {blockedBy.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      {!mine && command === '/automate-requirement' && blockedBy.some((r) => /plan is out of date/i.test(r)) && (
        <StalePlanReplan reqId={reqId} canStart={d.canStart} onDone={state.reload} />
      )}
      {stopError && (
        <p role="alert" className="text-sm text-critical-ink">
          {stopError}
        </p>
      )}
      {mine && <AgentRunView run={mine} timeoutMinutes={d.state.timeoutMinutes} />}
      {!mine && last && (
        <div className="space-y-2 border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-ink-2">Last dashboard run</span>
            <AgentRunBadge status={last.status} />
            <span className="text-ink-3">
              {last.endedAt ? `ended ${timeAgo(last.endedAt)}` : ''} · {duration(last.durationMs)} · by{' '}
              {last.requestedBy}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setOpen(last.agentRunId)}>
              Details
            </Button>
          </div>
          {last.status === 'needs_human' && (
            <NeedsPerson
              run={last}
              onRerun={canStartNow ? () => setConfirm({ rerunOf: last.agentRunId }) : undefined}
              reqId={reqId}
            />
          )}
          {(last.status === 'failed' || last.status === 'interrupted') && last.error && (
            <p className="text-xs text-critical-ink">{last.error}</p>
          )}
        </div>
      )}
      {runs.length > 1 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-2">
            All dashboard runs of {command} ({runs.length})
          </summary>
          <ul className="mt-1 space-y-1">
            {runs.map((r) => (
              <li key={r.agentRunId} className="flex flex-wrap items-center gap-2">
                <AgentRunBadge status={r.status} />
                <span>{formatDateTime(r.requestedAt)}</span>
                <span className="text-ink-3">
                  {duration(r.durationMs)} · {r.requestedBy}
                </span>
                <button
                  className={cn('cursor-pointer text-accent hover:underline')}
                  onClick={() => setOpen(r.agentRunId)}
                >
                  details
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {confirm && (
        <ConfirmStart
          reqId={reqId}
          el={el}
          timeoutMinutes={d.state.timeoutMinutes}
          maxBudgetUsd={d.state.maxBudgetUsd}
          rerunOf={confirm.rerunOf}
          onClose={() => setConfirm(null)}
          onStarted={() => {
            setConfirm(null);
            state.reload();
          }}
        />
      )}
      {open && <AgentRunDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
