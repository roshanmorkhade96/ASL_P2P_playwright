// v2 Phase 8: the executive overview, at the top of Overview. The release status first (technical readiness and the
// recorded release approvals side by side: a green CI run is never shown as a release), then KPI cards, feature health
// (each feature opens its suites), the latest CI runs, the last 10 builds and quality analytics. Details stay one click
// away in the Suite Control Center, Build & CI Intelligence and Failure Intelligence.
import { ExternalLink, ShieldCheck } from 'lucide-react';
import type { CiRunCard, ExecutiveOverview, FeatureHealth } from '@shared/types';
import { HBarChart } from '../components/HBarChart';
import { ApprovalBadge } from '../components/ReleaseApproval';
import { AsyncView, Freshness } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatPercent, timeAgo } from '../lib/utils';
import { ReleaseBadge } from './ManualValidation';
import { Tile } from './Overview';

const FEATURE_STATUS: Record<FeatureHealth['status'], { tone: BadgeTone; label: string }> = {
  pass: { tone: 'good', label: 'Pass' },
  fail: { tone: 'critical', label: 'Fail' },
  partial: { tone: 'warning', label: 'Partial' },
  not_run: { tone: 'muted', label: 'Not run' },
};

const featureLink = (f: FeatureHealth) =>
  f.suiteIds.length === 1 ? href('/suites', { id: f.suiteIds[0] }) : href('/suites', { feature: f.feature });

const readiness = (status: ExecutiveOverview['release']['status'], label: string) => ({
  status,
  label,
  blockers: [],
  exceptions: [],
  notes: [],
});

function ReleaseHero({ e }: { e: ExecutiveOverview }) {
  const r = e.release;
  return (
    <Card
      aria-label="Overall release status"
      role="region"
      className={cn('border-2', r.status === 'ready' ? 'border-good/50' : 'border-warning/50')}
    >
      <CardBody className="grid gap-6 pt-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-medium tracking-wide text-ink-2 uppercase">Technical readiness</p>
          <div className="text-lg">
            <ReleaseBadge r={readiness(r.status, r.label)} />
          </div>
          <p className="text-sm">
            <span className="text-2xl font-semibold tabular-nums">{r.readySuites}</span>
            <span className="text-ink-2"> of {r.suites} suites ready for release</span>
          </p>
          {r.blockers.length > 0 && (
            <ul className="space-y-1 text-sm" aria-label="What blocks the release">
              {r.blockers.map((b) => (
                <li key={b.status} className="text-ink-2">
                  <span className="font-medium text-ink">{b.label.replace('BLOCKED – ', '')}</span>:{' '}
                  {b.suites.slice(0, 4).map((s, i) => (
                    <span key={s}>
                      {i > 0 && ', '}
                      <a className="text-accent hover:underline" href={href('/suites', { id: s })}>
                        {s}
                      </a>
                    </span>
                  ))}
                  {b.suites.length > 4 && ` and ${b.suites.length - 4} more`}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium tracking-wide text-ink-2 uppercase">Release approval</p>
          <p className="text-sm">
            <ShieldCheck className="mr-1 inline h-4 w-4 text-ink-2" aria-hidden />
            <span className="text-2xl font-semibold tabular-nums">{r.approvedSuites}</span>
            <span className="text-ink-2"> of {r.suites} suites approved by a Test Lead</span>
          </p>
          {r.approvals.length ? (
            <ul className="space-y-1 text-sm" aria-label="Release decisions">
              {r.approvals.slice(0, 5).map((a) => (
                <li key={`${a.scopeKind}:${a.scopeId}`} className="flex flex-wrap items-center gap-2">
                  <ApprovalBadge state={a.state} label={a.label} />
                  <a
                    className="text-accent hover:underline"
                    href={
                      a.scopeKind === 'suite'
                        ? href('/suites', { id: a.scopeId })
                        : href('/manual', { kind: 'requirement', id: a.scopeId })
                    }
                  >
                    {a.scopeId}
                  </a>
                  <span className="text-xs text-ink-3">
                    {a.decidedBy}, {timeAgo(a.decidedAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-2">No release decision has been recorded.</p>
          )}
          <p className="text-xs text-ink-3">{r.note}</p>
        </div>
      </CardBody>
    </Card>
  );
}

function Kpis({ e }: { e: ExecutiveOverview }) {
  const k = e.kpis;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Key figures">
      <Tile label="Features" value={k.features} link={href('/suites')} />
      <Tile label="Suites" value={k.suites} link={href('/suites')} />
      <Tile label="Test cases" value={k.cases} sub="active (not deprecated)" link={href('/cases')} />
      <Tile label="Approved cases" value={k.approved} link={href('/cases', { status: 'Approved' })} />
      <Tile
        label="Automated"
        value={k.automated}
        sub={`${formatPercent(e.quality.automationCoverage)} of approved`}
        link={href('/cases', { status: 'Automated' })}
      />
      <Tile label="Passed" value={k.passed} sub="latest result per case and browser" />
      <Tile label="Failed" value={k.failed} sub="latest result per case and browser" link={href('/failures')} />
      <Tile label="Blocked / not executed" value={k.blocked} sub="skipped results + blocked manual checks" />
      <Tile
        label="Manual validation"
        value={k.manual.selected ? `${k.manual.done}/${k.manual.selected}` : k.manual.required ? '0' : '—'}
        sub={
          k.manual.selected
            ? `checked by hand${k.manual.failed + k.manual.mismatch ? ` · ${k.manual.failed + k.manual.mismatch} failed or mismatched` : ''}`
            : k.manual.required
              ? `${k.manual.required} required, not sampled`
              : 'none required'
        }
        link={href('/manual')}
      />
      <Tile
        label="Release readiness"
        value={`${k.readySuites}/${k.suites}`}
        sub={`suites ready · ${k.approvedSuites} approved`}
      />
    </div>
  );
}

function FeatureTable({ features }: { features: FeatureHealth[] }) {
  return (
    <Card>
      <CardHeader
        title="Feature health"
        subtitle="Latest result per case and browser; Last CI is the newest GitHub Actions run of the feature's tests. Click a feature for its suites."
      />
      <CardBody>
        <Table aria-label="Feature health">
          <thead>
            <tr>
              <Th>Feature</Th>
              <Th className="text-right">Total</Th>
              <Th className="text-right">Automated</Th>
              <Th className="text-right">Passed</Th>
              <Th className="text-right">Failed</Th>
              <Th className="text-right">Pass %</Th>
              <Th className="text-right">Flaky</Th>
              <Th className="text-right">Blocked</Th>
              <Th>Last CI</Th>
              <Th>Manual</Th>
              <Th>Release</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {features.map((f) => (
              <tr
                key={f.feature}
                className="cursor-pointer hover:bg-surface-2"
                onClick={(ev) => {
                  if ((ev.target as HTMLElement).closest('a')) return;
                  window.location.hash = featureLink(f).slice(1);
                }}
              >
                <Td>
                  <a className="font-medium text-accent hover:underline" href={featureLink(f)}>
                    {f.feature}
                  </a>
                  <div className="text-xs text-ink-3">
                    {f.suiteIds.length} suite(s) · coverage {formatPercent(f.automationCoverage)}
                  </div>
                </Td>
                <Td className="text-right tabular-nums">{f.total}</Td>
                <Td className="text-right tabular-nums">{f.automated}</Td>
                <Td className="text-right tabular-nums">{f.passed}</Td>
                <Td className={cn('text-right tabular-nums', f.failed > 0 && 'font-semibold text-critical-ink')}>
                  {f.failed}
                </Td>
                <Td className="text-right tabular-nums">{formatPercent(f.passPct)}</Td>
                <Td className="text-right tabular-nums">{f.flaky}</Td>
                <Td className="text-right tabular-nums">{f.skipped}</Td>
                <Td className="text-xs">
                  {f.lastCi ? (
                    <a className="text-accent hover:underline" href={href('/runs', { run: f.lastCi.runId })}>
                      {formatDateTime(f.lastCi.at)}
                      <span className="block text-ink-3">
                        {f.lastCi.passed} passed · {f.lastCi.failed} failed
                      </span>
                    </a>
                  ) : (
                    <span className="text-ink-3">No CI run</span>
                  )}
                </Td>
                <Td className="text-xs">
                  {f.manual
                    ? f.manual.selected
                      ? `${f.manual.done}/${f.manual.selected} checked${f.manual.failed + f.manual.mismatch ? `, ${f.manual.failed + f.manual.mismatch} failed` : ''}`
                      : `${f.manual.required} required`
                    : 'None required'}
                </Td>
                <Td>
                  <ReleaseBadge r={readiness(f.readiness.status, f.readiness.label)} />
                  <div className="text-xs text-ink-3">
                    {f.readiness.readySuites}/{f.readiness.suites} ready · {f.approvedSuites} approved
                  </div>
                </Td>
                <Td>
                  <Badge tone={FEATURE_STATUS[f.status].tone}>{FEATURE_STATUS[f.status].label}</Badge>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </CardBody>
    </Card>
  );
}

function CiLine({ title, c }: { title: string; c: CiRunCard | null }) {
  if (!c)
    return (
      <p className="text-sm">
        <span className="text-ink-2">{title}:</span> none known
      </p>
    );
  const ok = c.status === 'completed' && c.conclusion === 'success';
  const tone: BadgeTone = c.status !== 'completed' ? 'accent' : ok ? 'good' : 'critical';
  return (
    <div className="text-sm">
      <span className="text-ink-2">{title}:</span>{' '}
      <Badge tone={tone}>{c.status !== 'completed' ? (c.status ?? 'unknown') : (c.conclusion ?? 'unknown')}</Badge>{' '}
      {c.workflowName} · {c.triggerLabel} · {formatDateTime(c.startedAt)}
      {c.imported && (
        <span className="text-ink-2">
          {' '}
          · {c.imported.passed} passed, {c.imported.failed} failed
        </span>
      )}
      {c.url && (
        <a
          className="ml-1 inline-flex items-center text-accent hover:underline"
          href={c.url}
          target="_blank"
          rel="noreferrer"
        >
          Actions <ExternalLink className="ml-0.5 h-3 w-3" aria-hidden />
        </a>
      )}
    </div>
  );
}

function Analytics({ e }: { e: ExecutiveOverview }) {
  const builds = [...e.trends].reverse(); // oldest first, reading down
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader
          title="Build trends"
          subtitle="Pass rate of the last 10 builds (latest result per test in each build)"
          actions={
            <a className="text-sm text-accent hover:underline" href={href('/builds')}>
              Compare builds
            </a>
          }
        />
        <CardBody className="space-y-3">
          <div className="space-y-1">
            <CiLine title="Latest CI run" c={e.latestCi} />
            <CiLine title="Latest scheduled run" c={e.latestScheduled} />
            <p className="text-xs text-ink-3">
              {e.ciSyncedAt
                ? `GitHub data as of ${formatDateTime(e.ciSyncedAt)}.`
                : 'GitHub has not been refreshed yet.'}
            </p>
          </div>
          {builds.length ? (
            <HBarChart
              ariaLabel="Pass rate per build"
              valueLabel="Pass rate"
              domainMax={100}
              labelWidth={110}
              format={(v) => `${v.toFixed(1)}%`}
              data={builds.map((b) => ({
                label: `#${b.buildNo} ${b.commitSha.slice(0, 7)}`,
                value: b.totals.passPct ?? 0,
                detail: `${b.totals.passed} passed, ${b.totals.failed} failed, ${b.totals.skipped} skipped · ${formatDateTime(b.lastExecutedAt)}`,
                onSelect: () => navigate('/builds'),
              }))}
            />
          ) : (
            <p className="text-sm text-ink-3">No builds recorded yet.</p>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Quality analytics"
          subtitle={`From the last ${e.quality.runsConsidered} recorded run(s)`}
          actions={
            <a className="text-sm text-accent hover:underline" href={href('/failures')}>
              Failure Intelligence
            </a>
          }
        />
        <CardBody className="space-y-3">
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs text-ink-2">Automation coverage</dt>
              <dd className="text-xl font-semibold tabular-nums">{formatPercent(e.quality.automationCoverage)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Flaky tests</dt>
              <dd className="text-xl font-semibold tabular-nums">{e.quality.flakyTests}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Approved, not automated</dt>
              <dd className="text-xl font-semibold tabular-nums">{e.quality.unautomated}</dd>
            </div>
          </dl>
          {e.quality.failureCategories.length ? (
            <HBarChart
              ariaLabel="Failures by category"
              valueLabel="Failures"
              labelWidth={130}
              data={e.quality.failureCategories.map((c) => ({
                label: c.category,
                value: c.occurrences,
                detail: `${c.groups} failure group(s)`,
                onSelect: () => navigate('/failures', { category: c.category }),
              }))}
            />
          ) : (
            <p className="text-sm text-ink-3">No failures in the recent runs.</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export function ExecutiveSection() {
  const state = useApi<ExecutiveOverview>('/api/executive');
  useRunsReload(state.reload);
  useManualReload(state.reload);
  useLifecycleReload(state.reload);
  return (
    <section aria-labelledby="exec-h" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="exec-h" className="text-base font-semibold">
          Release and quality
        </h2>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(e) => (
          <div className="space-y-4">
            <ReleaseHero e={e} />
            <Kpis e={e} />
            <FeatureTable features={e.features} />
            <Analytics e={e} />
          </div>
        )}
      </AsyncView>
    </section>
  );
}
