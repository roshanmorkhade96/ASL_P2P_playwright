// v2 Phase 8: the executive overview, at the top of Overview. The release status first (technical readiness and the
// recorded release approvals side by side: a green CI run is never shown as a release), then KPI cards, feature health
// (each feature opens its suites), the latest CI runs, the last 10 builds and quality analytics. Details stay one click
// away in the Suite Control Center, Build & CI Intelligence and Failure Intelligence.
import {
  Bot,
  CheckCircle2,
  CircleSlash,
  ClipboardCheck,
  ExternalLink,
  Gauge,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { CiRunCard, ExecutiveOverview, FeatureHealth } from '@shared/types';
import { HBarChart } from '../components/HBarChart';
import { StatusBar } from '../components/StatusBar';
import { ApprovalBadge } from '../components/ReleaseApproval';
import { AsyncView, Freshness } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Meter, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatPercent, timeAgo } from '../lib/utils';
import { ReleaseBadge } from './ManualValidation';
import { Tile, type TileTrend } from './Overview';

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
  const isReady = r.status === 'ready';
  return (
    <Card
      aria-label="Overall release status"
      role="region"
      className={cn('overflow-hidden border-l-4', isReady ? 'border-l-good' : 'border-l-warning')}
    >
      <CardBody className="grid gap-6 pt-5 lg:grid-cols-[1.35fr_1fr] lg:gap-10">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={cn(
                'grid h-10 w-10 place-items-center rounded-xl',
                isReady ? 'bg-good-tint text-good-ink' : 'bg-warning-tint text-warning-ink',
              )}
              aria-hidden
            >
              {isReady ? <Rocket className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink-2 uppercase">Technical readiness</p>
              <div className="mt-0.5">
                <ReleaseBadge r={readiness(r.status, r.label)} />
              </div>
            </div>
          </div>
          <p className="text-sm">
            <span className="font-display text-[34px] leading-10 font-semibold tabular-nums">{r.readySuites}</span>
            <span className="text-ink-2"> of {r.suites} suites ready for release</span>
          </p>
          <Meter value={r.readySuites} max={r.suites} label="Suites ready for release" tone="good" className="h-2" />
          {r.blockers.length > 0 && (
            <ul className="space-y-1.5 pt-1 text-sm" aria-label="What blocks the release">
              {r.blockers.map((b) => (
                <li key={b.status} className="text-ink-2">
                  <span className="mr-1.5 inline-flex items-center gap-1 rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                    {b.label.replace('BLOCKED – ', '')}
                    <span className="tabular-nums">· {b.suites.length}</span>
                  </span>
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
        <div className="space-y-3 lg:border-l lg:border-border lg:pl-10">
          <div className="flex items-center gap-3">
            <span
              className="grid h-10 w-10 place-items-center rounded-xl bg-accent-tint text-accent-strong"
              aria-hidden
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <p className="text-xs font-semibold tracking-wide text-ink-2 uppercase">Release approval</p>
          </div>
          <p className="text-sm">
            <span className="font-display text-[34px] leading-10 font-semibold tabular-nums">{r.approvedSuites}</span>
            <span className="text-ink-2"> of {r.suites} suites approved by a Test Lead</span>
          </p>
          <Meter value={r.approvedSuites} max={r.suites} label="Suites approved for release" className="h-2" />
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

/** Changes between the two newest recorded builds; none when fewer than two builds exist. */
function buildTrends(e: ExecutiveOverview): { passRate?: TileTrend; failed?: TileTrend; skipped?: TileTrend } {
  const [cur, prev] = e.trends;
  if (!cur || !prev) return {};
  const vs = `build #${cur.buildNo} vs #${prev.buildNo}`;
  const sign = (n: number) => (n > 0 ? '+' : '');
  const count = (a: number, b: number, better: 'up' | 'down'): TileTrend => ({
    delta: a - b,
    better,
    text: `${sign(a - b)}${a - b}`,
    vs,
  });
  const p = cur.totals.passPct,
    q = prev.totals.passPct;
  const pts = p !== null && q !== null ? Math.round((p - q) * 10) / 10 : null;
  return {
    passRate: pts === null ? undefined : { delta: pts, better: 'up', text: `${sign(pts)}${pts} pts`, vs },
    failed: count(cur.totals.failed, prev.totals.failed, 'down'),
    skipped: count(cur.totals.skipped, prev.totals.skipped, 'down'),
  };
}

function Kpis({ e }: { e: ExecutiveOverview }) {
  const k = e.kpis;
  const trend = buildTrends(e);
  const executed = k.passed + k.failed;
  const manualIssues = k.manual.failed + k.manual.mismatch;
  return (
    <div className="space-y-3" aria-label="Key figures">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile
          label="Pass rate"
          icon={Gauge}
          value={executed ? formatPercent((k.passed / executed) * 100) : '—'}
          sub={`${k.passed} passed of ${executed} executed`}
          meter={executed ? { value: k.passed, max: executed, tone: 'good' } : undefined}
          trend={trend.passRate}
        />
        <Tile
          label="Failing now"
          icon={k.failed > 0 ? XCircle : CheckCircle2}
          tone={k.failed > 0 ? 'critical' : 'good'}
          value={k.failed}
          sub={k.failed ? 'latest result per case and browser' : 'nothing failing'}
          trend={trend.failed}
          link={href('/failures')}
        />
        <Tile
          label="Automation coverage"
          icon={Bot}
          value={formatPercent(e.quality.automationCoverage)}
          sub={`${k.automated} of ${k.approved} approved cases`}
          meter={{ value: k.automated, max: k.approved }}
          link={href('/cases', { status: 'Automated' })}
        />
        <Tile
          label="Manual validation"
          icon={ClipboardCheck}
          tone={manualIssues ? 'critical' : undefined}
          value={k.manual.selected ? `${k.manual.done}/${k.manual.selected}` : k.manual.required ? '0' : '—'}
          sub={
            k.manual.selected
              ? `checked by hand${manualIssues ? ` · ${manualIssues} failed or mismatched` : ''}`
              : k.manual.required
                ? `${k.manual.required} required, not sampled`
                : 'none required'
          }
          meter={k.manual.selected ? { value: k.manual.done, max: k.manual.selected } : undefined}
          link={href('/manual')}
        />
        <Tile
          label="Blocked / not executed"
          icon={CircleSlash}
          tone={k.blocked ? 'warning' : undefined}
          value={k.blocked}
          sub="skipped results + blocked manual checks"
          trend={trend.skipped}
        />
      </div>
      <ul
        className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface px-5 py-3 text-sm"
        aria-label="Scope"
      >
        {[
          { label: 'Features', value: k.features, link: href('/suites') },
          { label: 'Suites', value: k.suites, link: href('/suites') },
          { label: 'Active test cases', value: k.cases, link: href('/cases') },
          { label: 'Approved cases', value: k.approved, link: href('/cases', { status: 'Approved' }) },
          { label: 'Automated cases', value: k.automated, link: href('/cases', { status: 'Automated' }) },
        ].map((s) => (
          <li key={s.label}>
            <a className="group inline-flex items-baseline gap-1.5" href={s.link}>
              <span className="font-display text-base font-semibold text-ink tabular-nums">{s.value}</span>
              <span className="text-ink-2 group-hover:text-accent group-hover:underline">{s.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const featureCounts = (f: FeatureHealth) => ({
  total: f.passed + f.failed + f.skipped,
  passed: f.passed,
  failed: f.failed,
  broken: 0,
  skipped: f.skipped,
  flaky: f.flaky,
});

function FeatureTable({ features }: { features: FeatureHealth[] }) {
  return (
    <Card>
      <CardHeader
        title="Feature health"
        subtitle="Latest result per case and browser. Click a feature for its suites."
      />
      <CardBody>
        <Table aria-label="Feature health">
          <thead>
            <tr>
              <Th>Feature</Th>
              <Th>Automated</Th>
              <Th>Results</Th>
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
                  <a className="font-semibold text-accent hover:underline" href={featureLink(f)}>
                    {f.feature}
                  </a>
                  <div className="text-xs text-ink-3">{f.suiteIds.length} suite(s)</div>
                </Td>
                <Td className="min-w-[110px]">
                  <div className="text-xs text-ink-2 tabular-nums">
                    <span className="font-semibold text-ink">{f.automated}</span> of {f.total}
                  </div>
                  <Meter value={f.automated} max={f.total} label={`${f.feature}: automated cases`} className="mt-1" />
                </Td>
                <Td className="min-w-[150px]">
                  <StatusBar counts={featureCounts(f)} label={`${f.feature} results`} />
                  <div className="mt-1 text-xs text-ink-2 tabular-nums">
                    {f.passPct === null ? 'No results yet' : `${formatPercent(f.passPct)} pass`}
                    {f.failed > 0 && <span className="font-semibold text-critical-ink"> · {f.failed} failed</span>}
                    {f.skipped > 0 && <span> · {f.skipped} not run</span>}
                    {f.flaky > 0 && <span> · {f.flaky} flaky</span>}
                  </div>
                </Td>
                <Td className="text-xs whitespace-nowrap">
                  {f.lastCi ? (
                    <a
                      className="text-accent hover:underline"
                      href={href('/runs', { run: f.lastCi.runId })}
                      title={formatDateTime(f.lastCi.at)}
                    >
                      {timeAgo(f.lastCi.at)}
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
                  <div className="mt-0.5 text-xs text-ink-3">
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
              <dd className="font-display text-xl font-semibold tabular-nums">
                {formatPercent(e.quality.automationCoverage)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Flaky tests</dt>
              <dd className="font-display text-xl font-semibold tabular-nums">{e.quality.flakyTests}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Approved, not automated</dt>
              <dd className="font-display text-xl font-semibold tabular-nums">{e.quality.unautomated}</dd>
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

/**
 * The release and quality part of Overview. `strip` follows the key figures (Overview puts what changed
 * since yesterday there); `aside` is shown above the feature table (Overview puts what needs
 * attention and the latest run there), so what to do next is seen before the detail.
 */
export function ExecutiveSection({ aside, strip }: { aside?: ReactNode; strip?: ReactNode }) {
  const state = useApi<ExecutiveOverview>('/api/executive');
  useRunsReload(state.reload);
  useManualReload(state.reload);
  useLifecycleReload(state.reload);
  return (
    <section aria-labelledby="exec-h" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="exec-h" className="text-lg font-semibold">
          Release and quality
        </h2>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(e) => (
          <div className="space-y-4">
            <ReleaseHero e={e} />
            <Kpis e={e} />
            {strip}
            {aside && <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">{aside}</div>}
            <FeatureTable features={e.features} />
            <Analytics e={e} />
          </div>
        )}
      </AsyncView>
    </section>
  );
}
