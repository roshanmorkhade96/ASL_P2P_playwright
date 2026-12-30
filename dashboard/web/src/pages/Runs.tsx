import { AlertTriangle, CloudDownload, ExternalLink, Play, RefreshCw, ShieldAlert, Square } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  CiImportResult,
  CiImportStatus,
  RunDetail,
  RunnerCase,
  RunnerState,
  RunPlan,
  RunSummary,
} from '@shared/types';
import { ResultBadge, TriggerBadge } from '../components/badges';
import { ResultDrawer } from '../components/ResultDrawer';
import { StatusBar, StatusLegend } from '../components/StatusBar';
import { AsyncView, EmptyState, Freshness, NotAvailable } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { apiPost, ApiError, useApi, useNow } from '../lib/api';
import { useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration, formatPercent } from '../lib/utils';

function setParam(params: URLSearchParams, changes: Record<string, string | null>) {
  const next: Record<string, string> = Object.fromEntries(params.entries());
  for (const [k, v] of Object.entries(changes)) {
    if (v) next[k] = v;
    else delete next[k];
  }
  navigate('/runs', next);
}

// ---------------------------------------------------------------------------------------------------------------
// CI import
// ---------------------------------------------------------------------------------------------------------------

const OUTCOME: Record<CiImportResult['outcome'], { tone: 'good' | 'muted' | 'critical'; label: string }> = {
  imported: { tone: 'good', label: 'Imported' },
  'no-artifacts': { tone: 'muted', label: 'No report' },
  'no-results': { tone: 'muted', label: 'No results' },
  expired: { tone: 'muted', label: 'Expired' },
  error: { tone: 'critical', label: 'Failed' },
};

function CiImportPanel({ onImported }: { onImported: () => void }) {
  const state = useApi<CiImportStatus & { running: boolean }>('/api/ci/import');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<CiImportResult[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The scheduled update imports runs in the background: show its result when it does.
  useRunsReload(state.reload);
  const refresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await apiPost('/api/github/sync');
      state.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<{ results: CiImportResult[] }>('/api/ci/import', { limit: 5 });
      setLast(r.results);
      onImported();
      state.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title="Results from GitHub Actions"
        subtitle="Imported from the report artifacts of finished workflow runs: automatically, or on request"
      />
      <AsyncView state={state}>
        {(s) =>
          !s.configured ? (
            <div className="p-4">
              <NotAvailable title="GitHub is not configured">
                {s.reason ?? 'Set GITHUB_TOKEN in .env.'} CI results are read from the runs' artifacts with that token.
              </NotAvailable>
            </div>
          ) : (
            <CardBody className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  <span className="font-medium tabular-nums">{s.imported}</span> CI run(s) in the history ·{' '}
                  <span className="font-medium tabular-nums">{s.pending}</span> finished run(s) not looked at yet
                </span>
                <Button
                  size="sm"
                  onClick={() => void refresh()}
                  disabled={refreshing || busy || s.running}
                  title="List the newest workflow runs from GitHub"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} aria-hidden />
                  {refreshing ? 'Refreshing…' : 'Refresh from GitHub'}
                </Button>
                <Button size="sm" onClick={() => void run()} disabled={busy || s.running || s.pending === 0}>
                  <CloudDownload className="h-3.5 w-3.5" aria-hidden />
                  {busy || s.running ? 'Importing…' : `Import the next ${Math.min(5, s.pending) || 5}`}
                </Button>
              </div>
              {s.autoSync ? (
                <p className="text-xs text-ink-2">
                  Updates automatically every {s.autoSync.intervalMinutes} minutes while the dashboard runs
                  {s.autoSync.lastAt ? (
                    <>
                      {' '}
                      · last {formatDateTime(s.autoSync.lastAt)}:{' '}
                      <span className={s.autoSync.lastOk === false ? 'text-critical-ink' : undefined}>
                        {s.autoSync.lastMessage}
                      </span>
                    </>
                  ) : null}
                  {s.autoSync.nextAt ? <> · next {formatDateTime(s.autoSync.nextAt)}</> : null}
                </p>
              ) : (
                <p className="text-xs text-ink-2">Automatic updates are off (DASHBOARD_CI_SYNC=off).</p>
              )}
              <p className="text-xs text-ink-2">
                {s.listedAt ? (
                  <>Works from the workflow runs listed by the last GitHub Refresh ({formatDateTime(s.listedAt)}).</>
                ) : (
                  <>No workflow run listed yet: click Refresh from GitHub first.</>
                )}{' '}
                Downloads only (GET); screenshots and traces stay in GitHub, until the artifact expires.
              </p>
              {error && (
                <p role="alert" className="text-sm text-critical-ink">
                  {error}
                </p>
              )}
              {(last ?? s.recent).length > 0 && (
                <details open={!!last}>
                  <summary className="cursor-pointer text-xs text-ink-2">
                    {last ? 'This import' : 'Recent imports'}
                  </summary>
                  <Table aria-label="CI import results" className="mt-1">
                    <tbody>
                      {(last ?? s.recent).map((r) => (
                        <tr key={r.runId}>
                          <Td className="text-xs whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
                          <Td className="text-xs">
                            {r.url ? (
                              <a
                                className="text-accent hover:underline"
                                href={r.url}
                                target="_blank"
                                rel="noreferrer noopener"
                              >
                                {r.workflow ?? r.ciRunId}
                              </a>
                            ) : (
                              (r.workflow ?? r.ciRunId)
                            )}
                          </Td>
                          <Td>
                            <Badge tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Badge>
                          </Td>
                          <Td className="text-xs text-ink-2">
                            {r.outcome === 'imported' ? (
                              <a className="text-accent hover:underline" href={href('/runs', { run: r.runId })}>
                                {r.message}
                              </a>
                            ) : (
                              r.message
                            )}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </details>
              )}
            </CardBody>
          )
        }
      </AsyncView>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Run control
// ---------------------------------------------------------------------------------------------------------------

function CasePicker({
  cases,
  project,
  selected,
  onChange,
}: {
  cases: RunnerCase[];
  project: string;
  selected: Set<string>;
  onChange: (s: Set<string>) => void;
}) {
  const [q, setQ] = useState('');
  const [feature, setFeature] = useState('');
  const [priority, setPriority] = useState('');
  const features = useMemo(() => [...new Set(cases.map((c) => c.feature))].sort(), [cases]);
  const shown = cases.filter(
    (c) =>
      c.tests.some((t) => t.projects.includes(project)) &&
      (!feature || c.feature === feature) &&
      (!priority || (c.priority ?? '') === priority) &&
      (!q || `${c.caseId} ${c.title}`.toLowerCase().includes(q.toLowerCase())),
  );
  const allShown = shown.length > 0 && shown.every((c) => selected.has(c.caseId));
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="w-56"
          placeholder="Search cases"
          aria-label="Search cases"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Feature" value={feature} onChange={(e) => setFeature(e.target.value)}>
          <option value="">All features</option>
          {features.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </Select>
        <Select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Any priority</option>
          {['High', 'Medium', 'Low'].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Select>
        <Button
          size="sm"
          onClick={() => {
            const next = new Set(selected);
            for (const c of shown) {
              if (allShown) next.delete(c.caseId);
              else next.add(c.caseId);
            }
            onChange(next);
          }}
          disabled={!shown.length}
        >
          {allShown ? 'Clear shown' : `Select shown (${shown.length})`}
        </Button>
        <span className="text-xs text-ink-2">{selected.size} selected</span>
      </div>
      <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-border">
        {shown.length === 0 ? (
          <p className="p-3 text-sm text-ink-2">No Approved or Automated case with a test in {project} matches.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((c) => {
              const data = c.tests.some((t) => t.projects.includes(project) && t.changesData);
              return (
                <li key={c.caseId}>
                  <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm hover:bg-surface-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected.has(c.caseId)}
                      onChange={() => toggle(c.caseId)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-xs">{c.caseId}</span> {c.title}
                      <span className="ml-2 text-xs text-ink-3">{c.feature}</span>
                    </span>
                    {data && (
                      <Badge tone="warning" title="At least one of its tests changes shared demo data">
                        changes data
                      </Badge>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function PlanView({ plan }: { plan: RunPlan }) {
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="font-medium">{plan.tests.length}</span> test(s) in <Badge tone="neutral">{plan.project}</Badge>
      </p>
      <p className="rounded-md bg-surface-2 p-2 font-mono text-xs break-all">{plan.command}</p>
      <ul className="space-y-1">
        {plan.warnings.map((w) => (
          <li key={w} className="flex gap-1.5 text-xs text-ink-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-ink" aria-hidden />
            {w}
          </li>
        ))}
      </ul>
      <details>
        <summary className="cursor-pointer text-xs text-accent">Tests that will run</summary>
        <ul className="mt-1 max-h-48 overflow-y-auto text-xs">
          {plan.tests.map((t) => (
            <li key={`${t.file}|${t.title}`}>
              {t.title} <span className="text-ink-3">{t.file}</span>
              {t.changesData && <span className="ml-1 text-warning-ink">· changes data</span>}
            </li>
          ))}
        </ul>
      </details>
      {plan.excludedDataTests.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-ink-2">
            Left out because they change shared data ({plan.excludedDataTests.length})
          </summary>
          <ul className="mt-1 text-xs text-ink-3">
            {plan.excludedDataTests.map((t) => (
              <li key={`${t.file}|${t.title}`}>{t.title}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ActiveRun({ state, onCancel, busy }: { state: RunnerState; onCancel: () => void; busy: boolean }) {
  const now = useNow(1000);
  const run = state.active ?? state.last;
  if (!run) return null;
  const running = run.status === 'running';
  return (
    <div className="mt-4 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{running ? 'Running' : 'Last dashboard run'}</span>
        <Badge
          tone={
            running
              ? 'accent'
              : run.status === 'finished' && run.exitCode === 0
                ? 'good'
                : run.status === 'finished'
                  ? 'critical'
                  : 'warning'
          }
        >
          {running ? 'running' : run.status === 'finished' ? `exit ${run.exitCode}` : run.status}
        </Badge>
        <Badge tone="neutral">{run.project}</Badge>
        <span className="text-xs text-ink-2">
          {run.caseIds.length} case(s) · started {formatDateTime(run.startedAt)} ·{' '}
          {running && run.startedAt
            ? formatDuration(now - Date.parse(run.startedAt))
            : run.endedAt && run.startedAt
              ? formatDuration(Date.parse(run.endedAt) - Date.parse(run.startedAt))
              : ''}
        </span>
        {run.allowData && <Badge tone="warning">data changes allowed</Badge>}
        {running && (
          <Button size="sm" className="ml-auto" onClick={onCancel} disabled={busy}>
            <Square className="h-3.5 w-3.5" aria-hidden /> Cancel run
          </Button>
        )}
        {!running && run.runId && (
          <a className="ml-auto text-xs text-accent hover:underline" href={href('/runs', { run: run.runId })}>
            Open recorded run
          </a>
        )}
      </div>
      {run.error && <p className="mt-1 text-xs text-critical-ink">{run.error}</p>}
      <pre
        className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-2 p-2 text-xs whitespace-pre-wrap"
        aria-live="polite"
      >
        {run.output.length ? run.output.join('\n') : running ? 'Waiting for output…' : 'No output recorded.'}
      </pre>
    </div>
  );
}

/** `preselect`: case IDs from a link (Change Impact, Suite Control Center). They are only ticked; nothing runs until
 *  Preview and Start. `suiteId`: the suite the link came from, recorded with the run. */
function RunnerPanel({ preselect, suiteId = null }: { preselect: string[]; suiteId?: string | null }) {
  const runner = useApi<RunnerState & { testListError: string | null }>('/api/runner');
  const cases = useApi<RunnerCase[]>('/api/runner/cases');
  useRunsReload(runner.reload);
  const active = runner.data?.active?.status === 'running';
  // Poll for output while a run is active (the live stream only says when it starts and ends).
  useEffect(() => {
    if (!active) return;
    const t = setInterval(runner.reload, 1500);
    return () => clearInterval(t);
  }, [active, runner.reload]);

  const [open, setOpen] = useState(false);
  const [project, setProject] = useState('chromium');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allowData, setAllowData] = useState(false);
  const [plan, setPlan] = useState<RunPlan | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tick the cases a link asked for, once the selectable cases are known (unknown or non-runnable IDs are ignored).
  const preselectKey = preselect.join(',');
  const [applied, setApplied] = useState<string | null>(null);
  if (preselectKey && applied !== preselectKey && cases.data) {
    // Adjusting state while rendering (React's pattern for "state derived from a changed prop"); runs once per link.
    const known = new Set(cases.data.map((c) => c.caseId));
    setApplied(preselectKey);
    setSelected(new Set(preselectKey.split(',').filter((id) => known.has(id))));
    setOpen(true);
  }

  // Any change to the request invalidates the preview and the confirmation.
  const reset = () => {
    setPlan(null);
    setAck(false);
    setError(null);
  };
  const request = { project, caseIds: [...selected], allowDataChanges: allowData };
  const preview = async () => {
    setBusy(true);
    setError(null);
    try {
      setPlan(await apiPost<RunPlan>('/api/runner/plan', request));
    } catch (e) {
      setPlan(null);
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/runner/start', {
        ...request,
        confirm: true,
        confirmDataTests: plan.dataTests.map((t) => t.title),
        ...(suiteId ? { suiteId } : {}),
      });
      reset();
      runner.reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await apiPost('/api/runner/cancel');
      runner.reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const s = runner.data;
  return (
    <Card>
      <CardHeader
        title="Run tests"
        subtitle="Approved or Automated cases only. Nothing runs until you preview and confirm."
        actions={
          <Button size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Hide' : 'Set up a run'}
          </Button>
        }
      />
      <CardBody>
        {!s ? (
          <p className="text-sm text-ink-2">Loading…</p>
        ) : !s.enabled ? (
          <NotAvailable title="Running tests is disabled">{s.reason}</NotAvailable>
        ) : (
          <>
            {s.externalRunActive && (
              <p className="mb-2 flex items-center gap-1.5 text-sm text-warning-ink">
                <AlertTriangle className="h-4 w-4" aria-hidden /> Another test run is writing allure-results/ right now.
                Wait for it to finish.
              </p>
            )}
            {open && !active && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-sm">
                    Project
                    <Select
                      value={project}
                      onChange={(e) => {
                        setProject(e.target.value);
                        reset();
                      }}
                    >
                      {s.projects.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </Select>
                  </label>
                  <label className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={allowData}
                      onChange={(e) => {
                        setAllowData(e.target.checked);
                        reset();
                      }}
                    />
                    Include tests that change shared demo data
                  </label>
                </div>
                <AsyncView state={cases}>
                  {(list) => (
                    <CasePicker
                      cases={list}
                      project={project}
                      selected={selected}
                      onChange={(next) => {
                        setSelected(next);
                        reset();
                      }}
                    />
                  )}
                </AsyncView>
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void preview()} disabled={busy || selected.size === 0}>
                    Preview run
                  </Button>
                  {error && <span className="text-sm text-critical-ink">{error}</span>}
                </div>
                {plan && (
                  <div
                    className={cn('rounded-md border p-3', plan.dataTests.length ? 'border-warning' : 'border-border')}
                  >
                    <PlanView plan={plan} />
                    {plan.dataTests.length > 0 && (
                      <div className="mt-3 rounded-md bg-warning/10 p-2.5 text-sm">
                        <p className="flex items-center gap-1.5 font-medium">
                          <ShieldAlert className="h-4 w-4 text-warning-ink" aria-hidden /> These {plan.dataTests.length}{' '}
                          test(s) create or change records on the shared demo environment:
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-xs">
                          {plan.dataTests.map((t) => (
                            <li key={`${t.file}|${t.title}`}>{t.title}</li>
                          ))}
                        </ul>
                        <label className="mt-2 flex items-center gap-1.5">
                          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I understand
                          other people see these changes and they cannot be undone from here.
                        </label>
                      </div>
                    )}
                    <Button
                      variant="primary"
                      className="mt-3"
                      onClick={() => void start()}
                      disabled={busy || (plan.dataTests.length > 0 && !ack)}
                    >
                      <Play className="h-4 w-4" aria-hidden /> Start run ({plan.tests.length} test
                      {plan.tests.length === 1 ? '' : 's'})
                    </Button>
                  </div>
                )}
              </div>
            )}
            {!open && !s.active && !s.last && (
              <p className="text-sm text-ink-2">
                No run has been started from the dashboard. Runs from the terminal are recorded automatically.
              </p>
            )}
            <ActiveRun state={s} onCancel={() => void cancel()} busy={busy} />
          </>
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// History and detail
// ---------------------------------------------------------------------------------------------------------------

function RunsTable({
  runs,
  selected,
  params,
}: {
  runs: RunSummary[];
  selected: string | null;
  params: URLSearchParams;
}) {
  if (!runs.length)
    return (
      <EmptyState title="No run recorded yet">
        Runs are recorded from allure-results/ when a test run finishes while the dashboard is running. Earlier runs
        whose results were cleared cannot be recovered.
      </EmptyState>
    );
  return (
    <Table aria-label="Recorded runs">
      <thead>
        <tr>
          <Th>Started (local)</Th>
          <Th>Started by</Th>
          <Th>Build</Th>
          <Th>Projects</Th>
          <Th className="w-48">Results</Th>
          <Th className="text-right">Pass rate</Th>
          <Th className="text-right">Duration</Th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => (
          <tr
            key={r.runId}
            className={cn('cursor-pointer hover:bg-surface-2', r.runId === selected && 'bg-accent/8')}
            onClick={() => setParam(params, { run: r.runId, result: null, rstatus: null, rproject: null, rq: null })}
          >
            <Td className="text-sm whitespace-nowrap">
              <a
                href={href('/runs', { run: r.runId })}
                className="text-accent hover:underline"
                onClick={(e) => e.stopPropagation()}
                title={r.runId}
              >
                {formatDateTime(r.startedAt)}
              </a>
              {r.status === 'interrupted' && (
                <Badge tone="warning" className="ml-1">
                  cancelled
                </Badge>
              )}
            </Td>
            <Td>
              <TriggerBadge trigger={r.trigger} />
            </Td>
            <Td className="text-xs whitespace-nowrap">
              <BuildLabel run={r} />
            </Td>
            <Td className="text-xs">{r.projects.join(', ')}</Td>
            <Td>
              <StatusBar counts={r} label={`Run ${formatDateTime(r.startedAt)}`} />
              <p className="mt-1 text-[11px] text-ink-2 tabular-nums">
                {r.passed} passed · {r.failed + r.broken} failed · {r.skipped} skipped
                {r.flaky ? ` · ${r.flaky} flaky` : ''}
              </p>
            </Td>
            <Td className="text-right tabular-nums">{formatPercent(r.passRate)}</Td>
            <Td className="text-right text-xs tabular-nums">{formatDuration(r.durationMs)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function RunDetailView({ runId, params }: { runId: string; params: URLSearchParams }) {
  const query = new URLSearchParams();
  for (const [k, p] of [
    ['rstatus', 'status'],
    ['rproject', 'project'],
    ['rq', 'q'],
  ] as const) {
    const v = params.get(k);
    if (v) query.set(p, v);
  }
  const state = useApi<RunDetail>(
    `/api/test-runs/${encodeURIComponent(runId)}${query.size ? `?${query.toString()}` : ''}`,
  );
  useRunsReload(state.reload);
  return (
    <AsyncView state={state}>
      {(d) => (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title={`Run of ${formatDateTime(d.run.startedAt)}`}
              subtitle={<span className="font-mono">{d.run.runId}</span>}
              actions={<TriggerBadge trigger={d.run.trigger} />}
            />
            <CardBody>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
                <div>
                  <dt className="text-xs text-ink-2">Duration</dt>
                  <dd>{formatDuration(d.run.durationMs)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">Pass rate</dt>
                  <dd title="passed ÷ (passed + failed + broken); skipped left out">{formatPercent(d.run.passRate)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">Branch · commit</dt>
                  <dd className="text-xs">
                    {d.run.branch ?? 'not recorded'} ·{' '}
                    <span className="font-mono">{d.run.commitSha?.slice(0, 8) ?? 'not recorded'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">Build</dt>
                  <dd className="text-xs">
                    <BuildLabel run={d.run} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">Environment · base URL</dt>
                  <dd className="text-xs break-all">
                    {d.run.environment ?? 'not recorded'} · {d.run.baseUrl ?? 'not recorded'}
                  </dd>
                </div>
              </dl>
              {d.run.contextNote && <p className="mt-2 text-xs text-ink-2">{d.run.contextNote}</p>}
              {d.run.ciRunUrl && (
                <a
                  className="mt-1 mr-3 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                  href={d.run.ciRunUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Open the GitHub Actions run (logs, screenshots, traces){' '}
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              )}
              {d.run.workflowId && (
                <a
                  className="mt-1 inline-block text-xs text-accent hover:underline"
                  href={href('/workflows', { id: d.run.workflowId })}
                >
                  Open the agent workflow that ran it
                </a>
              )}
              {d.runtime && d.runtime.length > 0 ? (
                <Table aria-label="Browser runtime" className="mt-3">
                  <thead>
                    <tr>
                      <Th>Project</Th>
                      <Th>Browser · version</Th>
                      <Th>Playwright · Node</Th>
                      <Th>OS</Th>
                      <Th>Viewport</Th>
                      <Th>App release</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.runtime.map((r) => (
                      <tr key={r.project}>
                        <Td className="text-sm">{r.project}</Td>
                        <Td className="text-xs">
                          {r.browserName ?? 'Unknown'}{' '}
                          <span className="font-mono">{r.browserVersion ?? 'Unknown'}</span>
                          {r.channel ? ` (${r.channel})` : ''}
                        </Td>
                        <Td className="text-xs">
                          {r.playwrightVersion ?? 'Unknown'} · {r.nodeVersion ?? 'Unknown'}
                        </Td>
                        <Td className="text-xs">{r.os ?? 'Unknown'}</Td>
                        <Td className="text-xs">
                          {r.viewport ?? 'Unknown'}
                          {r.isMobile ? ' (mobile)' : ''}
                        </Td>
                        <Td className="text-xs">{r.appVersion ?? 'Unknown'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              ) : (
                <p className="mt-2 text-xs text-ink-2">Browser versions: Unknown (not recorded for this run).</p>
              )}
              <div className="mt-4 space-y-2">
                <StatusLegend counts={d.run} />
                <Table aria-label="Results per project">
                  <thead>
                    <tr>
                      <Th>Project</Th>
                      <Th className="w-1/2">Results</Th>
                      <Th className="text-right">Passed</Th>
                      <Th className="text-right">Failed</Th>
                      <Th className="text-right">Broken</Th>
                      <Th className="text-right">Skipped</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.byProject.map((p) => (
                      <tr
                        key={p.project}
                        className="cursor-pointer hover:bg-surface-2"
                        onClick={() => setParam(params, { rproject: p.project })}
                      >
                        <Td className="text-sm">{p.project}</Td>
                        <Td>
                          <StatusBar counts={p} label={p.project} />
                        </Td>
                        <Td className="text-right tabular-nums">{p.passed}</Td>
                        <Td className="text-right tabular-nums">{p.failed}</Td>
                        <Td className="text-right tabular-nums">{p.broken}</Td>
                        <Td className="text-right tabular-nums">{p.skipped}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              {d.reports.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-ink-2">Reports from this run:</span>
                  {d.reports.map((r) =>
                    r.url ? (
                      <a
                        key={r.location}
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                        href={r.url}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {r.name} <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                    ) : (
                      <span key={r.location} className="font-mono">
                        {r.location}
                      </span>
                    ),
                  )}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={`Results (${d.results.length})`}
              subtitle="Failures first. Click a row for the error and evidence."
            />
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
              <Input
                className="w-56"
                placeholder="Search title, case, spec"
                aria-label="Search results"
                defaultValue={params.get('rq') ?? ''}
                onKeyDown={(e) => e.key === 'Enter' && setParam(params, { rq: e.currentTarget.value.trim() || null })}
              />
              <Select
                aria-label="Result status"
                value={params.get('rstatus') ?? ''}
                onChange={(e) => setParam(params, { rstatus: e.target.value || null })}
              >
                <option value="">Any result</option>
                {['failed', 'broken', 'flaky', 'passed', 'skipped'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
              <Select
                aria-label="Project"
                value={params.get('rproject') ?? ''}
                onChange={(e) => setParam(params, { rproject: e.target.value || null })}
              >
                <option value="">All projects</option>
                {d.run.projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
            </div>
            {d.results.length === 0 ? (
              <EmptyState title="No result matches these filters" />
            ) : (
              <Table aria-label="Results">
                <thead>
                  <tr>
                    <Th>Result</Th>
                    <Th>Test</Th>
                    <Th>Project</Th>
                    <Th className="text-right">Duration</Th>
                    <Th>Error</Th>
                  </tr>
                </thead>
                <tbody>
                  {d.results.map((r) => (
                    <tr
                      key={r.resultId}
                      className="cursor-pointer hover:bg-surface-2"
                      onClick={() => setParam(params, { result: String(r.resultId) })}
                    >
                      <Td>
                        <ResultBadge status={r.status} flaky={r.flaky} />
                      </Td>
                      <Td className="text-sm">
                        {r.title}
                        <p className="font-mono text-[11px] text-ink-3">{r.specFile}</p>
                      </Td>
                      <Td className="text-xs">{r.project}</Td>
                      <Td className="text-right text-xs tabular-nums">{formatDuration(r.durationMs)}</Td>
                      <Td className="max-w-[22rem] text-xs break-words text-critical-ink">{r.errorMessage}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </AsyncView>
  );
}

/** The build a run executed (v2 Phase 5): its commit, and "+ uncommitted" when a dashboard run had code changes. */
function BuildLabel({ run }: { run: RunSummary }) {
  if (!run.buildNo)
    return (
      <span className="text-ink-3" title="The commit of this run was not recorded, so its build cannot be identified.">
        not identifiable
      </span>
    );
  return (
    <span title={run.buildId ?? undefined}>
      Build #{run.buildNo} <span className="font-mono text-ink-2">{run.commitSha?.slice(0, 7)}</span>
      {run.buildCodeState === 'uncommitted' && <span className="text-warning-ink"> + uncommitted</span>}
    </span>
  );
}

export function RunsPage({ params }: { params: URLSearchParams }) {
  const filter = new URLSearchParams();
  for (const k of ['trigger', 'from', 'to']) {
    const v = params.get(k);
    if (v) filter.set(k, v);
  }
  const runs = useApi<RunSummary[]>(`/api/test-runs${filter.size ? `?${filter.toString()}` : ''}`);
  useRunsReload(runs.reload);
  const selected = params.get('run') ?? runs.data?.[0]?.runId ?? null;
  const result = Number(params.get('result') ?? NaN);

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Every finished run is recorded from allure-results/ (the next run clears that folder), with its results per
          project, errors and evidence. Runs started in a terminal or editor are recorded too, as long as the dashboard
          is running when they finish.
        </p>
        <Freshness state={runs} />
      </div>
      <RunnerPanel
        preselect={(params.get('select') ?? '').split(',').filter((x) => /^[A-Z][A-Z0-9]{1,9}-\d{2,}$/.test(x))}
        suiteId={/^[\w-]+\/[\w.-]+$/.test(params.get('suite') ?? '') ? params.get('suite') : null}
      />
      <CiImportPanel onImported={runs.reload} />
      <Card>
        <CardHeader title="Run history" />
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <Select
            aria-label="Started by"
            value={params.get('trigger') ?? ''}
            onChange={(e) => setParam(params, { trigger: e.target.value || null })}
          >
            <option value="">Started by anyone</option>
            <option value="local">Local (terminal, editor)</option>
            <option value="agent">Claude Code</option>
            <option value="dashboard">Dashboard</option>
            <option value="ci">GitHub Actions</option>
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-ink-2">
            From
            <Input
              type="date"
              className="w-40"
              value={params.get('from') ?? ''}
              onChange={(e) => setParam(params, { from: e.target.value || null })}
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-ink-2">
            To
            <Input
              type="date"
              className="w-40"
              value={params.get('to') ?? ''}
              onChange={(e) => setParam(params, { to: e.target.value || null })}
            />
          </label>
        </div>
        <AsyncView state={runs}>{(list) => <RunsTable runs={list} selected={selected} params={params} />}</AsyncView>
      </Card>
      {selected && <RunDetailView runId={selected} params={params} />}
      {selected && Number.isInteger(result) && result > 0 && (
        <ResultDrawer runId={selected} resultId={result} onClose={() => setParam(params, { result: null })} />
      )}
    </div>
  );
}
