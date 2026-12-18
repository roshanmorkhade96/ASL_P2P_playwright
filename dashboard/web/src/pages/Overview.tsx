import { AlertTriangle, CheckCircle2, ExternalLink, GitCommit, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Overview } from '@shared/types';
import { IntegrationBadge, ResultBadge } from '../components/badges';
import { StatusBar, StatusLegend } from '../components/StatusBar';
import { HBarChart } from '../components/HBarChart';
import { AsyncView, Freshness, NotAvailable } from '../components/states';
import { Card, CardBody, CardHeader, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { ExecutiveSection } from './Executive';
import { href, navigate } from '../lib/router';
import { formatDateTime, formatDuration, formatPercent, timeAgo } from '../lib/utils';

export function Tile({ label, value, sub, link }: { label: string; value: ReactNode; sub?: ReactNode; link?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-ink-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-2">{sub}</p>}
    </>
  );
  return link ? (
    <a href={link} className="block rounded-lg border border-border bg-surface p-4 hover:border-accent/50">
      {body}
    </a>
  ) : (
    <div className="rounded-lg border border-border bg-surface p-4">{body}</div>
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

const LEVEL_ICON = {
  critical: <XCircle className="h-4 w-4 shrink-0 text-critical-ink" aria-label="Problem" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 text-warning-ink" aria-label="Warning" />,
  info: <Info className="h-4 w-4 shrink-0 text-accent" aria-label="Note" />,
};

function OverviewBody({ o }: { o: Overview }) {
  const c = o.cases;
  const attention = attentionItems(o);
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
          link={href('/cases', { status: 'Needs-update' })}
        />
      </div>

      <Card>
        <CardHeader title="Needs attention" subtitle="From the case files, the test list, git and integration checks" />
        <CardBody>
          {attention.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <CheckCircle2 className="h-4 w-4 text-good-ink" aria-hidden /> Nothing needs attention.
            </p>
          ) : (
            <ul className="space-y-2">
              {attention.map((a, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  {LEVEL_ICON[a.level]}
                  {a.link ? (
                    <a className="hover:text-accent hover:underline" href={a.link}>
                      {a.text}
                    </a>
                  ) : (
                    <span>{a.text}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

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
                  <Th className="text-right">Coverage</Th>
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
                    <Td className="text-right tabular-nums">{formatPercent(r.percent)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardBody>
        </Card>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Test execution"
            subtitle={
              o.latestRun
                ? `Latest recorded run · ${o.runsRecorded} run(s) recorded`
                : 'From allure-results/ after each run'
            }
            actions={
              <a className="text-xs text-accent hover:underline" href={href('/runs')}>
                Run history
              </a>
            }
          />
          <CardBody>
            {o.latestRun ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Tile
                    label="Started"
                    value={<span className="text-base">{formatDateTime(o.latestRun.startedAt)}</span>}
                    sub={timeAgo(o.latestRun.startedAt)}
                    link={href('/runs', { run: o.latestRun.runId })}
                  />
                  <Tile label="Pass rate" value={formatPercent(o.latestRun.passRate)} sub="passed ÷ executed" />
                  <Tile
                    label="Failed + broken"
                    value={o.latestRun.failed + o.latestRun.broken}
                    sub={`of ${o.latestRun.total} results`}
                  />
                  <Tile
                    label="Duration"
                    value={<span className="text-base">{formatDuration(o.latestRun.durationMs)}</span>}
                    sub={o.latestRun.projects.join(', ')}
                  />
                </div>
                <StatusLegend counts={o.latestRun} />
                {o.latestRun.byProject.map((p) => (
                  <div key={p.project} className="grid grid-cols-[130px_1fr] items-center gap-2 text-xs">
                    <span className="truncate">{p.project}</span>
                    <StatusBar counts={p} label={p.project} />
                  </div>
                ))}
                {o.latestRun.failedResults.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {o.latestRun.failedResults.slice(0, 6).map((r) => (
                      <li key={r.resultId} className="flex items-start gap-2">
                        <ResultBadge status={r.status} />
                        <a
                          className="text-accent hover:underline"
                          href={href('/runs', { run: r.runId, result: String(r.resultId) })}
                        >
                          {r.title}
                        </a>
                        <span className="text-xs text-ink-3">{r.project}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <NotAvailable title="No run recorded yet">
                Runs are recorded when they finish while the dashboard is running.
                {o.rawResultFiles
                  ? ` allure-results/ holds ${o.rawResultFiles} file(s) that were not recorded as a run (a listing, or a run still in progress).`
                  : ''}
              </NotAvailable>
            )}
          </CardBody>
        </Card>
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
                  o.agentCollector.hookInstalled
                    ? 'No agent activity recorded yet'
                    : 'The agent event hook is not wired'
                }
              >
                {o.agentCollector.hookInstalled
                  ? 'The hook records events from the next subagent run, gate question or gated command. Past sessions are not backfilled.'
                  : 'Add .claude/hooks/agent-events.mjs to .claude/settings.json (see dashboard/README.md).'}
              </NotAvailable>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Integrations"
            actions={
              <a className="text-xs text-accent hover:underline" href={href('/settings')}>
                Details
              </a>
            }
          />
          <CardBody>
            <ul className="divide-y divide-border">
              {o.integrations.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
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
              <ul className="divide-y divide-border">
                {o.recentCommits.map((cm) => (
                  <li key={cm.sha} className="flex items-start gap-2 py-2 text-sm">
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

      <details className="rounded-lg border border-border bg-surface p-4 text-sm">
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

export function OverviewPage() {
  const state = useApi<Overview>('/api/overview');
  return (
    <div className="mx-auto max-w-[1400px] space-y-3 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">
          Release status and quality from the recorded runs, manual validation and release decisions; the repository
          details follow below.
        </p>
      </div>
      <ExecutiveSection />
      <section aria-labelledby="repo-h" className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="repo-h" className="text-base font-semibold">
            Cases, repository and integrations
          </h2>
          <Freshness state={state} />
        </div>
        <AsyncView state={state}>{(o) => <OverviewBody o={o} />}</AsyncView>
      </section>
    </div>
  );
}
