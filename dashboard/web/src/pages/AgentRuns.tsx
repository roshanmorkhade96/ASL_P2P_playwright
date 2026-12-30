// Agent Execution Manager: every agent run started from the dashboard, newest first. Runs started in Claude Code
// directly are in AI Agent Operations and the Agent Workflow Timeline (the event hook records both kinds).
import type { AgentRunInfo, AgentRunsState } from '@shared/types';
import { useState } from 'react';
import { AgentRunBadge, AgentRunDrawer, duration } from '../components/AgentRunControl';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Input, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useAgentRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime } from '../lib/utils';

interface Listing {
  state: AgentRunsState;
  canStart: boolean;
  runs: AgentRunInfo[];
}

export function AgentRunsPage({ params }: { params: URLSearchParams }) {
  const reqId = params.get('req');
  const state = useApi<Listing>(`/api/agent-runs?limit=300${reqId ? `&reqId=${encodeURIComponent(reqId)}` : ''}`);
  useAgentRunsReload(state.reload, null, 500);
  const [open, setOpen] = useState<string | null>(params.get('id'));

  return (
    <div className="space-y-4 p-6">
      <AsyncView state={state}>
        {(d) => (
          <>
            <Card>
              <CardHeader
                title="Agent Execution Manager"
                subtitle="Agent commands started from Requirement Studio run in Claude Code on this machine, one at a time, with fixed commands and a per-command allow-list. Nothing they ask is answered for you: a run that needs a person stops and says so."
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-2 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-ink-2">Status</span>
                  {d.state.enabled ? <Badge tone="good">Available</Badge> : <Badge tone="warning">Unavailable</Badge>}
                  {d.state.reason && <span className="text-ink-2">{d.state.reason}</span>}
                  {d.state.enabled && (
                    <span className="text-ink-3">
                      · timeout {d.state.timeoutMinutes} min
                      {d.state.maxBudgetUsd ? ` · budget $${d.state.maxBudgetUsd} per run` : ''}
                    </span>
                  )}
                </p>
                {d.state.active && (
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-ink-2">Active now</span>
                    <AgentRunBadge status={d.state.active.status} />
                    <button
                      className="cursor-pointer font-mono text-xs text-accent hover:underline"
                      onClick={() => setOpen(d.state.active!.agentRunId)}
                    >
                      {d.state.active.command} {d.state.active.reqId}
                    </button>
                    <span className="text-ink-3">started by {d.state.active.requestedBy}</span>
                  </p>
                )}
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const raw = new FormData(e.currentTarget).get('req');
                    const v = typeof raw === 'string' ? raw.trim() : '';
                    navigate('/agent-runs', { req: v || null }, true);
                  }}
                >
                  <Input
                    name="req"
                    aria-label="Filter by requirement"
                    placeholder="Filter by requirement, e.g. REQ-2026-001"
                    defaultValue={reqId ?? ''}
                    className="max-w-xs"
                  />
                </form>
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title={`Execution history (${d.runs.length})`}
                subtitle="Kept for every run; never deleted."
              />
              <CardBody>
                {d.runs.length === 0 ? (
                  <EmptyState title="No agent run started from the dashboard yet">
                    Open a requirement in Requirement Studio: the Test plan and Test cases tabs have a Start button once
                    their stage is ready.
                  </EmptyState>
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <Th>Status</Th>
                        <Th>Command</Th>
                        <Th>Requirement</Th>
                        <Th>Started by</Th>
                        <Th>Started</Th>
                        <Th>Duration</Th>
                        <Th>Files changed</Th>
                        <Th>Refused</Th>
                        <Th />
                      </tr>
                    </thead>
                    <tbody>
                      {d.runs.map((r) => (
                        <tr key={r.agentRunId}>
                          <Td>
                            <AgentRunBadge status={r.status} />
                          </Td>
                          <Td className="font-mono text-xs">{r.command}</Td>
                          <Td>
                            <a className="text-accent hover:underline" href={href('/requirements', { id: r.reqId })}>
                              {r.reqId}
                            </a>
                          </Td>
                          <Td>{r.requestedBy}</Td>
                          <Td className="whitespace-nowrap">{formatDateTime(r.requestedAt)}</Td>
                          <Td>{duration(r.durationMs)}</Td>
                          <Td>{r.status === 'running' ? '…' : r.filesChanged.length}</Td>
                          <Td>
                            {r.permissionDenials.length ? (
                              <Badge tone={r.permissionDenials.some((x) => x.needsPerson) ? 'warning' : 'neutral'}>
                                {r.permissionDenials.length}
                              </Badge>
                            ) : (
                              '0'
                            )}
                          </Td>
                          <Td>
                            <button
                              className="cursor-pointer text-accent hover:underline"
                              onClick={() => setOpen(r.agentRunId)}
                            >
                              Details
                            </button>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </CardBody>
            </Card>
          </>
        )}
      </AsyncView>
      {open && <AgentRunDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
