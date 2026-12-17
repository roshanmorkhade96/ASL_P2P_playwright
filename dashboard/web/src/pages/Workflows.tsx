import { CheckCircle2, CircleDashed, Hand } from 'lucide-react';
import { useState } from 'react';
import type {
  AgentCard,
  AgentExecution,
  CollectorStatus,
  TimelineEvent,
  WorkflowDetail,
  WorkflowSummary,
} from '@shared/types';
import { ExecutionBadge, GitStateBadge, WorkflowBadge } from '../components/badges';
import { ExecutionDrawer, agentLabel, shortTool } from '../components/ExecutionDrawer';
import { FileViewer } from '../components/FileViewer';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { useApi, useNow } from '../lib/api';
import { useLiveReload } from '../lib/live';
import { navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration } from '../lib/utils';
import { CollectorBanner } from './Agents';

const FILTERS = ['jira', 'agent', 'status', 'branch', 'execution', 'from', 'to'] as const;
const STATUSES = ['running', 'waiting_approval', 'waiting_user', 'ended', 'unknown'];

function setParam(params: URLSearchParams, key: string, value: string | null) {
  const next = Object.fromEntries(params.entries());
  if (value) next[key] = value;
  else delete next[key];
  navigate('/workflows', next);
}

const title = (w: WorkflowSummary) =>
  w.command ? `${w.command}${w.jiraIssueId ? ` ${w.jiraIssueId}` : ''}` : 'Session without a gated command';

/** Agent executions on a shared time axis: one lane per run, from start to end (or now while running). */
function Lanes({
  executions,
  start,
  end,
  onOpen,
}: {
  executions: AgentExecution[];
  start: number;
  end: number;
  onOpen: (id: string) => void;
}) {
  const now = useNow(5000);
  const span = Math.max(1, end - start);
  if (!executions.length) return <p className="text-sm text-ink-2">No subagent ran in this workflow.</p>;
  return (
    <div className="space-y-1.5" role="list" aria-label="Agent executions over time">
      {executions.map((e) => {
        const s = e.startedAt ? Date.parse(e.startedAt) : start;
        const f = e.endedAt ? Date.parse(e.endedAt) : e.status === 'running' ? Math.min(now, end) : s;
        const left = ((s - start) / span) * 100;
        const width = Math.max(0.8, ((f - s) / span) * 100);
        const color =
          e.status === 'failed'
            ? 'bg-critical'
            : e.status === 'unknown' || e.status === 'cancelled'
              ? 'bg-ink-3'
              : e.status === 'queued'
                ? 'bg-ink-3/60'
                : 'bg-[var(--series-1)]';
        return (
          <div key={e.executionId} role="listitem" className="grid grid-cols-[150px_1fr] items-center gap-2 text-xs">
            <button
              className="cursor-pointer truncate text-left text-accent hover:underline"
              onClick={() => onOpen(e.executionId)}
            >
              {agentLabel(e.agentName)}
            </button>
            <div className="relative h-5 rounded bg-surface-2">
              <div
                className={cn('absolute top-1 h-3 rounded-r-[4px]', color, e.status === 'running' && 'animate-pulse')}
                style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
                title={`${agentLabel(e.agentName)} · ${e.status} · ${formatDuration(e.durationMs)} · ${e.taskSummary ?? ''}`}
              />
            </div>
          </div>
        );
      })}
      <div className="grid grid-cols-[150px_1fr] gap-2 text-[11px] text-ink-3">
        <span />
        <div className="flex justify-between">
          <span>{formatDateTime(new Date(start).toISOString())}</span>
          <span>{formatDuration(end - start)}</span>
          <span>{formatDateTime(new Date(end).toISOString())}</span>
        </div>
      </div>
    </div>
  );
}

const QUIET = new Set(['tool_called', 'tool_completed']);

function TimelineTable({ events, showTools }: { events: TimelineEvent[]; showTools: boolean }) {
  const rows = showTools ? events : events.filter((e) => !QUIET.has(e.eventType));
  if (!rows.length) return <p className="text-sm text-ink-2">No events{showTools ? '' : ' besides tool calls'}.</p>;
  return (
    <Table aria-label="Workflow events">
      <thead>
        <tr>
          <Th>Time (local)</Th>
          <Th>Event</Th>
          <Th>Agent</Th>
          <Th>Tool</Th>
          <Th>Detail</Th>
          <Th className="text-right">Duration</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => (
          <tr key={e.seq}>
            <Td className="text-xs whitespace-nowrap text-ink-2" title={e.ts}>
              {formatDateTime(e.ts)}
            </Td>
            <Td>
              <Badge
                tone={
                  /failed/.test(e.eventType)
                    ? 'critical'
                    : /approval/.test(e.eventType)
                      ? 'warning'
                      : /agent_|workflow_/.test(e.eventType)
                        ? 'accent'
                        : 'neutral'
                }
              >
                {e.eventType}
              </Badge>
            </Td>
            <Td className="text-xs whitespace-nowrap">
              {e.agentName ? agentLabel(e.agentName) : <span className="text-ink-3">main</span>}
            </Td>
            <Td className="font-mono text-xs">{e.toolName ? shortTool(e.toolName) : ''}</Td>
            <Td className="max-w-[28rem] text-xs break-words">
              {e.summary}
              {e.gitCommitSha && <span className="ml-1 font-mono">{e.gitCommitSha}</span>}
              {e.pullRequestUrl && (
                <a
                  className="ml-1 text-accent hover:underline"
                  href={e.pullRequestUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {e.pullRequestUrl}
                </a>
              )}
              {e.errorMessage && <p className="text-critical-ink">{e.errorMessage}</p>}
            </Td>
            <Td className="text-right text-xs tabular-nums">
              {e.durationMs !== null ? formatDuration(e.durationMs) : ''}
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function Detail({ id, onOpenExec }: { id: string; onOpenExec: (id: string) => void }) {
  const state = useApi<WorkflowDetail>(`/api/workflows/${encodeURIComponent(id)}`);
  useLiveReload(state.reload);
  const [showTools, setShowTools] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const now = useNow(5000);

  return (
    <AsyncView state={state}>
      {(d) => {
        const w = d.workflow;
        const start = Date.parse(w.startedAt ?? d.timeline[0]?.ts ?? new Date(now).toISOString());
        const end = Math.max(
          start + 1000,
          Date.parse(w.endedAt ?? w.lastEventAt ?? new Date(now).toISOString()),
          w.status === 'running' ? now : 0,
        );
        return (
          <div className="space-y-4">
            <Card>
              <CardHeader
                title={title(w)}
                subtitle={
                  <span className="font-mono">
                    {w.workflowId} · session {w.sessionId?.slice(0, 8)}
                  </span>
                }
                actions={<WorkflowBadge status={w.status} title={w.statusReason} />}
              />
              <CardBody>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-4">
                  <div>
                    <dt className="text-xs text-ink-2">Jira</dt>
                    <dd>{w.jiraIssueId ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Branch</dt>
                    <dd className="truncate">{w.branch ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Current stage</dt>
                    <dd>{w.currentStage ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Started · last event</dt>
                    <dd className="text-xs" title={`${w.startedAt} · ${w.lastEventAt}`}>
                      {formatDateTime(w.startedAt)} · {formatDateTime(w.lastEventAt)}
                    </dd>
                  </div>
                </dl>
                {w.statusReason && <p className="mt-2 text-xs text-ink-2">{w.statusReason}</p>}
              </CardBody>
            </Card>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,340px)_1fr]">
              <Card>
                <CardHeader title="Lifecycle" subtitle="Only steps with a recorded event are marked done" />
                <CardBody>
                  <ol className="space-y-2">
                    {d.stages.map((s) => (
                      <li key={s.stage} className="flex items-start gap-2 text-sm">
                        {s.observed ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-good-ink" aria-label="recorded" />
                        ) : (
                          <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-label="not recorded" />
                        )}
                        <div className="min-w-0">
                          <p className={s.observed ? 'text-ink' : 'text-ink-3'}>{s.stage}</p>
                          <p className="text-xs break-words text-ink-2">
                            {s.observed
                              ? [s.at && formatDateTime(s.at), s.detail].filter(Boolean).join(' · ')
                              : (s.detail ?? 'not recorded')}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </CardBody>
              </Card>

              <div className="space-y-4">
                <Card>
                  <CardHeader title="Agents over time" subtitle="Click an agent for its tool calls" />
                  <CardBody>
                    <Lanes executions={d.executions} start={start} end={end} onOpen={onOpenExec} />
                    {d.executions.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs">
                        {d.executions.map((e) => (
                          <li key={e.executionId} className="flex flex-wrap items-center gap-2">
                            <ExecutionBadge status={e.status} title={e.statusReason} />
                            <span>{agentLabel(e.agentName)}</span>
                            <span className="text-ink-2">{e.taskSummary}</span>
                            <span className="text-ink-3">
                              {formatDuration(e.durationMs)} · {e.toolCalls} tools
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader title="Human approvals" subtitle="Questions asked in the session and the answers given" />
                  <CardBody>
                    {d.approvals.length === 0 ? (
                      <p className="text-sm text-ink-2">No question to the user recorded.</p>
                    ) : (
                      <ul className="space-y-2">
                        {d.approvals.map((a) => (
                          <li key={a.approvalId} className="rounded-md border border-border p-2.5 text-sm">
                            <div className="flex flex-wrap items-center gap-2">
                              <Hand className="h-3.5 w-3.5 text-warning-ink" aria-hidden />
                              <Badge tone={a.gate ? 'warning' : 'neutral'}>{a.gate ?? a.header ?? 'Question'}</Badge>
                              <span className="text-xs text-ink-2" title={a.requestedAt ?? undefined}>
                                asked {formatDateTime(a.requestedAt)}
                              </span>
                            </div>
                            <p className="mt-1">{a.question}</p>
                            {a.options.length > 0 && (
                              <p className="text-xs text-ink-3">Options: {a.options.join(' · ')}</p>
                            )}
                            <p className="mt-1 text-sm">
                              {a.decidedAt ? (
                                <>
                                  <span className="font-medium">Answer:</span> {a.decision}{' '}
                                  <span className="text-xs text-ink-2" title={a.decidedAt}>
                                    ({a.actor ?? 'actor not recorded'}, {formatDateTime(a.decidedAt)})
                                  </span>
                                </>
                              ) : (
                                <Badge tone="warning">Waiting for an answer</Badge>
                              )}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardBody>
                </Card>
              </div>
            </div>

            <Card>
              <CardHeader
                title="Files written"
                subtitle="Git state is read live: it shows what happened to each file since"
              />
              <CardBody>
                {d.artifacts.length === 0 ? (
                  <p className="text-sm text-ink-2">No file writes recorded.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {d.artifacts.map((a) => (
                      <li key={a.path} className="flex flex-wrap items-center gap-2 text-sm">
                        {a.path.startsWith('<') ? (
                          <span className="font-mono text-xs">{a.path}</span>
                        ) : (
                          <button
                            className="cursor-pointer font-mono text-xs text-accent hover:underline"
                            onClick={() => setFile(a.path)}
                          >
                            {a.path}
                          </button>
                        )}
                        <Badge tone="muted">{a.kind}</Badge>
                        <GitStateBadge state={a.gitState} />
                        <span className="text-xs text-ink-3">
                          by {a.executionId ? 'subagent' : 'main thread'} · {formatDateTime(a.observedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title={`Events (${d.timeline.length})`}
                subtitle="Chronological, as recorded"
                actions={
                  <label className="flex items-center gap-1.5 text-xs text-ink-2">
                    <input type="checkbox" checked={showTools} onChange={(e) => setShowTools(e.target.checked)} /> Show
                    every tool call
                  </label>
                }
              />
              <TimelineTable events={d.timeline} showTools={showTools} />
            </Card>
            {file && <FileViewer path={file} onClose={() => setFile(null)} />}
          </div>
        );
      }}
    </AsyncView>
  );
}

export function WorkflowsPage({ params }: { params: URLSearchParams }) {
  const query = FILTERS.filter((k) => params.get(k))
    .map((k) => `${k}=${encodeURIComponent(params.get(k)!)}`)
    .join('&');
  const list = useApi<WorkflowSummary[]>(`/api/workflows${query ? `?${query}` : ''}`);
  const agents = useApi<{ cards: AgentCard[]; collector: CollectorStatus }>('/api/agents');
  useLiveReload(list.reload);
  const selected = params.get('id') ?? list.data?.[0]?.workflowId ?? null;
  const exec = params.get('run');

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          One workflow per gated command (/new-requirement, /agentic-test, /heal-tests); agent activity in a session
          without one is grouped per session. Missing steps are shown as not recorded, never as done.
        </p>
        <Freshness state={list} />
      </div>
      {agents.data && <CollectorBanner c={agents.data.collector} />}

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="w-36"
            placeholder="Jira key"
            aria-label="Jira key"
            defaultValue={params.get('jira') ?? ''}
            onKeyDown={(e) => e.key === 'Enter' && setParam(params, 'jira', e.currentTarget.value.trim() || null)}
            onBlur={(e) =>
              e.currentTarget.value.trim() !== (params.get('jira') ?? '') &&
              setParam(params, 'jira', e.currentTarget.value.trim() || null)
            }
          />
          <Select
            aria-label="Agent"
            value={params.get('agent') ?? ''}
            onChange={(e) => setParam(params, 'agent', e.target.value || null)}
          >
            <option value="">Any agent</option>
            {(agents.data?.cards ?? []).map((c) => (
              <option key={c.name} value={c.name}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Workflow status"
            value={params.get('status') ?? ''}
            onChange={(e) => setParam(params, 'status', e.target.value || null)}
          >
            <option value="">Any status</option>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Input
            className="w-44"
            placeholder="Branch"
            aria-label="Branch"
            defaultValue={params.get('branch') ?? ''}
            onKeyDown={(e) => e.key === 'Enter' && setParam(params, 'branch', e.currentTarget.value.trim() || null)}
            onBlur={(e) =>
              e.currentTarget.value.trim() !== (params.get('branch') ?? '') &&
              setParam(params, 'branch', e.currentTarget.value.trim() || null)
            }
          />
          <Input
            className="w-52"
            placeholder="Execution ID"
            aria-label="Execution ID"
            defaultValue={params.get('execution') ?? ''}
            onKeyDown={(e) => e.key === 'Enter' && setParam(params, 'execution', e.currentTarget.value.trim() || null)}
          />
          <label className="flex items-center gap-1.5 text-xs text-ink-2">
            From
            <Input
              type="date"
              className="w-40"
              value={params.get('from') ?? ''}
              onChange={(e) => setParam(params, 'from', e.target.value || null)}
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-ink-2">
            To
            <Input
              type="date"
              className="w-40"
              value={params.get('to') ?? ''}
              onChange={(e) => setParam(params, 'to', e.target.value || null)}
            />
          </label>
          {query && (
            <Button size="sm" variant="ghost" onClick={() => navigate('/workflows')}>
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="self-start">
          <AsyncView state={list}>
            {(rows) =>
              rows.length === 0 ? (
                <EmptyState title={query ? 'No workflow matches these filters' : 'No workflow recorded yet'} />
              ) : (
                <ul className="divide-y divide-border" aria-label="Workflows">
                  {rows.map((w) => (
                    <li key={w.workflowId}>
                      <button
                        className={cn(
                          'w-full cursor-pointer px-4 py-3 text-left hover:bg-surface-2',
                          w.workflowId === selected && 'bg-accent/8',
                        )}
                        aria-current={w.workflowId === selected ? 'true' : undefined}
                        onClick={() => setParam(params, 'id', w.workflowId)}
                      >
                        <p className="truncate text-sm font-medium">{title(w)}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <WorkflowBadge status={w.status} title={w.statusReason} />
                          {w.approvalsPending > 0 && <Badge tone="warning">{w.approvalsPending} pending</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-ink-2">
                          {formatDateTime(w.startedAt)} · {w.executions} agent run(s)
                          {w.branch ? ` · ${w.branch}` : ''}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </AsyncView>
        </Card>
        <div className="min-w-0">
          {selected ? <Detail id={selected} onOpenExec={(id) => setParam(params, 'run', id)} /> : null}
        </div>
      </div>
      {exec && <ExecutionDrawer id={exec} onClose={() => setParam(params, 'run', null)} />}
    </div>
  );
}
