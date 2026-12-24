import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Bug,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  GitCommit,
  Info,
  MessageSquareWarning,
  Minus,
  Moon,
  PlayCircle,
  Rocket,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Overview, RecentChanges } from '@shared/types';
import { IntegrationBadge, ResultBadge } from '../components/badges';
import { StatusBar, StatusLegend } from '../components/StatusBar';
import { HBarChart } from '../components/HBarChart';
import { AsyncView, Freshness, NotAvailable } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Meter, Table, Td, Th, type MeterTone } from '../components/ui/primitives';
import { useApi, type ApiState } from '../lib/api';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { ExecutiveSection } from './Executive';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration, formatPercent, timeAgo } from '../lib/utils';

type TileTone = 'good' | 'warning' | 'critical';
const TILE_ICON_TONE: Record<TileTone | 'default', string> = {
  default: 'bg-accent-tint text-accent-strong',
  good: 'bg-good-tint text-good-ink',
  warning: 'bg-warning-tint text-warning-ink',
  critical: 'bg-critical-tint text-critical-ink',
};

/** A change between two recorded builds, shown under a figure. `better` says which direction is good. */
export interface TileTrend {
  delta: number;
  better: 'up' | 'down';
  /** e.g. "+2.1 pts" or "+1"; the sign is part of the text. */
  text: string;
  /** What the change is measured against, e.g. "build #8 vs #7". */
  vs: string;
}

function TrendLine({ t }: { t: TileTrend }) {
  const flat = t.delta === 0;
  const good = !flat && t.delta > 0 === (t.better === 'up');
  const Icon = flat ? Minus : t.delta > 0 ? TrendingUp : TrendingDown;
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs" title={`Measured ${t.vs}`}>
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-semibold',
          flat ? 'bg-surface-2 text-ink-2' : good ? 'bg-good-tint text-good-ink' : 'bg-critical-tint text-critical-ink',
        )}
      >
        <Icon className="h-3 w-3" aria-hidden />
        {flat ? 'no change' : t.text}
        <span className="sr-only">{flat ? '' : good ? ' (better)' : ' (worse)'}</span>
      </span>
      <span className="text-ink-3">{t.vs}</span>
    </p>
  );
}

/** A headline figure. The label and the value share one parent, so the label always reads with its value. */
export function Tile({
  label,
  value,
  sub,
  link,
  icon: Icon,
  tone,
  meter,
  trend,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  link?: string;
  icon?: LucideIcon;
  tone?: TileTone;
  meter?: { value: number; max: number; tone?: MeterTone };
  trend?: TileTrend;
}) {
  const body = (
    <>
      {Icon && (
        <span
          className={cn(
            'absolute top-4 right-4 grid h-8 w-8 place-items-center rounded-lg',
            TILE_ICON_TONE[tone ?? 'default'],
          )}
          aria-hidden
        >
          <Icon className="h-4 w-4" />
        </span>
      )}
      <p className={cn('text-[13px] font-medium text-ink-2', Icon && 'pr-10')}>{label}</p>
      <p
        className={cn(
          'mt-1.5 font-display text-[26px] leading-8 font-semibold tabular-nums',
          tone === 'critical' && 'text-critical-ink',
        )}
      >
        {value}
      </p>
      {meter && <Meter value={meter.value} max={meter.max} label={label} tone={meter.tone} className="mt-2" />}
      {sub && <p className="mt-1.5 text-xs text-ink-2">{sub}</p>}
      {trend && <TrendLine t={trend} />}
    </>
  );
  const box = 'relative block rounded-xl border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]';
  return link ? (
    <a href={link} className={cn(box, 'transition hover:-translate-y-px hover:border-accent/60 hover:shadow-md')}>
      {body}
    </a>
  ) : (
    <div className={box}>{body}</div>
  );
}

interface Attention {
  level: 'critical' | 'warning' | 'info';
  text: ReactNode;
  link?: string;
}

function attentionItems(o: Overview): Attention[] {
  const c = o.cases;
  const items: Attention[] = [];
  for (const p of o.caseProblems) items.push({ level: 'critical', text: `Case file problem: ${p}` });
  if (c.discrepancies.automatedWithoutTest.length)
    items.push({
      level: 'critical',
      text: `${c.discrepancies.automatedWithoutTest.length} case(s) marked Automated but no test found: ${c.discrepancies.automatedWithoutTest.join(', ')}`,
      link: href('/cases', { automation: 'automated-missing-test' }),
    });
  if (c.discrepancies.testWithoutAutomatedStatus.length)
    items.push({
      level: 'warning',
      text: `${c.discrepancies.testWithoutAutomatedStatus.length} case(s) have a test but are not marked Automated: ${c.discrepancies.testWithoutAutomatedStatus.join(', ')}`,
      link: href('/cases', { automation: 'has-test-not-marked' }),
    });
  const needsUpdate = c.coverage.excluded.needsUpdate;
  if (needsUpdate)
    items.push({
      level: 'warning',
      text: `${needsUpdate} case(s) are Needs-update: the requirement changed and they wait for re-approval (Gate 1)`,
      link: href('/cases', { status: 'Needs-update' }),
    });
  if (c.coverage.approvedNotAutomated)
    items.push({
      level: 'info',
      text: `${c.coverage.approvedNotAutomated} approved case(s) are not automated yet (manual gap)`,
      link: href('/cases', { status: 'Approved' }),
    });
  if (o.pendingCaseChanges.length)
    items.push({
      level: 'info',
      text: `${o.pendingCaseChanges.length} case file(s) have uncommitted edits (review with git diff): ${o.pendingCaseChanges.join(', ')}`,
    });
  if (o.latestRun && o.latestRun.failed + o.latestRun.broken > 0)
    items.push({
      level: 'critical',
      text: `${o.latestRun.failed + o.latestRun.broken} test(s) failed in the latest recorded run (${formatDateTime(o.latestRun.startedAt)})`,
      link: href('/runs', { run: o.latestRun.runId, rstatus: 'failed' }),
    });
  if (o.agents?.pendingApprovals)
    items.push({
      level: 'warning',
      text: `${o.agents.pendingApprovals} question(s) from Claude Code wait for an answer in the session`,
      link: href('/workflows', { status: 'waiting_approval' }),
    });
  if (o.agentCollector.ingestErrors)
    items.push({
      level: 'warning',
      text: `${o.agentCollector.ingestErrors} agent event line(s) could not be read${o.agentCollector.lastIngestError ? `: ${o.agentCollector.lastIngestError}` : ''}`,
      link: href('/agents'),
    });
  for (const i of o.integrations.filter((x) => x.state === 'error'))
    items.push({ level: 'critical', text: `${i.name}: ${i.lastError ?? i.summary}`, link: href('/settings') });
  return items;
}

const LEVEL_STYLE = {
  critical: { icon: XCircle, box: 'bg-critical-tint text-critical-ink', label: 'Problem' },
  warning: { icon: AlertTriangle, box: 'bg-warning-tint text-warning-ink', label: 'Warning' },
  info: { icon: Info, box: 'bg-accent-tint text-accent-strong', label: 'Note' },
} as const;
const LEVEL_ORDER = { critical: 0, warning: 1, info: 2 } as const;

/** What to look at next, most serious first. Each row opens the page that explains it. */
function AttentionCard({ o }: { o: Overview }) {
  const items = attentionItems(o).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const critical = items.filter((i) => i.level === 'critical').length;
  return (
    <Card role="region" aria-label="Needs attention">
      <CardHeader
        title="Needs attention"
        subtitle="From the case files, the test list, git and integration checks"
        actions={
          items.length > 0 && (
            <Badge tone={critical ? 'critical' : 'warning'}>
              {items.length} item{items.length === 1 ? '' : 's'}
            </Badge>
          )
        }
      />
      <CardBody>
        {items.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg bg-good-tint p-4 text-sm text-good-ink">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
            <span>
              <strong className="font-semibold">All clear.</strong> Nothing needs attention.
            </span>
          </div>
        ) : (
          <ul className="-mx-2 space-y-0.5">
            {items.map((a, i) => {
              const s = LEVEL_STYLE[a.level];
              const Icon = s.icon;
              const content = (
                <>
                  <span className={cn('mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg', s.box)}>
                    <Icon className="h-4 w-4" aria-label={s.label} />
                  </span>
                  <span className="min-w-0 flex-1 text-sm leading-5 break-words">{a.text}</span>
                  {a.link && <ChevronRight className="mt-1.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />}
                </>
              );
              return (
                <li key={i}>
                  {a.link ? (
                    <a className="flex items-start gap-3 rounded-lg p-2 hover:bg-surface-2" href={a.link}>
                      {content}
                    </a>
                  ) : (
                    <div className="flex items-start gap-3 p-2">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function LatestRunCard({ o }: { o: Overview }) {
  const r = o.latestRun;
  return (
    <Card role="region" aria-label="Latest run">
      <CardHeader
        title="Latest run"
        subtitle={r ? `${o.runsRecorded} run(s) recorded` : 'From allure-results/ after each run'}
        actions={
          r && (
            <a
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
              href={href('/runs', { run: r.runId })}
            >
              Open <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </a>
          )
        }
      />
      <CardBody className="space-y-3">
        {r ? (
          <>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="font-display text-[26px] leading-8 font-semibold tabular-nums">
                  {formatPercent(r.passRate)}
                </p>
                <p className="text-xs text-ink-2">pass rate · passed ÷ executed</p>
              </div>
              <div className="text-right text-xs text-ink-2">
                <p className="text-ink" title={r.startedAt ?? undefined}>
                  {timeAgo(r.startedAt)}
                </p>
                <p>{formatDuration(r.durationMs)}</p>
              </div>
            </div>
            <StatusBar counts={r} label="Latest run" className="h-3" />
            <StatusLegend counts={r} />
            <p className="text-xs text-ink-3">{r.projects.join(' · ')}</p>
          </>
        ) : (
          <NotAvailable title="No run recorded yet">
            Runs are recorded when they finish while the dashboard is running.
          </NotAvailable>
        )}
      </CardBody>
    </Card>
  );
}

interface ChangeItem {
  label: string;
  value: number;
  sub?: string;
  link: string;
  icon: LucideIcon;
  /** How a non-zero count reads: good news, bad news, or neither. */
  tone?: 'good' | 'critical';
}

const CHANGE_TONE = {
  good: 'bg-good-tint text-good-ink',
  critical: 'bg-critical-tint text-critical-ink',
  neutral: 'bg-accent-tint text-accent-strong',
};

/** What changed in the last 24 hours, from dated records only: a quiet day shows a quiet strip. */
/** The page owns the request, so it starts with the others instead of after the release data. */
function useRecentChanges(): ApiState<RecentChanges> {
  const state = useApi<RecentChanges>('/api/changes/recent?hours=24');
  useRunsReload(state.reload);
  useManualReload(state.reload);
  useLifecycleReload(state.reload);
  return state;
}

function SinceYesterday({ state }: { state: ApiState<RecentChanges> }) {
  return (
    <Card role="region" aria-label="Since yesterday">
      <CardHeader
        title="Since yesterday"
        subtitle="The last 24 hours, from recorded runs, reviews, decisions and manual checks"
      />
      <CardBody>
        <AsyncView state={state}>{(c) => <ChangesBody c={c} />}</AsyncView>
      </CardBody>
    </Card>
  );
}

function ChangesBody({ c }: { c: RecentChanges }) {
  const approvals = c.approvals.cases + c.approvals.plans + c.approvals.code;
  const decisions = c.releaseDecisions.approved + c.releaseDecisions.rejected;
  const manual = c.manual.passed + c.manual.failed + c.manual.blocked;
  const failedRunLink = c.runs.latestRunId
    ? href('/runs', { run: c.runs.latestRunId, rstatus: 'failed' })
    : href('/failures');
  const items: ChangeItem[] = [
    {
      label: 'Runs recorded',
      value: c.runs.count,
      sub: c.runs.count ? `${c.runs.passed} passed · ${c.runs.failed} failed` : undefined,
      link: href('/runs'),
      icon: PlayCircle,
    },
    { label: 'Newly failing', value: c.newlyFailing.count, link: failedRunLink, icon: XCircle, tone: 'critical' },
    { label: 'Fixed', value: c.fixed.count, link: href('/runs'), icon: CheckCircle2, tone: 'good' },
    {
      label: 'New failure groups',
      value: c.newFailureGroups.count,
      sub: c.newFailureGroups.categories.map((g) => `${g.count} ${g.category}`).join(' · ') || undefined,
      link: href('/failures'),
      icon: ShieldAlert,
      tone: 'critical',
    },
    {
      label: 'Approvals',
      value: approvals,
      sub: approvals ? `${c.approvals.cases} cases · ${c.approvals.plans} plans · ${c.approvals.code} code` : undefined,
      link: href('/audit'),
      icon: BadgeCheck,
      tone: 'good',
    },
    {
      label: 'Changes requested',
      value: c.approvals.changesRequested,
      link: href('/audit'),
      icon: MessageSquareWarning,
    },
    {
      label: 'Release decisions',
      value: decisions,
      sub: decisions ? `${c.releaseDecisions.approved} approved · ${c.releaseDecisions.rejected} rejected` : undefined,
      link: href('/builds'),
      icon: Rocket,
    },
    {
      label: 'Manual checks',
      value: manual,
      sub: manual ? `${c.manual.passed} passed · ${c.manual.failed} failed · ${c.manual.blocked} blocked` : undefined,
      link: href('/manual'),
      icon: ClipboardList,
      tone: c.manual.failed ? 'critical' : undefined,
    },
    { label: 'Defects linked', value: c.defectsLinked, link: href('/jira'), icon: Bug },
  ];
  const quiet = items.every((i) => i.value === 0);
  const tests = [
    ...c.newlyFailing.tests.map((t) => ({ ...t, kind: 'failing' as const })),
    ...c.fixed.tests.map((t) => ({ ...t, kind: 'fixed' as const })),
  ];
  return (
    <div className="space-y-4">
      {quiet && (
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <Moon className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
          Quiet: nothing was recorded in the last 24 hours (no runs, reviews, decisions, manual checks or defect links).
        </p>
      )}
      {!quiet && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9" aria-label="Changes">
          {items.map((i) => {
            const Icon = i.icon;
            const active = i.value > 0;
            return (
              <li key={i.label}>
                <a
                  href={i.link}
                  className={cn(
                    'flex h-full items-start gap-2.5 rounded-lg border p-3 transition hover:border-accent/60',
                    active ? 'border-border bg-surface' : 'border-line bg-surface-2/60',
                  )}
                >
                  <span
                    className={cn(
                      'grid h-7 w-7 shrink-0 place-items-center rounded-md',
                      active ? CHANGE_TONE[i.tone ?? 'neutral'] : 'bg-surface-2 text-ink-3',
                    )}
                    aria-hidden
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        'block font-display text-lg leading-6 font-semibold tabular-nums',
                        !active && 'text-ink-3',
                      )}
                    >
                      {i.value}
                    </span>
                    <span className="block text-xs text-ink-2">{i.label}</span>
                    {i.sub && <span className="mt-0.5 block text-[11px] leading-4 text-ink-3">{i.sub}</span>}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {tests.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Tests that changed">
          {tests.map((t) => (
            <li key={`${t.kind}:${t.title}:${t.project}`} className="flex flex-wrap items-center gap-2">
              <Badge tone={t.kind === 'failing' ? 'critical' : 'good'}>
                {t.kind === 'failing' ? 'Now failing' : 'Fixed'}
              </Badge>
              <a className="text-accent hover:underline" href={href('/runs', { run: t.runId })}>
                {t.title}
              </a>
              <span className="text-xs text-ink-3">{t.project}</span>
            </li>
          ))}
          {c.newlyFailing.count + c.fixed.count > tests.length && (
            <li className="text-xs text-ink-3">
              and {c.newlyFailing.count + c.fixed.count - tests.length} more in Test Execution Center
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function OverviewAside({ state }: { state: ApiState<Overview> }) {
  return (
    <AsyncView state={state}>
      {(o) => (
        <>
          <AttentionCard o={o} />
          <LatestRunCard o={o} />
        </>
      )}
    </AsyncView>
  );
}

function CasesTab({ o }: { o: Overview }) {
  const c = o.cases;
  const coverageRows = c.coverage.byFeature.filter((r) => r.eligible > 0);
  const noEligible = c.coverage.byFeature.filter((r) => r.eligible === 0).map((r) => r.key);
  const statusCount = (s: string) => c.byStatus.find((x) => x.key === s)?.count ?? 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile label="Test cases" value={c.total} sub={`${c.byFeature.length} feature files`} link={href('/cases')} />
        <Tile
          label="Automation coverage"
          value={formatPercent(c.coverage.percent)}
          sub={`${c.coverage.automated} of ${c.coverage.eligible} eligible cases`}
          meter={{ value: c.coverage.automated, max: c.coverage.eligible }}
        />
        <Tile
          label="Approved, not automated"
          value={c.coverage.approvedNotAutomated}
          sub="Manual gap"
          link={href('/cases', { status: 'Approved' })}
        />
        <Tile label="Draft (awaiting Gate 1)" value={statusCount('Draft')} link={href('/cases', { status: 'Draft' })} />
        <Tile
          label="Needs-update"
          value={statusCount('Needs-update')}
          tone={statusCount('Needs-update') ? 'warning' : undefined}
          link={href('/cases', { status: 'Needs-update' })}
        />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Cases by status" subtitle="Click a bar to list those cases" />
          <CardBody>
            <HBarChart
              ariaLabel="Cases by status"
              valueLabel="Cases"
              labelWidth={110}
              data={c.byStatus.map((s) => ({
                label: s.key,
                value: s.count,
                onSelect: () => navigate('/cases', { status: s.key }),
              }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Automation coverage by feature"
            subtitle="Automated ÷ (Approved + Automated). Features with no approved cases are listed below the chart."
          />
          <CardBody>
            {coverageRows.length ? (
              <HBarChart
                ariaLabel="Automation coverage by feature"
                valueLabel="Coverage"
                format={(v) => `${v}%`}
                domainMax={100}
                labelWidth={170}
                data={coverageRows.map((r) => ({
                  label: r.key,
                  value: r.percent ?? 0,
                  detail: `${r.automated} of ${r.eligible} eligible automated; ${r.gap} manual`,
                  onSelect: () => navigate('/cases', { feature: r.key }),
                }))}
              />
            ) : (
              <p className="text-sm text-ink-2">No feature has approved cases yet.</p>
            )}
            {noEligible.length > 0 && (
              <p className="mt-3 text-xs text-ink-2">
                No approved cases yet (coverage not applicable): {noEligible.join(', ')}
              </p>
            )}
          </CardBody>
        </Card>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Cases by priority" />
          <CardBody>
            <HBarChart
              ariaLabel="Cases by priority"
              valueLabel="Cases"
              labelWidth={70}
              data={c.byPriority.map((p) => ({
                label: p.key,
                value: p.count,
                onSelect: () => navigate('/cases', { priority: p.key }),
              }))}
            />
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Coverage by requirement" subtitle="From each case's Requirement field" />
          <CardBody>
            <Table aria-label="Coverage by requirement">
              <thead>
                <tr>
                  <Th>Requirement</Th>
                  <Th className="text-right">Cases</Th>
                  <Th className="text-right">Eligible</Th>
                  <Th className="text-right">Automated</Th>
                  <Th className="w-40">Coverage</Th>
                </tr>
              </thead>
              <tbody>
                {c.coverage.byRequirement.map((r) => (
                  <tr key={r.key}>
                    <Td>
                      <a className="text-accent hover:underline" href={href('/cases', { requirement: r.key })}>
                        {r.key}
                      </a>
                    </Td>
                    <Td className="text-right tabular-nums">
                      {c.byRequirement.find((x) => x.key === r.key)?.count ?? 0}
                    </Td>
                    <Td className="text-right tabular-nums">{r.eligible}</Td>
                    <Td className="text-right tabular-nums">{r.automated}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Meter value={r.automated} max={r.eligible} label={`${r.key} coverage`} />
                        <span className="w-12 shrink-0 text-right text-xs tabular-nums">
                          {formatPercent(r.percent)}
                        </span>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardBody>
        </Card>
      </div>
      <details className="rounded-xl border border-border bg-surface p-5 text-sm">
        <summary className="cursor-pointer font-medium">How coverage is calculated</summary>
        <div className="mt-2 space-y-1 text-ink-2">
          <p>
            <strong className="text-ink">Coverage = Automated ÷ (Approved + Automated) × 100.</strong> Only Approved and
            Automated cases may be used in a spec, so they are the eligible set.
          </p>
          <p>
            Excluded from both sides: Draft ({c.coverage.excluded.draft}, not reviewed yet), Needs-update (
            {c.coverage.excluded.needsUpdate}, waiting for re-approval), Deprecated ({c.coverage.excluded.deprecated},
            retired)
            {c.coverage.excluded.unknown ? ` and ${c.coverage.excluded.unknown} with an unrecognised status` : ''}.
          </p>
          <p>
            Coverage uses the status a person approved in test-cases/. Where the Playwright test list disagrees (a test
            without the status, or the status without a test), it is listed under "Needs attention" instead of being
            counted silently.
          </p>
        </div>
      </details>
    </div>
  );
}

function ExecutionTab({ o }: { o: Overview }) {
  const r = o.latestRun;
  if (!r)
    return (
      <Card>
        <CardBody className="pt-5">
          <NotAvailable title="No run recorded yet">
            Runs are recorded when they finish while the dashboard is running.
            {o.rawResultFiles
              ? ` allure-results/ holds ${o.rawResultFiles} file(s) that were not recorded as a run (a listing, or a run still in progress).`
              : ''}
          </NotAvailable>
        </CardBody>
      </Card>
    );
  return (
    <Card>
      <CardHeader
        title="Latest recorded run"
        subtitle={`${o.runsRecorded} run(s) recorded`}
        actions={
          <a className="text-sm text-accent hover:underline" href={href('/runs')}>
            Run history
          </a>
        }
      />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile
            label="Started"
            value={<span className="text-base">{formatDateTime(r.startedAt)}</span>}
            sub={timeAgo(r.startedAt)}
            link={href('/runs', { run: r.runId })}
          />
          <Tile label="Pass rate" value={formatPercent(r.passRate)} sub="passed ÷ executed" />
          <Tile
            label="Failed + broken"
            value={r.failed + r.broken}
            tone={r.failed + r.broken ? 'critical' : undefined}
            sub={`of ${r.total} results`}
          />
          <Tile
            label="Duration"
            value={<span className="text-base">{formatDuration(r.durationMs)}</span>}
            sub={r.projects.join(', ')}
          />
        </div>
        <StatusLegend counts={r} />
        <div className="space-y-2">
          {r.byProject.map((p) => (
            <div key={p.project} className="grid grid-cols-[150px_1fr] items-center gap-3 text-sm">
              <span className="truncate">{p.project}</span>
              <StatusBar counts={p} label={p.project} />
            </div>
          ))}
        </div>
        {r.failedResults.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold">Failed results</h3>
            <ul className="space-y-1 text-sm">
              {r.failedResults.slice(0, 6).map((x) => (
                <li key={x.resultId} className="flex items-start gap-2">
                  <ResultBadge status={x.status} />
                  <a
                    className="text-accent hover:underline"
                    href={href('/runs', { run: x.runId, result: String(x.resultId) })}
                  >
                    {x.title}
                  </a>
                  <span className="text-xs text-ink-3">{x.project}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function AgentsTab({ o }: { o: Overview }) {
  return (
    <Card>
      <CardHeader
        title="AI agents"
        subtitle={
          o.agentCollector.lastEventAt
            ? `Last event ${timeAgo(o.agentCollector.lastEventAt)}`
            : 'From the agent event hook'
        }
      />
      <CardBody>
        {o.agents ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Tile
              label="Workflows"
              value={o.agents.workflows}
              sub={`${o.agents.workflowsRunning} active · ${o.agents.workflowsEnded} ended`}
              link={href('/workflows')}
            />
            <Tile label="Agents running" value={o.agents.running} link={href('/agents', { status: 'running' })} />
            <Tile
              label="Open questions"
              value={o.agents.pendingApprovals}
              tone={o.agents.pendingApprovals ? 'warning' : undefined}
              sub="gate or other question awaiting an answer"
              link={href('/workflows')}
            />
            <Tile
              label="Agent runs"
              value={o.agents.executions}
              sub={`${o.agents.executionsCompleted} completed · ${o.agents.executionsFailed} failed`}
              link={href('/agents')}
            />
            <Tile
              label="Success rate"
              value={o.agents.successRate === null ? '—' : formatPercent(o.agents.successRate)}
              sub="completed ÷ finished runs"
            />
            <Tile label="Average run" value={formatDuration(o.agents.avgExecutionMs)} />
          </div>
        ) : (
          <NotAvailable
            title={
              o.agentCollector.hookInstalled ? 'No agent activity recorded yet' : 'The agent event hook is not wired'
            }
          >
            {o.agentCollector.hookInstalled
              ? 'The hook records events from the next subagent run, gate question or gated command. Past sessions are not backfilled.'
              : 'Add .claude/hooks/agent-events.mjs to .claude/settings.json (see dashboard/README.md).'}
          </NotAvailable>
        )}
      </CardBody>
    </Card>
  );
}

function RepositoryTab({ o }: { o: Overview }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader
          title="Integrations"
          actions={
            <a className="text-sm text-accent hover:underline" href={href('/settings')}>
              Details
            </a>
          }
        />
        <CardBody>
          <ul className="divide-y divide-line">
            {o.integrations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>{i.name}</span>
                <span className="flex items-center gap-2">
                  {i.lastSuccessAt && (
                    <span className="text-xs text-ink-3" title={i.lastSuccessAt}>
                      last OK {timeAgo(i.lastSuccessAt)}
                    </span>
                  )}
                  <IntegrationBadge state={i.state} />
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Recent commits" subtitle={`Local git history · branch ${o.repo.branch ?? 'unknown'}`} />
        <CardBody>
          {o.recentCommits.length === 0 ? (
            <p className="text-sm text-ink-2">No commits readable from local git.</p>
          ) : (
            <ul className="divide-y divide-line">
              {o.recentCommits.map((cm) => (
                <li key={cm.sha} className="flex items-start gap-2 py-2.5 text-sm">
                  <GitCommit className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{cm.subject}</p>
                    <p className="text-xs text-ink-2">
                      <span className="font-mono">{cm.shortSha}</span> · {cm.author} ·{' '}
                      <span title={cm.date}>{formatDateTime(cm.date)}</span>
                    </p>
                  </div>
                  {cm.url && (
                    <a
                      href={cm.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      aria-label={`Open commit ${cm.shortSha}`}
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-ink-3 hover:text-accent" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

const TABS = [
  { id: 'cases', label: 'Test cases', render: (o: Overview) => <CasesTab o={o} /> },
  { id: 'execution', label: 'Execution', render: (o: Overview) => <ExecutionTab o={o} /> },
  { id: 'agents', label: 'AI agents', render: (o: Overview) => <AgentsTab o={o} /> },
  { id: 'repo', label: 'Repository & integrations', render: (o: Overview) => <RepositoryTab o={o} /> },
] as const;
type TabId = (typeof TABS)[number]['id'];

function Details({ state }: { state: ApiState<Overview> }) {
  const [tab, setTab] = useState<TabId>('cases');
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <section aria-labelledby="details-h" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="details-h" className="text-lg font-semibold">
          Details
        </h2>
        <Freshness state={state} />
      </div>
      <div
        className="flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]"
        role="tablist"
        aria-label="Overview details"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`ov-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="ov-tabpanel"
            className={cn(
              '-mb-px cursor-pointer border-b-2 px-4 py-2.5 text-sm whitespace-nowrap',
              tab === t.id
                ? 'border-accent font-semibold text-accent-strong'
                : 'border-transparent text-ink-2 hover:text-ink',
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="ov-tabpanel" role="tabpanel" aria-labelledby={`ov-tab-${current.id}`}>
        <AsyncView state={state}>{(o) => current.render(o)}</AsyncView>
      </div>
    </section>
  );
}

export function OverviewPage() {
  const state = useApi<Overview>('/api/overview');
  const changes = useRecentChanges();
  useRunsReload(state.reload);
  return (
    <div className="mx-auto max-w-[1440px] space-y-8 p-4 md:p-6">
      <ExecutiveSection strip={<SinceYesterday state={changes} />} aside={<OverviewAside state={state} />} />
      <Details state={state} />
    </div>
  );
}
