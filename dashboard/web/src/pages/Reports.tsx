import { BarChart3, ExternalLink, FileText, TableIcon } from 'lucide-react';
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AgentAnalytics, ReportFile, RunAnalytics } from '@shared/types';
import { FileViewer } from '../components/FileViewer';
import { AsyncView, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLiveReload, useRunsReload } from '../lib/live';
import { href } from '../lib/router';
import { formatDateTime, formatDuration, formatPercent, formatTokens } from '../lib/utils';

/** Categorical slots in fixed order, by the project's position in playwright.config.ts (never re-assigned). */
const PROJECT_ORDER = ['chromium', 'chromium-isolated', 'firefox', 'webkit', 'mobile-chrome'];
const projectColor = (p: string) => {
  const i = PROJECT_ORDER.indexOf(p);
  return i >= 0 ? `var(--series-${i + 1})` : 'var(--ink-3)';
};

const formatBytes = (n: number | null) =>
  n === null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

function ReportFiles({ files }: { files: ReportFile[] }) {
  const [view, setView] = useState<string | null>(null);
  return (
    <>
      <ul className="divide-y divide-border">
        {files.map((f) => (
          <li key={f.kind} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{f.name}</span>
                <span className="font-mono text-xs text-ink-3">{f.location}</span>
                <Badge tone={f.available ? 'good' : 'muted'}>{f.available ? 'present' : 'not present'}</Badge>
                {f.runId && (
                  <a className="text-xs text-accent hover:underline" href={href('/runs', { run: f.runId })}>
                    from the recorded run
                  </a>
                )}
              </div>
              <p className="text-xs text-ink-2">
                {f.modifiedAt && (
                  <>
                    Written {formatDateTime(f.modifiedAt)} · {formatBytes(f.sizeBytes)}
                  </>
                )}
                {f.summary && (
                  <span className="ml-1">
                    ·{' '}
                    {Object.entries(f.summary)
                      .map(([k, v]) => `${k} ${typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(1) : v}`)
                      .join(', ')}
                  </span>
                )}
              </p>
              {f.note && <p className="text-xs text-warning-ink">{f.note}</p>}
            </div>
            {f.url && (
              <a
                className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                href={f.url}
                target="_blank"
                rel="noreferrer noopener"
                title="Opens in a sandbox: the report cannot reach the dashboard API"
              >
                Open <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
            {f.available && (f.kind === 'traceability' || f.kind === 'jira-results') && (
              <Button size="sm" variant="ghost" onClick={() => setView(f.location)}>
                View
              </Button>
            )}
          </li>
        ))}
      </ul>
      {view && <FileViewer path={view} onClose={() => setView(null)} />}
    </>
  );
}

function PassRateTrend({ data }: { data: RunAnalytics }) {
  const [table, setTable] = useState(false);
  const projects = PROJECT_ORDER.filter((p) => data.runs.some((r) => r.byProject.some((b) => b.project === p)));
  const rows = data.runs.map((r) => {
    const row: Record<string, string | number | null> = { run: formatDateTime(r.startedAt), runId: r.runId };
    for (const p of projects) {
      const b = r.byProject.find((x) => x.project === p);
      const ran = b ? b.passed + b.failed + b.broken : 0;
      row[p] = b && ran ? Math.round((b.passed / ran) * 1000) / 10 : null;
    }
    return row;
  });
  if (data.runs.length < 2)
    return (
      <p className="text-sm text-ink-2">
        A trend needs at least two recorded runs; {data.runs.length} recorded so far. Pass rate per project for the
        recorded run is in the table below.
      </p>
    );
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Button size="sm" variant="ghost" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? (
            <BarChart3 className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <TableIcon className="h-3.5 w-3.5" aria-hidden />
          )}
          {table ? 'Chart' : 'Table'}
        </Button>
      </div>
      {table ? (
        <Table aria-label="Pass rate per run and project">
          <thead>
            <tr>
              <Th>Run</Th>
              {projects.map((p) => (
                <Th key={p} className="text-right">
                  {p}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.runId)}>
                <Td className="text-xs">{r.run}</Td>
                {projects.map((p) => (
                  <Td key={p} className="text-right tabular-nums">
                    {formatPercent(r[p] as number | null)}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <div className="h-72" role="img" aria-label="Pass rate per project over recorded runs">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="run"
                tick={{ fontSize: 11, fill: 'var(--ink-2)' }}
                tickLine={false}
                axisLine={{ stroke: 'var(--border)' }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v: number) => `${v}%`}
                tick={{ fontSize: 11, fill: 'var(--ink-2)' }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                formatter={(v) => (typeof v === 'number' ? `${v.toFixed(1)}%` : '—')}
                contentStyle={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  fontSize: 12,
                }}
                labelStyle={{ color: 'var(--ink)' }}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: 'var(--ink-2)' }} />
              {projects.map((p) => (
                <Line
                  key={p}
                  type="linear"
                  dataKey={p}
                  stroke={projectColor(p)}
                  strokeWidth={2}
                  dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: projectColor(p) }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-1 text-xs text-ink-3">
        Pass rate = passed ÷ (passed + failed + broken). Skipped tests are left out; a gap means the project did not
        run.
      </p>
    </div>
  );
}

function TestTable<T extends { caseId: string | null; title: string; project: string }>({
  rows,
  columns,
  empty,
  label,
}: {
  rows: T[];
  columns: { head: string; cell: (r: T) => React.ReactNode }[];
  empty: string;
  label: string;
}) {
  if (!rows.length) return <p className="px-4 py-3 text-sm text-ink-2">{empty}</p>;
  return (
    <Table aria-label={label}>
      <thead>
        <tr>
          <Th>Test</Th>
          <Th>Project</Th>
          {columns.map((c) => (
            <Th key={c.head} className="text-right">
              {c.head}
            </Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.title}|${r.project}`}>
            <Td className="text-sm">
              {r.caseId ? (
                <a className="font-mono text-xs text-accent hover:underline" href={href('/cases', { id: r.caseId })}>
                  {r.caseId}
                </a>
              ) : null}{' '}
              {r.caseId ? r.title.replace(r.caseId, '').trim() : r.title}
            </Td>
            <Td className="text-xs">{r.project}</Td>
            {columns.map((c) => (
              <Td key={c.head} className="text-right tabular-nums">
                {c.cell(r)}
              </Td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function AgentAnalyticsSection() {
  const state = useApi<AgentAnalytics>('/api/analytics/agents');
  useLiveReload(state.reload);
  return (
    <AsyncView state={state}>
      {(d) =>
        d.events === 0 ? (
          <Card>
            <CardHeader title="Agent analytics" />
            <p className="px-4 py-3 text-sm text-ink-2">
              No agent activity recorded yet. It is recorded by the agent event hook from when it was installed.
            </p>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader
                title="Agent analytics"
                subtitle={`From ${d.events} recorded hook event(s); durations of completed executions only`}
              />
              <Table aria-label="Agent analytics">
                <thead>
                  <tr>
                    <Th>Agent</Th>
                    <Th className="text-right">Executions</Th>
                    <Th className="text-right">Completed</Th>
                    <Th className="text-right">Failed</Th>
                    <Th className="text-right">Success</Th>
                    <Th className="text-right">Median</Th>
                    <Th className="text-right">Average</Th>
                    <Th className="text-right">Tool calls (failed)</Th>
                    <Th className="text-right">Tokens in / out</Th>
                    <Th>Last seen</Th>
                  </tr>
                </thead>
                <tbody>
                  {d.agents.map((a) => (
                    <tr key={a.agentName}>
                      <Td className="text-sm">
                        <a className="text-accent hover:underline" href={href('/agents', { agent: a.agentName })}>
                          {a.agentName}
                        </a>
                        {a.models.length > 0 && <div className="text-xs text-ink-3">{a.models.join(', ')}</div>}
                      </Td>
                      <Td className="text-right tabular-nums">{a.executions}</Td>
                      <Td className="text-right tabular-nums">{a.completed}</Td>
                      <Td className="text-right tabular-nums">{a.failed}</Td>
                      <Td className="text-right tabular-nums">{formatPercent(a.successRate)}</Td>
                      <Td className="text-right tabular-nums">{formatDuration(a.medianDurationMs)}</Td>
                      <Td className="text-right tabular-nums">{formatDuration(a.avgDurationMs)}</Td>
                      <Td className="text-right tabular-nums">
                        {a.toolCalls} ({a.toolFailures})
                      </Td>
                      <Td
                        className="text-right tabular-nums"
                        title={`Reported by ${a.withTokens} of ${a.executions} execution(s)`}
                      >
                        {a.withTokens
                          ? `${formatTokens(a.inputTokens)} / ${formatTokens(a.outputTokens)}`
                          : 'not reported'}
                        {a.withTokens > 0 && a.withTokens < a.executions && (
                          <div className="text-xs text-ink-3">
                            {a.withTokens} of {a.executions} reported
                          </div>
                        )}
                      </Td>
                      <Td className="text-xs">{formatDateTime(a.lastSeen)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <p className="px-4 py-2 text-xs text-ink-3">
                "unknown" = a subagent whose type the hook event did not name. Success = completed ÷ (completed + failed
                + cancelled). Token counts are only what the session reported; they are never estimated.
              </p>
            </Card>
            <Card>
              <CardHeader title="Tool calls" subtitle="All recorded sessions, main thread and subagents" />
              <Table aria-label="Tool calls">
                <thead>
                  <tr>
                    <Th>Tool</Th>
                    <Th className="text-right">Calls</Th>
                    <Th className="text-right">Failed</Th>
                    <Th className="text-right">No end recorded</Th>
                    <Th className="text-right">Average</Th>
                    <Th>Latest failure</Th>
                  </tr>
                </thead>
                <tbody>
                  {d.tools.map((t) => (
                    <tr key={t.toolName}>
                      <Td className="font-mono text-xs break-all">{t.toolName}</Td>
                      <Td className="text-right tabular-nums">{t.calls}</Td>
                      <Td className="text-right tabular-nums">{t.failed}</Td>
                      <Td className="text-right tabular-nums">{t.unfinished}</Td>
                      <Td className="text-right tabular-nums">{formatDuration(t.avgDurationMs)}</Td>
                      <Td className="max-w-md text-xs break-words text-ink-2">
                        {t.lastFailedAt ? (
                          <>
                            {formatDateTime(t.lastFailedAt)}: {t.lastError ?? '(no message)'}
                          </>
                        ) : (
                          '—'
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </>
        )
      }
    </AsyncView>
  );
}

export function ReportsPage() {
  const files = useApi<ReportFile[]>('/api/reports');
  const data = useApi<RunAnalytics>('/api/analytics/runs');
  useRunsReload(files.reload);
  useRunsReload(data.reload);
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          The report files a test run writes, checked on disk now, and what the recorded runs show over time. A file is
          linked to a run only when it was written during that run.
        </p>
        <Freshness state={files} />
      </div>
      <Card>
        <CardHeader title="Report files" subtitle="HTML reports open in a sandboxed tab" />
        <AsyncView state={files}>{(f) => <ReportFiles files={f} />}</AsyncView>
      </Card>
      <AsyncView state={data}>
        {(d) => (
          <>
            <Card>
              <CardHeader title="Pass rate by project" subtitle={`Last ${d.runs.length} recorded run(s)`} />
              <CardBody>
                <PassRateTrend data={d} />
                {d.runs.length === 1 && (
                  <Table aria-label="Pass rate per project" className="mt-2">
                    <thead>
                      <tr>
                        <Th>Project</Th>
                        <Th className="text-right">Passed</Th>
                        <Th className="text-right">Failed + broken</Th>
                        <Th className="text-right">Skipped</Th>
                        <Th className="text-right">Pass rate</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.runs[0].byProject.map((b) => {
                        const ran = b.passed + b.failed + b.broken;
                        return (
                          <tr key={b.project}>
                            <Td>{b.project}</Td>
                            <Td className="text-right tabular-nums">{b.passed}</Td>
                            <Td className="text-right tabular-nums">{b.failed + b.broken}</Td>
                            <Td className="text-right tabular-nums">{b.skipped}</Td>
                            <Td className="text-right tabular-nums">
                              {formatPercent(ran ? (b.passed / ran) * 100 : null)}
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </Table>
                )}
              </CardBody>
            </Card>
            <div className="grid items-start gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader title="Most failing tests" subtitle="Failed or broken, across the recorded runs" />
                <TestTable
                  rows={d.mostFailing}
                  label="Most failing tests"
                  empty="No failures in the recorded runs."
                  columns={[
                    { head: 'Failures', cell: (r) => r.failures },
                    { head: 'Runs', cell: (r) => r.runs },
                  ]}
                />
              </Card>
              <Card>
                <CardHeader title="Flaky tests" subtitle="Passed only after a failed attempt (retries)" />
                <TestTable
                  rows={d.flaky}
                  label="Flaky tests"
                  empty="No flaky result recorded. Local runs have no retries (CI retries twice), so flakiness shows mainly in CI runs."
                  columns={[
                    { head: 'Flaky runs', cell: (r) => r.flakyRuns },
                    { head: 'Runs', cell: (r) => r.runs },
                  ]}
                />
              </Card>
            </div>
            <Card>
              <CardHeader title="Slowest tests" subtitle="Average duration of executed attempts" />
              <TestTable
                rows={d.slowest}
                label="Slowest tests"
                empty="No executed test recorded."
                columns={[
                  { head: 'Average', cell: (r) => formatDuration(r.avgMs) },
                  { head: 'Slowest', cell: (r) => formatDuration(r.maxMs) },
                  { head: 'Runs', cell: (r) => r.runs },
                ]}
              />
            </Card>
          </>
        )}
      </AsyncView>
      <AgentAnalyticsSection />
    </div>
  );
}
