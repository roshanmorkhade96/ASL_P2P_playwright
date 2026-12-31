// v2 Phase 5: Suite Control Center. Project → Feature → Suite → Test case → Execution. A suite is one case file. Every
// value comes from the case files, the Playwright list and the recorded runs; Phase 6 adds the suite's manual
// validation and release status (final release approval comes with Phase 8). Running a suite opens the guarded Run tests control (approved cases only,
// data-changing tests confirmed one by one, reviewed code only); nothing runs from this page directly.
import { AlertTriangle, ExternalLink, FolderTree, Play } from 'lucide-react';
import { useState } from 'react';
import type { SuiteCase, SuiteDetail, SuitesView, SuiteSummary } from '@shared/types';
import { CaseStatusBadge, ResultBadge } from '../components/badges';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { ReleasePanel } from './ManualValidation';
import { ReleaseApprovalPanel } from '../components/ReleaseApproval';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration, formatPercent } from '../lib/utils';

const APPROVAL: Record<SuiteSummary['approvalState'], { tone: BadgeTone; label: string }> = {
  approved: { tone: 'good', label: 'All cases approved' },
  awaiting_approval: { tone: 'warning', label: 'Cases awaiting approval' },
  empty: { tone: 'muted', label: 'No active cases' },
};
const EXECUTION: Record<SuiteSummary['executionState'], { tone: BadgeTone; label: string }> = {
  passing: { tone: 'good', label: 'Passing' },
  failing: { tone: 'critical', label: 'Failing' },
  partial: { tone: 'warning', label: 'Partly passed' },
  not_run: { tone: 'muted', label: 'Not run' },
};
const isReq = (r: string | null) => !!r && /^REQ-\d{4}-\d{3,6}$/.test(r);

function SuiteBadges({ s }: { s: SuiteSummary }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge tone={APPROVAL[s.approvalState].tone}>{APPROVAL[s.approvalState].label}</Badge>
      <Badge tone={EXECUTION[s.executionState].tone}>{EXECUTION[s.executionState].label}</Badge>
    </span>
  );
}

function SuiteTree({ view, current }: { view: SuitesView; current: string | null }) {
  return (
    <nav aria-label="Suites by feature" className="space-y-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <FolderTree className="h-4 w-4" aria-hidden /> {view.project}
      </p>
      {view.features.map((f) => (
        <div key={f.feature}>
          <p className="text-xs font-semibold text-ink-2 uppercase">{f.feature}</p>
          <ul className="mt-1 space-y-0.5">
            {f.suites.map((s) => (
              <li key={s.suiteId}>
                <a
                  href={href('/suites', { id: s.suiteId })}
                  aria-current={current === s.suiteId ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded px-2 py-1 text-sm hover:bg-surface-2',
                    current === s.suiteId && 'bg-accent/10 font-medium text-accent',
                  )}
                >
                  <span className="truncate">{s.name}</span>
                  <span className="shrink-0 text-xs text-ink-3 tabular-nums">{s.totals.cases}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SuiteOverview({ view, feature }: { view: SuitesView; feature: string | null }) {
  const shown = feature ? view.features.filter((f) => f.feature === feature) : view.features;
  const all = shown.flatMap((f) => f.suites);
  return (
    <Card>
      <CardHeader
        title={feature ? `Suites of ${feature}` : 'Suites'}
        subtitle={
          feature ? (
            <span>
              {all.length} suite(s).{' '}
              <a className="text-accent hover:underline" href={href('/suites')}>
                Show all features
              </a>
            </span>
          ) : (
            `${all.length} suite(s) in ${view.features.length} feature(s). Choose one to see its cases and executions.`
          )
        }
      />
      <CardBody>
        <Table aria-label="All suites">
          <thead>
            <tr>
              <Th>Suite</Th>
              <Th>Cases</Th>
              <Th>Status</Th>
              <Th>Last execution</Th>
              <Th>Passed · failed · skipped</Th>
            </tr>
          </thead>
          <tbody>
            {all.map((s) => (
              <tr key={s.suiteId}>
                <Td>
                  <a className="text-accent hover:underline" href={href('/suites', { id: s.suiteId })}>
                    {s.name}
                  </a>
                  <div className="font-mono text-xs text-ink-3">{s.suiteId}</div>
                </Td>
                <Td className="text-xs">
                  {s.totals.cases} · {s.totals.approved} approved · {s.totals.automated} automated
                </Td>
                <Td>
                  <SuiteBadges s={s} />
                </Td>
                <Td className="text-xs">
                  {s.lastExecution ? (
                    <>
                      {formatDateTime(s.lastExecution.at)}
                      <div className="text-ink-3">
                        {s.lastExecution.buildNo ? `Build #${s.lastExecution.buildNo}` : 'build not identifiable'}
                      </div>
                    </>
                  ) : (
                    'never'
                  )}
                </Td>
                <Td className="text-xs tabular-nums">
                  {s.counts ? `${s.counts.passed} · ${s.counts.failed} · ${s.counts.skipped}` : '—'}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </CardBody>
    </Card>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <dt className="w-40 shrink-0 text-ink-2">{k}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function CaseRow({ c, selected, onToggle }: { c: SuiteCase; selected: boolean; onToggle: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr>
        <Td>
          <input
            type="checkbox"
            aria-label={`Select ${c.id}`}
            disabled={!c.runnable}
            title={c.runnable ? undefined : 'Only Approved or Automated cases with a test can run.'}
            checked={selected}
            onChange={onToggle}
          />
        </Td>
        <Td>
          <button className="cursor-pointer text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="font-mono text-xs">{c.id}</span> <span className="text-sm">{c.title}</span>
          </button>
        </Td>
        <Td>
          <CaseStatusBadge status={c.status} />
        </Td>
        <Td className="text-xs">
          {c.priority ?? '—'}
          {c.criticality && /^critical/i.test(c.criticality) && (
            <Badge tone="serious" className="ml-1">
              Critical
            </Badge>
          )}
        </Td>
        <Td className="text-xs">
          {c.manualOnly
            ? 'Manual only'
            : c.specFiles.length
              ? c.specFiles.map((f) => <div key={f}>{f}</div>)
              : 'no test'}
          {c.changesData && <div className="text-warning-ink">changes shared data</div>}
        </Td>
        <Td>
          {c.latest.length ? (
            <span className="flex flex-wrap gap-1">
              {c.latest.map((r) => (
                <a
                  key={r.project}
                  href={href('/runs', { run: r.runId, result: String(r.resultId) })}
                  title={`${r.project} · ${formatDateTime(r.at)}${r.buildNo ? ` · Build #${r.buildNo}` : ''} — open the result and its evidence`}
                  className="inline-flex items-center gap-1 text-xs"
                >
                  <ResultBadge status={r.status} /> <span className="text-ink-2">{r.project}</span>
                </a>
              ))}
            </span>
          ) : c.latestHidden ? (
            <span
              className="text-xs text-ink-3"
              title="You are validating this case by hand: its automation result is hidden until you submit yours"
            >
              hidden (manual validation)
            </span>
          ) : (
            <span className="text-xs text-ink-3">never run</span>
          )}
        </Td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="border-b border-border bg-surface-2/50 px-3 py-2">
            <dl className="grid gap-x-6 gap-y-1 py-1 md:grid-cols-2">
              <Fact k="Requirement">
                {isReq(c.requirement) ? (
                  <a className="text-accent hover:underline" href={href('/requirements', { id: c.requirement })}>
                    {c.requirement}
                  </a>
                ) : (
                  (c.requirement ?? '—')
                )}
              </Fact>
              <Fact k="Version">
                {c.version ? `v${c.version} (Requirement Studio)` : 'not versioned in Requirement Studio'}
              </Fact>
              <Fact k="Owner">{c.owner ?? 'not assigned'}</Fact>
              <Fact k="Approved by">{c.approvedBy ?? '—'}</Fact>
              <Fact k="Data impact">{c.dataImpact ?? '—'}</Fact>
              <Fact k="Automation note">{c.automationNote ?? '—'}</Fact>
              <Fact k="Execution history">
                <a className="text-accent hover:underline" href={href('/cases', { id: c.id })}>
                  Open the case and its history
                </a>
              </Fact>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

function SuiteView({ id }: { id: string }) {
  const state = useApi<SuiteDetail>(`/api/suites/detail?id=${encodeURIComponent(id)}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useRunsReload(state.reload);
  useLifecycleReload(state.reload);
  useManualReload(state.reload);
  return (
    <AsyncView state={state}>
      {(s) => {
        const mv = s.manualValidation;
        const manualHref = href('/manual', { kind: 'suite', id: s.suiteId });
        const runnable = s.cases.filter((c) => c.runnable).map((c) => c.id);
        const reqs = s.requirements.filter(isReq);
        const execute = (ids: string[]) => navigate('/runs', { select: ids.join(','), suite: s.suiteId });
        const gate = s.executionGate;
        return (
          <div className="space-y-4">
            <Card>
              <CardHeader
                title={s.name}
                subtitle={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{s.suiteId}</span> <SuiteBadges s={s} />
                  </span>
                }
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-4">
                {s.description && <p className="text-sm text-ink-2">{s.description}</p>}
                <dl className="grid gap-x-8 gap-y-1 md:grid-cols-2">
                  <Fact k="Feature">{s.feature}</Fact>
                  <Fact k="Case file">
                    <span className="font-mono text-xs">{s.file}</span>
                    {s.uncommitted && (
                      <Badge tone="warning" className="ml-1">
                        uncommitted
                      </Badge>
                    )}
                  </Fact>
                  <Fact k="Cases">
                    {s.totals.cases} total · {s.totals.approved} approved · {s.totals.automated} automated ·{' '}
                    {s.totals.manualOnly} manual-only · {s.totals.critical} critical-flow
                  </Fact>
                  <Fact k="Not approved">
                    {s.totals.draft} draft · {s.totals.needsUpdate} needs update · {s.totals.deprecated} deprecated
                  </Fact>
                  <Fact k="Priority">{s.priority ?? '—'}</Fact>
                  <Fact k="Owner">{s.owners.join(', ') || 'not assigned'}</Fact>
                  <Fact k="Approvers">{s.approvers.join(', ') || '—'}</Fact>
                  <Fact k="Requirements">{s.requirements.join(', ') || '—'}</Fact>
                  <Fact k="Last execution">
                    {s.lastExecution ? (
                      <a className="text-accent hover:underline" href={href('/runs', { run: s.lastExecution.runId })}>
                        {formatDateTime(s.lastExecution.at)} · {s.lastExecution.triggerLabel}
                      </a>
                    ) : (
                      'never run'
                    )}
                  </Fact>
                  <Fact k="Current build">
                    {s.lastExecution?.buildNo
                      ? `Build #${s.lastExecution.buildNo}`
                      : s.lastExecution
                        ? 'not identifiable (commit not recorded)'
                        : '—'}
                  </Fact>
                  <Fact k="Pass · fail · skip">
                    {s.counts
                      ? `${s.counts.passed} · ${s.counts.failed} · ${s.counts.skipped} (in the last execution)`
                      : '—'}
                  </Fact>
                  <Fact k="Case file history">
                    {s.fileAuthors.createdBy
                      ? `created by ${s.fileAuthors.createdBy} (${formatDateTime(s.fileAuthors.createdAt)}), last changed by ${s.fileAuthors.modifiedBy} (${formatDateTime(s.fileAuthors.modifiedAt)})`
                      : 'not committed yet'}
                  </Fact>
                  <Fact k="Manual validation">
                    <a className="text-accent hover:underline" href={manualHref}>
                      {mv.sample
                        ? `${mv.sample.progress.withResult} of ${mv.sample.progress.selected} checked by hand (required ${mv.sample.requiredCount} of ${mv.sample.eligibleCount} eligible)`
                        : mv.requiredNow
                          ? `not sampled yet: ${mv.requiredNow} of ${mv.eligibleNow} eligible critical-flow case(s) required`
                          : 'none required (no approved critical-flow case)'}
                    </a>
                    {mv.populationChanged && (
                      <Badge tone="warning" className="ml-1">
                        eligible cases changed
                      </Badge>
                    )}
                  </Fact>
                </dl>
                <div>
                  <p className="mb-1 text-sm text-ink-2">Release status</p>
                  <ReleasePanel r={s.releaseReadiness} />
                </div>
                <ReleaseApprovalPanel kind="suite" id={s.suiteId} />

                {gate.unreviewed.length > 0 && (
                  <p
                    role={gate.enforced ? 'alert' : 'status'}
                    className={cn(
                      'flex items-start gap-2 rounded-md border p-2 text-sm',
                      gate.enforced ? 'border-critical/40 text-critical-ink' : 'border-warning/50 text-warning-ink',
                    )}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span>
                      {gate.unreviewed.length} code file(s) under tests/ or src/ are not reviewed.{' '}
                      {gate.enforced
                        ? 'Runs from the dashboard are refused until they are approved.'
                        : 'They would run as they are (no accounts exist, so review is not enforced yet).'}{' '}
                      <a className="underline" href={href('/code')}>
                        Code Changes &amp; Review
                      </a>
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" disabled={!runnable.length} onClick={() => execute(runnable)}>
                    <Play className="h-4 w-4" aria-hidden /> Execute suite ({runnable.length})
                  </Button>
                  <Button size="sm" disabled={!selected.size} onClick={() => execute([...selected])}>
                    <Play className="h-4 w-4" aria-hidden /> Execute selected ({selected.size})
                  </Button>
                  {reqs.map((r) => (
                    <span key={r} className="inline-flex flex-wrap gap-2">
                      <a
                        className="inline-flex items-center text-sm text-accent hover:underline"
                        href={href('/requirements', { id: r, tab: 'plan' })}
                      >
                        Test plan ({r})
                      </a>
                      <a
                        className="inline-flex items-center text-sm text-accent hover:underline"
                        href={href('/requirements', { id: r, tab: 'cases' })}
                      >
                        Review cases · request changes
                      </a>
                    </span>
                  ))}
                  <a
                    className="inline-flex items-center text-sm text-accent hover:underline"
                    href={href('/cases', { feature: s.suiteId })}
                  >
                    Cases in Test Case Management
                  </a>
                  <a
                    className="inline-flex items-center text-sm text-accent hover:underline"
                    href={href('/code', { req: reqs.length === 1 ? reqs[0] : null })}
                  >
                    Code changes
                  </a>
                  <a className="inline-flex items-center text-sm text-accent hover:underline" href={href('/workflows')}>
                    Agent activity
                  </a>
                  <a className="inline-flex items-center text-sm text-accent hover:underline" href={href('/reports')}>
                    Reports
                  </a>
                  <a className="inline-flex items-center text-sm text-accent hover:underline" href={href('/builds')}>
                    Compare builds
                  </a>
                  <a className="inline-flex items-center text-sm text-accent hover:underline" href={manualHref}>
                    Manual validation
                  </a>
                </div>
                <p className="text-xs text-ink-2">
                  Execute opens Run tests with these cases ticked: you choose the browser, preview the exact tests and
                  confirm any that change shared demo data. Only Approved or Automated cases with a test can run.
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Test cases"
                subtitle="Open a case for its requirement, owner, approval and data impact. Results open with their evidence."
              />
              <CardBody>
                {s.testsError && (
                  <p className="mb-2 text-sm text-warning-ink">Tests could not be listed: {s.testsError}</p>
                )}
                <Table aria-label={`Cases of ${s.name}`}>
                  <thead>
                    <tr>
                      <Th className="w-8">
                        <span className="sr-only">Select</span>
                      </Th>
                      <Th>Case</Th>
                      <Th>Status</Th>
                      <Th>Priority</Th>
                      <Th>Automation</Th>
                      <Th>Latest result</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.cases.map((c) => (
                      <CaseRow
                        key={c.id}
                        c={c}
                        selected={selected.has(c.id)}
                        onToggle={() =>
                          setSelected((prev) => {
                            const n = new Set(prev);
                            if (n.has(c.id)) n.delete(c.id);
                            else n.add(c.id);
                            return n;
                          })
                        }
                      />
                    ))}
                  </tbody>
                </Table>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Execution history"
                subtitle="Runs that executed any of this suite's cases, with the build they ran and this suite's results."
              />
              <CardBody>
                {s.history.length === 0 ? (
                  <p className="text-sm text-ink-2">No recorded run has executed this suite.</p>
                ) : (
                  <Table aria-label="Execution history">
                    <thead>
                      <tr>
                        <Th>Started</Th>
                        <Th>Trigger</Th>
                        <Th>Build</Th>
                        <Th>Browsers</Th>
                        <Th>This suite</Th>
                        <Th className="text-right">Run pass rate</Th>
                        <Th className="text-right">Duration</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.history.map((e) => (
                        <tr key={e.runId}>
                          <Td className="text-sm whitespace-nowrap">
                            <a className="text-accent hover:underline" href={href('/runs', { run: e.runId })}>
                              {formatDateTime(e.startedAt)}
                            </a>
                          </Td>
                          <Td className="text-xs">
                            {e.triggerLabel}
                            {e.workflowName && <div className="text-ink-3">{e.workflowName}</div>}
                            {e.requestedBy && <div className="text-ink-3">by {e.requestedBy}</div>}
                            {e.ciRunUrl && (
                              <a
                                className="inline-flex items-center gap-0.5 text-accent hover:underline"
                                href={e.ciRunUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Actions run <ExternalLink className="h-3 w-3" aria-hidden />
                              </a>
                            )}
                          </Td>
                          <Td className="text-xs">{e.buildNo ? `Build #${e.buildNo}` : 'not identifiable'}</Td>
                          <Td className="text-xs">{e.projects.join(', ')}</Td>
                          <Td className="text-xs tabular-nums">
                            {e.suiteCounts.passed} passed · {e.suiteCounts.failed} failed · {e.suiteCounts.skipped}{' '}
                            skipped
                          </Td>
                          <Td className="text-right text-xs tabular-nums">{formatPercent(e.passRate)}</Td>
                          <Td className="text-right text-xs tabular-nums">{formatDuration(e.durationMs)}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </CardBody>
            </Card>
          </div>
        );
      }}
    </AsyncView>
  );
}

export function SuitesPage({ params }: { params: URLSearchParams }) {
  const state = useApi<SuitesView>('/api/suites');
  useRunsReload(state.reload);
  const id = params.get('id');
  const feature = params.get('feature');
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-lg font-semibold">Suite Control Center</h1>
        <p className="text-sm text-ink-2">
          Project → feature → suite → test case → execution. A suite is one case file; its results come from the
          recorded runs and the builds they ran.
        </p>
      </div>
      <AsyncView state={state}>
        {(v) =>
          v.features.length === 0 ? (
            <EmptyState title="No suites">No case files under test-cases/ yet.</EmptyState>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
              <Card className="h-fit p-3">
                <SuiteTree view={v} current={id} />
              </Card>
              <div className="min-w-0">
                {id ? <SuiteView key={id} id={id} /> : <SuiteOverview view={v} feature={feature} />}
              </div>
            </div>
          )
        }
      </AsyncView>
    </div>
  );
}
