import { AlertTriangle, Bot } from 'lucide-react';
import type { AgentCard, AgentExecution, CollectorStatus } from '@shared/types';
import { ExecutionBadge } from '../components/badges';
import { ExecutionDrawer, agentLabel } from '../components/ExecutionDrawer';
import { AsyncView, EmptyState, Freshness, NotAvailable } from '../components/states';
import { Button, Card, CardBody, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLiveReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime, formatDuration, formatTokens, timeAgo } from '../lib/utils';

const STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled', 'unknown'];

function setParam(params: URLSearchParams, key: string, value: string | null) {
  const next = Object.fromEntries(params.entries());
  if (value) next[key] = value;
  else delete next[key];
  navigate('/agents', next);
}

export function CollectorBanner({ c }: { c: CollectorStatus }) {
  if (!c.hookInstalled)
    return (
      <NotAvailable title="The agent event hook is not installed">
        Add <span className="font-mono">.claude/hooks/agent-events.mjs</span> to{' '}
        <span className="font-mono">.claude/settings.json</span> (see dashboard/README.md). Until then no agent activity
        is recorded and nothing is shown here.
      </NotAvailable>
    );
  if (c.totalEvents === 0)
    return (
      <NotAvailable title="No agent activity recorded yet">
        The hook is installed. Events appear here as soon as a Claude Code session in this repository runs a subagent, a
        gate question or a gated command (/new-requirement, /agentic-test, /heal-tests).
      </NotAvailable>
    );
  if (c.lastIngestError)
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-md border border-critical/40 bg-critical/8 p-3 text-sm"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 text-critical-ink" aria-hidden />
        <span>
          {c.ingestErrors} spool line(s) could not be read. Latest: {c.lastIngestError}
        </span>
      </div>
    );
  return null;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ink-2">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </>
  );
}

function AgentCardView({ a, onOpen }: { a: AgentCard; onOpen: (id: string) => void }) {
  const shown = a.current ?? a.last;
  return (
    <Card className="flex flex-col">
      <CardHeader
        title={a.label}
        subtitle={a.role}
        actions={<ExecutionBadge status={a.status} title={shown?.statusReason} />}
      />
      <CardBody className="flex-1">
        <p className="mb-2 font-mono text-xs text-ink-3">{a.name}</p>
        {!shown ? (
          <p className="text-sm text-ink-2">No execution of this agent has been recorded.</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <Field label={a.current ? 'Current task' : 'Last task'}>
              {shown.taskSummary ?? <span className="text-ink-3">not recorded</span>}
            </Field>
            <Field label="Last result">
              <ExecutionBadge status={shown.status} title={shown.statusReason} />
            </Field>
            <Field label="Jira">{shown.jiraIssueId ?? '—'}</Field>
            <Field label="Workflow">
              {shown.workflowId ? (
                <a
                  className="font-mono text-xs text-accent hover:underline"
                  href={href('/workflows', { id: shown.workflowId })}
                >
                  {shown.workflowId.slice(0, 22)}…
                </a>
              ) : (
                '—'
              )}
            </Field>
            <Field label="Execution">
              <button
                className="cursor-pointer font-mono text-xs text-accent hover:underline"
                onClick={() => onOpen(shown.executionId)}
              >
                {shown.executionId.slice(0, 26)}
              </button>
            </Field>
            <Field label="Started">
              <span title={shown.startedAt ?? undefined}>{formatDateTime(shown.startedAt)}</span>
            </Field>
            <Field label="Ended">
              <span title={shown.endedAt ?? undefined}>{shown.endedAt ? formatDateTime(shown.endedAt) : '—'}</span>
            </Field>
            <Field label="Duration">{formatDuration(shown.durationMs)}</Field>
            <Field label="Tool calls">
              {shown.toolCalls} · {shown.retries} retries
            </Field>
            {shown.lastError && (
              <Field label="Latest error">{<span className="text-critical-ink">{shown.lastError}</span>}</Field>
            )}
          </dl>
        )}
      </CardBody>
      <div className="border-t border-border px-4 py-2.5 text-xs text-ink-2">
        {a.totals.runs} run(s): {a.totals.completed} completed, {a.totals.failed} failed, {a.totals.cancelled}{' '}
        cancelled, {a.totals.unknown} unknown · avg {formatDuration(a.totals.avgDurationMs)}
        <button
          className="ml-2 cursor-pointer text-accent hover:underline"
          onClick={() => navigate('/agents', { agent: a.name })}
        >
          show runs
        </button>
      </div>
    </Card>
  );
}

function ExecutionsTable({ rows, onOpen }: { rows: AgentExecution[]; onOpen: (id: string) => void }) {
  if (!rows.length) return <EmptyState title="No executions match these filters" />;
  return (
    <Table aria-label="Agent executions">
      <thead>
        <tr>
          <Th>Started</Th>
          <Th>Agent</Th>
          <Th>Status</Th>
          <Th>Task</Th>
          <Th>Jira</Th>
          <Th className="text-right">Duration</Th>
          <Th className="text-right">Tools</Th>
          <Th className="text-right">Retries</Th>
          <Th className="text-right">Tokens out</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => (
          <tr
            key={e.executionId}
            className="cursor-pointer hover:bg-surface-2"
            tabIndex={0}
            onClick={() => onOpen(e.executionId)}
            onKeyDown={(k) => k.key === 'Enter' && onOpen(e.executionId)}
            aria-label={`Open execution ${e.executionId}`}
          >
            <Td className="text-xs whitespace-nowrap" title={e.startedAt ?? undefined}>
              {formatDateTime(e.startedAt)}
            </Td>
            <Td className="whitespace-nowrap">{agentLabel(e.agentName)}</Td>
            <Td>
              <ExecutionBadge status={e.status} title={e.statusReason} />
            </Td>
            <Td className="max-w-96 truncate">{e.taskSummary ?? '—'}</Td>
            <Td>{e.jiraIssueId ?? '—'}</Td>
            <Td className="text-right tabular-nums">{formatDuration(e.durationMs)}</Td>
            <Td className="text-right tabular-nums">{e.toolCalls}</Td>
            <Td className="text-right tabular-nums">{e.retries}</Td>
            <Td className="text-right tabular-nums">{formatTokens(e.outputTokens)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function AgentsPage({ params }: { params: URLSearchParams }) {
  const overview = useApi<{ cards: AgentCard[]; collector: CollectorStatus }>('/api/agents');
  const filters = ['agent', 'status', 'from', 'to'] as const;
  const query = filters
    .filter((k) => params.get(k))
    .map((k) => `${k}=${encodeURIComponent(params.get(k)!)}`)
    .join('&');
  const list = useApi<AgentExecution[]>(`/api/agents/executions${query ? `?${query}` : ''}`);
  const reload = () => {
    overview.reload();
    list.reload();
  };
  useLiveReload(reload);
  const openId = params.get('execution');
  const open = (id: string) => setParam(params, 'execution', id);

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Status comes only from recorded hook events. An agent with no recorded run says so; a run whose end was never
          recorded is shown as Unknown. Subagents never ask the user: gate questions belong to the workflow (see the
          timeline).
        </p>
        <Freshness state={{ ...overview, reload }} />
      </div>

      <AsyncView state={overview}>
        {(o) => (
          <>
            <CollectorBanner c={o.collector} />
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
              {o.cards.map((a) => (
                <AgentCardView key={a.name} a={a} onOpen={open} />
              ))}
            </div>
          </>
        )}
      </AsyncView>

      <Card>
        <CardHeader title="Executions" subtitle="Newest first. Click a row for its tool calls, files and pages." />
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Select
            aria-label="Agent"
            value={params.get('agent') ?? ''}
            onChange={(e) => setParam(params, 'agent', e.target.value || null)}
          >
            <option value="">All agents</option>
            {(overview.data?.cards ?? []).map((c) => (
              <option key={c.name} value={c.name}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Status"
            value={params.get('status') ?? ''}
            onChange={(e) => setParam(params, 'status', e.target.value || null)}
          >
            <option value="">Any status</option>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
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
            <Button size="sm" variant="ghost" onClick={() => navigate('/agents')}>
              Clear filters
            </Button>
          )}
        </div>
        <AsyncView state={list}>{(rows) => <ExecutionsTable rows={rows} onOpen={open} />}</AsyncView>
      </Card>

      {overview.data && overview.data.collector.totalEvents > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <Bot className="h-3.5 w-3.5" aria-hidden /> {overview.data.collector.totalEvents} events recorded · latest{' '}
          {timeAgo(overview.data.collector.lastEventAt)}
        </p>
      )}

      {openId && <ExecutionDrawer id={openId} onClose={() => setParam(params, 'execution', null)} />}
    </div>
  );
}
