import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentExecutionDetail } from '@shared/types';
import { useApi } from '../lib/api';
import { useLiveReload } from '../lib/live';
import { href } from '../lib/router';
import { formatDateTime, formatDuration, formatTokens } from '../lib/utils';
import { ExecutionBadge, GitStateBadge } from './badges';
import { FileViewer } from './FileViewer';
import { AsyncView } from './states';
import { Badge, Button, Table, Td, Th } from './ui/primitives';

const AGENT_LABEL: Record<string, string> = {
  'test-case-writer': 'Test case writer',
  'playwright-test-planner': 'Planner',
  'playwright-test-generator': 'Generator',
  'playwright-test-healer': 'Healer',
};
export const agentLabel = (name: string) => AGENT_LABEL[name] ?? name;
export const shortTool = (t: string) => t.replace(/^mcp__playwright-test__/, 'mcp:');

function H({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-5 mb-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">{children}</h3>;
}

export function ExecutionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useApi<AgentExecutionDetail>(`/api/agents/executions/${encodeURIComponent(id)}`);
  useLiveReload(state.reload);
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !file && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, file]);

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} aria-hidden />
      <aside
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-3xl flex-col border-l border-border bg-surface shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Agent execution ${id}`}
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-3">
          <span className="truncate font-mono text-xs">{id}</span>
          <Button size="icon" variant="ghost" className="ml-auto" onClick={onClose} aria-label="Close execution">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <AsyncView state={state}>
            {(e) => (
              <div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{agentLabel(e.agentName)}</h2>
                  <ExecutionBadge status={e.status} title={e.statusReason} />
                </div>
                {e.taskSummary && <p className="mt-1 text-sm text-ink-2">{e.taskSummary}</p>}
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-ink-2">Workflow</dt>
                  <dd>
                    {e.workflowId ? (
                      <a
                        className="font-mono text-xs text-accent hover:underline"
                        href={href('/workflows', { id: e.workflowId })}
                      >
                        {e.workflowId}
                      </a>
                    ) : (
                      '—'
                    )}
                    {e.jiraIssueId && <Badge className="ml-2">{e.jiraIssueId}</Badge>}
                  </dd>
                  <dt className="text-ink-2">Subagent ID</dt>
                  <dd className="font-mono text-xs">{e.agentId ?? '— (start not recorded)'}</dd>
                  <dt className="text-ink-2">Started</dt>
                  <dd title={e.startedAt ?? undefined}>{formatDateTime(e.startedAt)}</dd>
                  <dt className="text-ink-2">Ended</dt>
                  <dd title={e.endedAt ?? undefined}>{formatDateTime(e.endedAt)}</dd>
                  <dt className="text-ink-2">Duration</dt>
                  <dd>{formatDuration(e.durationMs)}</dd>
                  <dt className="text-ink-2">Tool calls</dt>
                  <dd>
                    {e.toolCalls} ({e.toolFailures} failed, {e.retries} retried)
                  </dd>
                  <dt className="text-ink-2">Tokens</dt>
                  <dd>
                    {e.inputTokens === null ? (
                      <span className="text-ink-3">
                        not recorded (only read from the subagent transcript when it stops)
                      </span>
                    ) : (
                      <>
                        in {formatTokens(e.inputTokens)} · out {formatTokens(e.outputTokens)} · cache read{' '}
                        {formatTokens(e.cacheReadTokens)} · cache write {formatTokens(e.cacheCreationTokens)}
                        {e.model && <span className="text-ink-3"> · {e.model}</span>}
                      </>
                    )}
                  </dd>
                  {e.statusReason && (
                    <>
                      <dt className="text-ink-2">Note</dt>
                      <dd className="text-ink-2">{e.statusReason}</dd>
                    </>
                  )}
                  {e.lastError && (
                    <>
                      <dt className="text-ink-2">Last error</dt>
                      <dd className="text-critical-ink">{e.lastError}</dd>
                    </>
                  )}
                </dl>

                <H>Generated or changed files</H>
                {e.artifacts.length === 0 ? (
                  <p className="text-sm text-ink-2">No file writes recorded.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {e.artifacts.map((a) => (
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
                      </li>
                    ))}
                  </ul>
                )}

                <H>Pages visited (Playwright MCP)</H>
                {e.pagesVisited.length ? (
                  <ul className="list-disc pl-5 font-mono text-xs">
                    {e.pagesVisited.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-2">None recorded.</p>
                )}

                <H>Repository files inspected</H>
                {e.filesRead.length ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {e.filesRead.map((p) => (
                      <li key={p}>
                        <Badge tone={p.startsWith('src/pages/') ? 'accent' : 'neutral'} className="font-mono">
                          {p}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-2">None recorded.</p>
                )}

                <H>Tool calls ({e.tools.length})</H>
                {e.tools.length === 0 ? (
                  <p className="text-sm text-ink-2">No tool call recorded for this agent.</p>
                ) : (
                  <Table aria-label="Tool calls">
                    <thead>
                      <tr>
                        <Th>Time</Th>
                        <Th>Tool</Th>
                        <Th>Status</Th>
                        <Th className="text-right">Duration</Th>
                        <Th>Detail</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.tools.map((t) => (
                        <tr key={t.toolExecutionId}>
                          <Td
                            className="text-xs whitespace-nowrap text-ink-2"
                            title={t.startedAt ?? t.endedAt ?? undefined}
                          >
                            {formatDateTime(t.startedAt ?? t.endedAt)}
                          </Td>
                          <Td className="font-mono text-xs">{shortTool(t.toolName)}</Td>
                          <Td>
                            <ExecutionBadge status={t.status === 'started' ? 'running' : t.status} />
                          </Td>
                          <Td className="text-right text-xs tabular-nums">{formatDuration(t.durationMs)}</Td>
                          <Td className="max-w-80 text-xs break-words">
                            {t.inputSummary}
                            {t.errorMessage && <p className="text-critical-ink">{t.errorMessage}</p>}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </div>
            )}
          </AsyncView>
        </div>
      </aside>
      {file && <FileViewer path={file} onClose={() => setFile(null)} />}
    </>
  );
}
