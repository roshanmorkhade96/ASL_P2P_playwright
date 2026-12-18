// v2 Phase 7: Build & CI Intelligence. The latest CI, scheduled (cron), manual, push and pull-request workflow runs; cron
// tracking from the workflow files; the last 10 build trends; a comparison of any two builds; and the browser and
// environment matrix from the runtime the framework recorded. All of it is read from recorded runs, the GitHub Refresh
// cache and the repository: nothing is estimated, and a value that was not recorded is shown as "Unknown".
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type {
  BuildComparison,
  BuildsView,
  BuildTrends,
  CiOverview,
  CiRunCard,
  CronSchedule,
  EnvironmentsView,
  ReleaseHistory,
  TestChange,
} from '@shared/types';
import { ResultBadge } from '../components/badges';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Select, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useManualReload, useRunsReload } from '../lib/live';
import { Tile } from './Overview';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration, formatPercent } from '../lib/utils';

const UNKNOWN = 'Unknown';
const short = (sha: string | null) => (sha ? sha.slice(0, 7) : UNKNOWN);

const SCHEDULE: Record<CronSchedule['state'], { tone: BadgeTone; label: string }> = {
  on_time: { tone: 'good', label: 'On time' },
  late: { tone: 'warning', label: 'Late' },
  missed: { tone: 'critical', label: 'Missed' },
  no_data: { tone: 'muted', label: 'No data' },
  unknown: { tone: 'muted', label: 'Unknown' },
};

export const CHANGE: Record<TestChange, { tone: BadgeTone; label: string }> = {
  regressed: { tone: 'critical', label: 'Regressed' },
  new_failure: { tone: 'critical', label: 'New failure' },
  fixed: { tone: 'good', label: 'Fixed' },
  added: { tone: 'accent', label: 'New test' },
  removed: { tone: 'muted', label: 'Removed' },
  changed: { tone: 'neutral', label: 'Changed' },
  unchanged: { tone: 'muted', label: 'Unchanged' },
};

const VERDICT: Record<string, { tone: BadgeTone; label: string }> = {
  improved: { tone: 'good', label: 'Improved' },
  regressed: { tone: 'critical', label: 'Regressed' },
  unchanged: { tone: 'neutral', label: 'Unchanged' },
  new: { tone: 'accent', label: 'New' },
  removed: { tone: 'muted', label: 'Removed' },
};

function workflowState(c: CiRunCard): { tone: BadgeTone; label: string } {
  if (c.status !== 'completed') return { tone: 'accent', label: c.status ? c.status.replace(/_/g, ' ') : UNKNOWN };
  if (c.conclusion === 'success') return { tone: 'good', label: 'Success' };
  if (c.conclusion === 'failure') return { tone: 'critical', label: 'Failure' };
  return { tone: 'warning', label: c.conclusion ?? UNKNOWN };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="truncate text-sm">{children}</dd>
    </div>
  );
}

function CiCard({ title, card, empty }: { title: string; card: CiRunCard | null; empty: string }) {
  if (!card)
    return (
      <Card>
        <CardHeader title={title} />
        <CardBody>
          <p className="text-sm text-ink-3">{empty}</p>
        </CardBody>
      </Card>
    );
  const st = workflowState(card);
  return (
    <Card role="region" aria-label={title}>
      <CardHeader
        title={title}
        subtitle={`${card.workflowName ?? card.workflowPath ?? 'Workflow'} · run ${card.ciRunId}${card.attempt > 1 ? ` (attempt ${card.attempt})` : ''}`}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />
      <CardBody className="space-y-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <Field label="Trigger">{card.triggerLabel}</Field>
          <Field label="Triggered by">{card.actor ?? UNKNOWN}</Field>
          <Field label="Branch">{card.branch ?? UNKNOWN}</Field>
          <Field label="Commit">
            <span className="font-mono">{short(card.commitSha)}</span>
          </Field>
          <Field label="Started">{formatDateTime(card.startedAt)}</Field>
          <Field label="Completed">{card.completedAt ? formatDateTime(card.completedAt) : 'Not completed'}</Field>
          <Field label="Duration">{card.durationMs === null ? '—' : formatDuration(card.durationMs)}</Field>
          <Field label="Build">{card.imported?.buildNo ? `#${card.imported.buildNo}` : '—'}</Field>
          <Field label="Environment">{card.imported ? (card.imported.environment ?? UNKNOWN) : '—'}</Field>
        </dl>
        {card.imported ? (
          <p className="text-sm">
            <a className="text-accent hover:underline" href={href('/runs', { run: card.imported.runId })}>
              Imported results
            </a>
            : <span className="tabular-nums">{card.imported.total}</span> tests ·{' '}
            <span className="text-good-ink tabular-nums">{card.imported.passed} passed</span> ·{' '}
            <span className="text-critical-ink tabular-nums">{card.imported.failed} failed</span> ·{' '}
            <span className="tabular-nums">{card.imported.skipped} skipped</span>
          </p>
        ) : (
          <p className="text-sm text-ink-2">
            Results not imported{card.importState ? ` (${card.importState})` : ''}. Use Import in the Test Execution
            Center once the run has finished.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          {card.url && (
            <a
              className="inline-flex items-center gap-1 text-accent hover:underline"
              href={card.url}
              target="_blank"
              rel="noreferrer"
            >
              Open in GitHub Actions <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
          {card.artifacts.map((a) => (
            <Badge
              key={a.name}
              tone={a.expired ? 'muted' : 'neutral'}
              title={a.expiresAt ? `Expires ${formatDateTime(a.expiresAt)}` : undefined}
            >
              {a.name}
              {a.expired ? ' (expired)' : ''}
            </Badge>
          ))}
        </div>
      </CardBody>
    </Card>
  );
}

function CiSection({ o }: { o: CiOverview }) {
  const exec = o.latestExecution;
  return (
    <section aria-labelledby="ci-h" className="space-y-3">
      <h2 id="ci-h" className="text-base font-semibold">
        CI executions
      </h2>
      {o.notes.map((n) => (
        <p key={n} className="text-xs text-ink-2">
          {n}
        </p>
      ))}
      {exec && (
        <p className="text-sm">
          Latest recorded execution (any source):{' '}
          <a className="text-accent hover:underline" href={href('/runs', { run: exec.runId })}>
            {exec.triggerLabel}
          </a>{' '}
          at {formatDateTime(exec.startedAt)} — {exec.total} tests, {exec.passed} passed, {exec.failed + exec.broken}{' '}
          failed.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-3">
        <CiCard title="Latest CI run" card={o.latest} empty="No workflow runs are known yet." />
        <CiCard title="Latest scheduled (cron) run" card={o.latestScheduled} empty="No scheduled run is known." />
        <CiCard title="Latest manual run" card={o.latestManual} empty="No manually started run is known." />
        <CiCard title="Latest push run" card={o.latestPush} empty="No push-triggered run is known." />
        <CiCard title="Latest pull-request run" card={o.latestPullRequest} empty="No pull-request run is known." />
      </div>
      <Card>
        <CardHeader title="Schedules" subtitle="Active cron schedules in .github/workflows (times in UTC)." />
        <CardBody>
          {o.schedules.length ? (
            <Table aria-label="Schedules">
              <thead>
                <tr>
                  <Th>Workflow</Th>
                  <Th>Schedule</Th>
                  <Th>Last due</Th>
                  <Th>Last scheduled run</Th>
                  <Th>Next due</Th>
                  <Th>State</Th>
                </tr>
              </thead>
              <tbody>
                {o.schedules.map((s) => (
                  <tr key={`${s.workflowPath}|${s.cron}`}>
                    <Td>
                      {s.workflowName ?? s.workflowPath}
                      <div className="text-xs text-ink-3">{s.workflowPath}</div>
                    </Td>
                    <Td>
                      {s.description}
                      <div className="font-mono text-xs text-ink-3">{s.cron}</div>
                    </Td>
                    <Td>{formatDateTime(s.lastExpectedAt)}</Td>
                    <Td>{s.lastRun ? formatDateTime(s.lastRun.startedAt) : '—'}</Td>
                    <Td>{formatDateTime(s.nextExpectedAt)}</Td>
                    <Td>
                      <Badge tone={SCHEDULE[s.state].tone}>{SCHEDULE[s.state].label}</Badge>
                      <div className="mt-1 text-xs text-ink-2">{s.note}</div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="text-sm text-ink-3">No active schedule in the workflow files.</p>
          )}
        </CardBody>
      </Card>
    </section>
  );
}

/** Passed / failed / skipped as one thin bar; the numbers sit next to it in the table. */
function ResultBar({ passed, failed, skipped }: { passed: number; failed: number; skipped: number }) {
  const total = passed + failed + skipped;
  if (!total) return null;
  const w = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="flex h-2 w-28 gap-px overflow-hidden rounded-full bg-surface-2" aria-hidden>
      {passed > 0 && <div className="bg-good" style={{ width: w(passed) }} />}
      {failed > 0 && <div className="bg-critical" style={{ width: w(failed) }} />}
      {skipped > 0 && <div className="bg-ink-3/40" style={{ width: w(skipped) }} />}
    </div>
  );
}

function TrendsSection({ t }: { t: BuildTrends }) {
  return (
    <Card>
      <CardHeader
        title="Last 10 builds"
        subtitle="Newest first. A build is the code a run executed (its commit, or uncommitted changes). The latest result of each test counts."
      />
      <CardBody>
        {t.builds.length ? (
          <Table aria-label="Build trends">
            <thead>
              <tr>
                <Th>Build</Th>
                <Th>Last executed</Th>
                <Th className="text-right">Tests</Th>
                <Th className="text-right">Passed</Th>
                <Th className="text-right">Failed</Th>
                <Th className="text-right">Skipped</Th>
                <Th>Pass rate</Th>
                <Th>Duration</Th>
                <Th>Failures by browser</Th>
                <Th>App release</Th>
              </tr>
            </thead>
            <tbody>
              {t.builds.map((b) => (
                <tr key={b.buildId}>
                  <Td>
                    <span className="font-medium">#{b.buildNo}</span>{' '}
                    <span className="font-mono text-xs">{short(b.commitSha)}</span>
                    {b.codeState === 'uncommitted' && (
                      <Badge tone="warning" className="ml-1">
                        uncommitted
                      </Badge>
                    )}
                    {b.incomplete && (
                      <Badge tone="warning" className="ml-1">
                        interrupted
                      </Badge>
                    )}
                    {b.commitSubject && <div className="max-w-64 truncate text-xs text-ink-3">{b.commitSubject}</div>}
                  </Td>
                  <Td>{formatDateTime(b.lastExecutedAt)}</Td>
                  <Td className="text-right tabular-nums">{b.totals.total}</Td>
                  <Td className="text-right tabular-nums">{b.totals.passed}</Td>
                  <Td className="text-right tabular-nums">{b.totals.failed}</Td>
                  <Td className="text-right tabular-nums">{b.totals.skipped}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <ResultBar passed={b.totals.passed} failed={b.totals.failed} skipped={b.totals.skipped} />
                      <span className="tabular-nums">{formatPercent(b.totals.passPct)}</span>
                    </div>
                  </Td>
                  <Td>{b.totals.durationMs === null ? '—' : formatDuration(b.totals.durationMs)}</Td>
                  <Td className="text-xs">
                    {b.totals.projects.map((p) => `${p}: ${b.failedByProject[p] ?? 0}`).join(' · ') || '—'}
                  </Td>
                  <Td>{b.totals.appVersions.join(', ') || UNKNOWN}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <EmptyState title="No builds yet">Builds appear once a recorded run has a commit.</EmptyState>
        )}
      </CardBody>
    </Card>
  );
}

const delta = (a: number | null, b: number | null, unit = '') => {
  if (a === null || b === null) return '';
  const d = Math.round((b - a) * 10) / 10;
  return d === 0 ? '' : ` (${d > 0 ? '+' : ''}${d}${unit})`;
};

function ComparisonView({ c }: { c: BuildComparison }) {
  const [filter, setFilter] = useState<TestChange | 'all' | 'changes'>('changes');
  const rows = c.tests.filter((t) =>
    filter === 'all' ? true : filter === 'changes' ? t.change !== 'unchanged' : t.change === filter,
  );
  const v = VERDICT[c.verdict];
  const line = (label: string, a: string, b: string, d = '') => (
    <tr>
      <Td className="font-medium text-ink-2">{label}</Td>
      <Td className="tabular-nums">{a}</Td>
      <Td className="tabular-nums">
        {b}
        <span className="text-ink-2">{d}</span>
      </Td>
    </tr>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">Overall:</span>
        <Badge tone={v.tone}>{v.label}</Badge>
        {!c.compatible && <Badge tone="warning">Not comparable</Badge>}
        <span className="text-sm text-ink-2">
          {c.counts.newlyFailing} newly failing · {c.counts.fixed} fixed · {c.counts.added} new · {c.counts.removed}{' '}
          removed
        </span>
      </div>
      {c.warnings.length > 0 && (
        <ul
          className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-3"
          aria-label="Comparison warnings"
        >
          {c.warnings.map((w) => (
            <li key={w} className="flex gap-2 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-ink" aria-hidden /> {w}
            </li>
          ))}
        </ul>
      )}
      <Table aria-label="Build totals">
        <thead>
          <tr>
            <Th />
            <Th>
              Build #{c.a.buildNo} <span className="font-mono text-xs">{short(c.a.commitSha)}</span>
            </Th>
            <Th>
              Build #{c.b.buildNo} <span className="font-mono text-xs">{short(c.b.commitSha)}</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {line('Tests', String(c.a.totals.total), String(c.b.totals.total), delta(c.a.totals.total, c.b.totals.total))}
          {line(
            'Passed',
            String(c.a.totals.passed),
            String(c.b.totals.passed),
            delta(c.a.totals.passed, c.b.totals.passed),
          )}
          {line(
            'Failed',
            String(c.a.totals.failed),
            String(c.b.totals.failed),
            delta(c.a.totals.failed, c.b.totals.failed),
          )}
          {line(
            'Skipped',
            String(c.a.totals.skipped),
            String(c.b.totals.skipped),
            delta(c.a.totals.skipped, c.b.totals.skipped),
          )}
          {line(
            'Pass rate',
            formatPercent(c.a.totals.passPct),
            formatPercent(c.b.totals.passPct),
            delta(c.a.totals.passPct, c.b.totals.passPct, ' pts'),
          )}
          {line(
            'Fail rate',
            formatPercent(c.a.totals.failPct),
            formatPercent(c.b.totals.failPct),
            delta(c.a.totals.failPct, c.b.totals.failPct, ' pts'),
          )}
          {line(
            'Duration',
            c.a.totals.durationMs === null ? '—' : formatDuration(c.a.totals.durationMs),
            c.b.totals.durationMs === null ? '—' : formatDuration(c.b.totals.durationMs),
          )}
          {line('Browsers', c.a.totals.projects.join(', ') || '—', c.b.totals.projects.join(', ') || '—')}
          {line(
            'App release',
            c.a.totals.appVersions.join(', ') || UNKNOWN,
            c.b.totals.appVersions.join(', ') || UNKNOWN,
          )}
          {line('Last executed', formatDateTime(c.a.lastExecutedAt), formatDateTime(c.b.lastExecutedAt))}
        </tbody>
      </Table>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Features</h3>
        <Table aria-label="Feature comparison">
          <thead>
            <tr>
              <Th>Feature</Th>
              <Th>#{c.a.buildNo} passed / failed / tests</Th>
              <Th>#{c.b.buildNo} passed / failed / tests</Th>
              <Th>Result</Th>
            </tr>
          </thead>
          <tbody>
            {c.features.map((f) => (
              <tr key={f.feature}>
                <Td>{f.feature}</Td>
                <Td className="tabular-nums">{f.a ? `${f.a.passed} / ${f.a.failed} / ${f.a.total}` : '—'}</Td>
                <Td className="tabular-nums">{f.b ? `${f.b.passed} / ${f.b.failed} / ${f.b.total}` : '—'}</Td>
                <Td>
                  <Badge tone={VERDICT[f.verdict].tone}>{VERDICT[f.verdict].label}</Badge>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Tests</h3>
          <label className="flex items-center gap-2 text-sm">
            Show
            <Select aria-label="Show tests" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="changes">Changes only</option>
              <option value="all">All ({c.tests.length})</option>
              {(Object.keys(CHANGE) as TestChange[]).map((k) => (
                <option key={k} value={k}>
                  {CHANGE[k].label} ({c.counts[k]})
                </option>
              ))}
            </Select>
          </label>
        </div>
        {rows.length ? (
          <Table aria-label="Test comparison">
            <thead>
              <tr>
                <Th>Test</Th>
                <Th>Browser</Th>
                <Th>Feature</Th>
                <Th>#{c.a.buildNo}</Th>
                <Th>#{c.b.buildNo}</Th>
                <Th>Change</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={`${t.title}|${t.project}`}>
                  <Td className="max-w-96 truncate">{t.title}</Td>
                  <Td>{t.project}</Td>
                  <Td>{t.feature}</Td>
                  <Td>{t.a ? <ResultBadge status={t.a} /> : <span className="text-ink-3">not run</span>}</Td>
                  <Td>{t.b ? <ResultBadge status={t.b} /> : <span className="text-ink-3">not run</span>}</Td>
                  <Td>
                    <Badge tone={CHANGE[t.change].tone}>{CHANGE[t.change].label}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p className="text-sm text-ink-3">No test matches this filter.</p>
        )}
      </div>
    </div>
  );
}

function CompareSection({ builds, a, b }: { builds: BuildsView; a: string | null; b: string | null }) {
  const list = builds.builds.filter((x) => x.lastExecutedAt);
  const from = a ?? list[1]?.buildId ?? null;
  const to = b ?? list[0]?.buildId ?? null;
  const ready = !!from && !!to && from !== to;
  const state = useApi<BuildComparison>(
    ready ? `/api/builds/compare?a=${encodeURIComponent(from)}&b=${encodeURIComponent(to)}` : null,
  );
  const pick = (side: 'a' | 'b', v: string) =>
    navigate('/builds', { a: side === 'a' ? v : from, b: side === 'b' ? v : to }, true);
  const label = (x: BuildsView['builds'][number]) =>
    `#${x.buildNo} · ${short(x.commitSha)}${x.codeState === 'uncommitted' ? ' (uncommitted)' : ''} · ${formatDateTime(x.lastExecutedAt)}`;
  return (
    <Card>
      <CardHeader title="Compare builds" subtitle="Choose a baseline and a build to compare it with." />
      <CardBody className="space-y-4">
        {list.length < 2 ? (
          <EmptyState title="Not enough builds">Two builds with recorded results are needed to compare.</EmptyState>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                Baseline
                <Select aria-label="Baseline build" value={from ?? ''} onChange={(e) => pick('a', e.target.value)}>
                  {list.map((x) => (
                    <option key={x.buildId} value={x.buildId}>
                      {label(x)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                Compared with
                <Select aria-label="Compared build" value={to ?? ''} onChange={(e) => pick('b', e.target.value)}>
                  {list.map((x) => (
                    <option key={x.buildId} value={x.buildId}>
                      {label(x)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            {!ready ? (
              <p className="text-sm text-ink-2">Choose two different builds.</p>
            ) : (
              <>
                <AsyncView state={state}>{(c) => <ComparisonView c={c} />}</AsyncView>
                <CodeBetween list={list} from={from} to={to} />
              </>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** Phase 9: what code changed between the two builds, through Change Impact (a git range; nothing is run). */
function CodeBetween({ list, from, to }: { list: BuildsView['builds']; from: string; to: string }) {
  const fa = list.find((x) => x.buildId === from);
  const fb = list.find((x) => x.buildId === to);
  if (!fa || !fb) return null;
  if (fa.commitSha === fb.commitSha)
    return (
      <p className="text-xs text-ink-2">
        Both builds are on commit <span className="font-mono">{short(fa.commitSha)}</span>: they differ only in
        uncommitted changes, which git history cannot show.
      </p>
    );
  return (
    <p className="text-sm">
      <a
        className="text-accent hover:underline"
        href={href('/impact', {
          source: 'range',
          sha: fa.commitSha,
          to: fb.commitSha,
          label: `build #${fa.buildNo} → #${fb.buildNo}`,
        })}
      >
        Code changed between build #{fa.buildNo} and #{fb.buildNo}, and the cases it can affect
      </a>
      {(fa.codeState === 'uncommitted' || fb.codeState === 'uncommitted') && (
        <span className="text-xs text-ink-2"> (committed changes only; uncommitted edits are not in git)</span>
      )}
    </p>
  );
}

/** Phase 9: the release decisions Test Leads recorded, over time. */
export function ReleaseHistorySection() {
  const state = useApi<ReleaseHistory>('/api/release/history');
  useManualReload(state.reload);
  return (
    <section aria-labelledby="rel-h" className="space-y-3">
      <h2 id="rel-h" className="text-base font-semibold">
        Release history
      </h2>
      <AsyncView state={state}>
        {(h) => (
          <Card role="region" aria-label="Release decisions over time">
            <CardBody className="space-y-4 pt-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Tile label="Decisions recorded" value={h.totals.decisions} sub={`${h.totals.scopes} scope(s)`} />
                <Tile
                  label="Approved"
                  value={h.totals.approved}
                  sub={`${h.totals.currentlyApproved} still the latest`}
                />
                <Tile
                  label="Rejected"
                  value={h.totals.rejected}
                  sub={`${h.totals.currentlyRejected} still the latest`}
                />
                <Tile label="Superseded" value={h.totals.superseded} sub="a later decision replaced them" />
                <Tile
                  label="Median time to approval"
                  value={h.totals.medianLeadTimeHours == null ? '—' : `${h.totals.medianLeadTimeHours} h`}
                  sub="from the build first seen"
                />
              </div>
              {h.decisions.length === 0 ? (
                <EmptyState title="No release decision recorded yet">
                  A Test Lead records them under Final release approval on a suite or a requirement.
                </EmptyState>
              ) : (
                <>
                  <Table aria-label="Release decisions per month">
                    <thead>
                      <tr>
                        <Th>Month</Th>
                        <Th className="text-right">Approved</Th>
                        <Th className="text-right">Rejected</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {h.months.map((m) => (
                        <tr key={m.month}>
                          <Td>{m.month}</Td>
                          <Td className="text-right tabular-nums">{m.approved}</Td>
                          <Td className="text-right tabular-nums">{m.rejected}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                  <Table aria-label="Release decisions">
                    <thead>
                      <tr>
                        <Th>When</Th>
                        <Th>Scope</Th>
                        <Th>Decision</Th>
                        <Th>Build</Th>
                        <Th>By</Th>
                        <Th>Reason</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {h.decisions.map((d) => (
                        <tr key={d.id}>
                          <Td className="text-xs">{formatDateTime(d.at)}</Td>
                          <Td>
                            <a
                              className="font-mono text-xs text-accent hover:underline"
                              href={
                                d.scopeKind === 'suite'
                                  ? href('/suites', { id: d.scopeId })
                                  : href('/requirements', { id: d.scopeId })
                              }
                            >
                              {d.scopeId}
                            </a>
                          </Td>
                          <Td>
                            <Badge tone={d.decision === 'approved' ? 'good' : 'critical'}>{d.decision}</Badge>
                            {d.superseded && <span className="ml-1 text-xs text-ink-3">superseded</span>}
                          </Td>
                          <Td className="text-xs">{d.buildNo ? `#${d.buildNo}` : '—'}</Td>
                          <Td className="text-xs">{d.by}</Td>
                          <Td className="text-xs text-ink-2">{d.reason ?? '—'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </>
              )}
              <p className="text-xs text-ink-3">{h.note}</p>
            </CardBody>
          </Card>
        )}
      </AsyncView>
    </section>
  );
}

function EnvironmentsSection({ v }: { v: EnvironmentsView }) {
  return (
    <section aria-labelledby="env-h" className="space-y-3">
      <h2 id="env-h" className="text-base font-semibold">
        Browsers & environments
      </h2>
      <Card>
        <CardHeader
          title="Recorded browser runtime"
          subtitle="What each browser project ran on, as the framework recorded it during the run. Runs from before the runtime was recorded show Unknown."
        />
        <CardBody>
          {v.rows.length ? (
            <Table aria-label="Browser and environment">
              <thead>
                <tr>
                  <Th>Browser</Th>
                  <Th>Version</Th>
                  <Th>Build</Th>
                  <Th>Environment</Th>
                  <Th>Status</Th>
                  <Th>Run</Th>
                  <Th>Playwright · Node · OS</Th>
                  <Th>Viewport</Th>
                  <Th>App release</Th>
                </tr>
              </thead>
              <tbody>
                {v.rows.map((r) => (
                  <tr key={`${r.runId}|${r.project}`}>
                    <Td>
                      {r.runtime?.browserName ?? UNKNOWN}
                      <div className="text-xs text-ink-3">
                        project {r.project}
                        {r.runtime?.channel ? ` · ${r.runtime.channel}` : ''}
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{r.runtime?.browserVersion ?? UNKNOWN}</Td>
                    <Td>{r.buildNo ? `#${r.buildNo}` : UNKNOWN}</Td>
                    <Td>{r.environment ?? UNKNOWN}</Td>
                    <Td>
                      <ResultBadge status={r.status === 'no_tests' ? 'skipped' : r.status} />
                      <div className="text-xs text-ink-3 tabular-nums">
                        {r.passed} passed · {r.failed} failed · {r.skipped} skipped
                      </div>
                    </Td>
                    <Td>
                      <a className="text-accent hover:underline" href={href('/runs', { run: r.runId })}>
                        {formatDateTime(r.startedAt)}
                      </a>
                      <div className="text-xs text-ink-3">{r.triggerLabel}</div>
                    </Td>
                    <Td className="text-xs">
                      {[r.runtime?.playwrightVersion, r.runtime?.nodeVersion, r.runtime?.os]
                        .map((x) => x ?? UNKNOWN)
                        .join(' · ')}
                    </Td>
                    <Td className="text-xs">
                      {r.runtime?.viewport ?? UNKNOWN}
                      {r.runtime?.isMobile ? ' (mobile)' : ''}
                    </Td>
                    <Td>{r.runtime?.appVersion ?? UNKNOWN}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState title="No runs recorded" />
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Failures by browser"
          subtitle="Failed tests per browser project in the last 10 builds, newest build first."
        />
        <CardBody>
          {v.failureTrend.length ? (
            <Table aria-label="Failures by browser">
              <thead>
                <tr>
                  <Th>Browser project</Th>
                  <Th>Failed / tests per build</Th>
                </tr>
              </thead>
              <tbody>
                {v.failureTrend.map((p) => (
                  <tr key={p.project}>
                    <Td>{p.project}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {p.points.map((x) => (
                          <span
                            key={x.buildNo}
                            className={cn(
                              'rounded border px-1.5 py-0.5 text-xs tabular-nums',
                              x.failed
                                ? 'border-critical/40 bg-critical/10 text-critical-ink'
                                : 'border-border text-ink-2',
                            )}
                            title={`Build #${x.buildNo}: ${x.failed} of ${x.total} failed`}
                          >
                            #{x.buildNo}: {x.failed}/{x.total}
                          </span>
                        ))}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="text-sm text-ink-3">No builds yet.</p>
          )}
        </CardBody>
      </Card>
    </section>
  );
}

export function BuildsPage({ params }: { params: URLSearchParams }) {
  const ci = useApi<CiOverview>('/api/ci/overview');
  const trends = useApi<BuildTrends>('/api/builds/trends?limit=10');
  const builds = useApi<BuildsView>('/api/builds');
  const envs = useApi<EnvironmentsView>('/api/environments');
  useRunsReload(() => {
    ci.reload();
    trends.reload();
    builds.reload();
    envs.reload();
  });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Build & CI Intelligence</h1>
          <p className="text-sm text-ink-2">
            Latest CI, scheduled and manual runs, build trends and comparison, and the browsers each run really used.
            Reports and evidence open from each run in the{' '}
            <a className="text-accent hover:underline" href={href('/runs')}>
              Test Execution Center
            </a>{' '}
            and{' '}
            <a className="text-accent hover:underline" href={href('/reports')}>
              Reports & Analytics
            </a>
            .
          </p>
        </div>
        <Freshness state={ci} />
      </div>
      <AsyncView state={ci}>{(o) => <CiSection o={o} />}</AsyncView>
      <section aria-labelledby="builds-h" className="space-y-3">
        <h2 id="builds-h" className="text-base font-semibold">
          Builds
        </h2>
        <AsyncView state={trends}>{(t) => <TrendsSection t={t} />}</AsyncView>
        <AsyncView state={builds}>
          {(b) => <CompareSection builds={b} a={params.get('a')} b={params.get('b')} />}
        </AsyncView>
      </section>
      <AsyncView state={envs}>{(v) => <EnvironmentsSection v={v} />}</AsyncView>
      <ReleaseHistorySection />
    </div>
  );
}
