import { FileText, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { IntegrationInfo, JiraView, RequirementInfo, Traceability, TraceRow } from '@shared/types';
import { CaseStatusBadge, IntegrationBadge } from '../components/badges';
import { FileViewer } from '../components/FileViewer';
import { AsyncView, EmptyState, ErrorState, Freshness, NotAvailable } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { apiPost, useApi, type ApiError } from '../lib/api';
import { useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime, timeAgo } from '../lib/utils';
import { DefectsSection } from './Defects';
import { LatestResults } from './Impact';

const IN_SCOPE = ['Approved', 'Automated', 'Needs-update'];

function setParam(params: URLSearchParams, changes: Record<string, string | null>) {
  const next: Record<string, string> = Object.fromEntries(params.entries());
  for (const [k, v] of Object.entries(changes)) {
    if (v) next[k] = v;
    else delete next[k];
  }
  navigate('/jira', next, true);
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');

function RequirementCard({
  r,
  onOpen,
  params,
}: {
  r: RequirementInfo;
  onOpen: (p: string, l?: number) => void;
  params: URLSearchParams;
}) {
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{r.id}</span>
            {r.title && <span className="font-normal text-ink-2">{r.title}</span>}
            <Badge tone="muted">
              {r.kind === 'document' ? 'requirement document' : r.kind === 'jira' ? 'Jira issue' : 'no source found'}
            </Badge>
            {r.jira && (
              <a href={r.jira.url ?? '#'} target="_blank" rel="noreferrer noopener">
                <Badge tone="accent">Jira: {r.jira.status}</Badge>
              </a>
            )}
          </span>
        }
        subtitle={
          `${r.cases} cases · ${r.eligible} approved or automated · ${r.automated} automated (${pct(r.automated, r.eligible)} of eligible) · ` +
          `${r.passing} passing · ${r.failing} failing · ${r.notRun} automated but never run`
        }
        actions={
          r.doc && (
            <Button size="sm" variant="ghost" onClick={() => onOpen(r.doc!)}>
              <FileText className="h-3.5 w-3.5" aria-hidden /> Open document
            </Button>
          )
        }
      />
      <Table aria-label={`Sections of ${r.id}`}>
        <thead>
          <tr>
            <Th>Section</Th>
            <Th className="text-right">Cases</Th>
            <Th className="text-right">Approved or automated</Th>
            <Th className="text-right">Automated</Th>
            <Th className="text-right">Passing</Th>
            <Th className="text-right">Failing</Th>
          </tr>
        </thead>
        <tbody>
          {r.sections.map((s) => (
            <tr key={s.name} className={params.get('section') === s.name ? 'bg-accent/8' : undefined}>
              <Td>
                <button
                  type="button"
                  className="cursor-pointer text-left text-accent hover:underline"
                  onClick={() => setParam(params, { req: r.id, section: s.name })}
                  title="Show this section's cases in the matrix below"
                >
                  {s.name}
                </button>
                {r.doc && s.line && (
                  <button
                    type="button"
                    className="ml-2 cursor-pointer text-xs text-ink-3 hover:underline"
                    onClick={() => onOpen(r.doc!, s.line!)}
                  >
                    read
                  </button>
                )}
              </Td>
              <Td className="text-right tabular-nums">{s.cases}</Td>
              <Td className="text-right tabular-nums">{s.eligible}</Td>
              <Td className="text-right tabular-nums">{s.automated}</Td>
              <Td className="text-right tabular-nums">{s.passing}</Td>
              <Td className="text-right tabular-nums">{s.failing || <span className="text-ink-3">0</span>}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

function Gaps({ t }: { t: Traceability }) {
  const list = (ids: string[]) =>
    ids.length ? (
      <span className="flex flex-wrap gap-1">
        {ids.slice(0, 30).map((id) => (
          <a key={id} href={href('/cases', { id })} className="font-mono text-xs text-accent hover:underline">
            {id}
          </a>
        ))}
        {ids.length > 30 && <span className="text-xs text-ink-3">and {ids.length - 30} more</span>}
      </span>
    ) : (
      <span className="text-xs text-ink-3">none</span>
    );
  return (
    <Card>
      <CardHeader title="Gaps" subtitle="From the case files, the test list and the recorded runs." />
      <CardBody>
        <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-2">Approved, no test yet ({t.gaps.approvedWithoutTest.length})</dt>
            <dd>
              {t.testsError ? (
                <span className="text-xs text-ink-3">test list unavailable</span>
              ) : (
                list(t.gaps.approvedWithoutTest)
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-2">
              Automated, never in a recorded run ({t.gaps.automatedNeverRun.length})
            </dt>
            <dd>{list(t.gaps.automatedNeverRun)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-2">Failing in the latest recorded run ({t.gaps.failingLatest.length})</dt>
            <dd>{list(t.gaps.failingLatest)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-2">Tests without a known case ({t.gaps.testsWithoutCase.length})</dt>
            <dd>
              {t.gaps.testsWithoutCase.length ? (
                <ul className="text-xs">
                  {t.gaps.testsWithoutCase.slice(0, 10).map((x) => (
                    <li key={`${x.file}:${x.line}`} className="font-mono">
                      {x.file}:{x.line} {x.title}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-xs text-ink-3">none</span>
              )}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-ink-2">{t.defectsNote}</p>
      </CardBody>
    </Card>
  );
}

function Matrix({
  t,
  params,
  onOpen,
}: {
  t: Traceability;
  params: URLSearchParams;
  onOpen: (p: string, l?: number) => void;
}) {
  const req = params.get('req') ?? '';
  const section = params.get('section') ?? '';
  const scope = params.get('scope') ?? 'in-scope';
  const qText = (params.get('q') ?? '').toLowerCase();
  const rows = t.rows.filter(
    (r: TraceRow) =>
      (!req || (r.requirement ?? '(none)') === req) &&
      (!section || (r.section ?? '(no section named)') === section) &&
      (scope === 'all' || (scope === 'in-scope' ? IN_SCOPE.includes(r.status ?? '') : r.status === scope)) &&
      (!qText || r.caseId.toLowerCase().includes(qText) || r.caseTitle.toLowerCase().includes(qText)),
  );
  const shown = rows.slice(0, 300);
  return (
    <Card>
      <CardHeader
        title="Requirement → case → test → result → change"
        subtitle={`${rows.length} of ${t.rows.length} cases. Results are the latest recorded run per project${t.latestRunAt ? ` (latest run ${formatDateTime(t.latestRunAt)})` : ''}.`}
      />
      <CardBody className="flex flex-wrap items-center gap-2 pb-3">
        <Input
          className="w-56"
          placeholder="Case ID or title"
          defaultValue={params.get('q') ?? ''}
          onKeyDown={(e) => e.key === 'Enter' && setParam(params, { q: e.currentTarget.value.trim() || null })}
          aria-label="Search cases"
        />
        <Select
          aria-label="Status"
          value={scope}
          onChange={(e) => setParam(params, { scope: e.target.value === 'in-scope' ? null : e.target.value })}
        >
          <option value="in-scope">Approved, Automated, Needs-update</option>
          <option value="all">All statuses</option>
          {['Draft', 'Approved', 'Automated', 'Needs-update', 'Deprecated'].map((s) => (
            <option key={s} value={s}>
              {s} only
            </option>
          ))}
        </Select>
        <Select
          aria-label="Requirement"
          value={req}
          onChange={(e) => setParam(params, { req: e.target.value || null, section: null })}
        >
          <option value="">All requirements</option>
          {t.requirements.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id}
            </option>
          ))}
        </Select>
        {section && (
          <Button size="sm" variant="ghost" onClick={() => setParam(params, { section: null })}>
            Section: {section} ✕
          </Button>
        )}
      </CardBody>
      {rows.length === 0 ? (
        <EmptyState title="No case matches these filters" />
      ) : (
        <Table aria-label="Traceability matrix">
          <thead>
            <tr>
              <Th>Case</Th>
              <Th>Status</Th>
              <Th>Requirement</Th>
              <Th>Tests</Th>
              <Th>Latest results</Th>
              <Th>Last change to its spec</Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.caseId}>
                <Td className="max-w-xs">
                  <a className="font-mono text-xs text-accent hover:underline" href={href('/cases', { id: r.caseId })}>
                    {r.caseId}
                  </a>
                  <p>{r.caseTitle}</p>
                  {r.approved && <p className="text-xs text-ink-3">Approved: {r.approved}</p>}
                </Td>
                <Td>
                  <CaseStatusBadge status={r.status} />
                </Td>
                <Td className="text-xs">
                  <span className="font-mono">{r.requirement ?? '—'}</span>
                  {r.section && <p className="text-ink-2">{r.section}</p>}
                </Td>
                <Td className="text-xs">
                  {r.tests.length ? (
                    r.tests.map((x) => (
                      <button
                        key={`${x.file}:${x.line}`}
                        type="button"
                        className="block cursor-pointer text-left font-mono text-accent hover:underline"
                        onClick={() => onOpen(x.file, x.line)}
                      >
                        {x.file.replace(/^tests\//, '')}:{x.line}
                      </button>
                    ))
                  ) : (
                    <span className="text-ink-3">no test</span>
                  )}
                </Td>
                <Td>
                  {r.tests.length ? <LatestResults latest={r.latest} /> : <span className="text-xs text-ink-3">—</span>}
                </Td>
                <Td className="text-xs">
                  {r.lastChange ? (
                    <>
                      {r.lastChange.url ? (
                        <a
                          className="font-mono text-accent hover:underline"
                          href={r.lastChange.url}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          {r.lastChange.shortSha}
                        </a>
                      ) : (
                        <span className="font-mono">{r.lastChange.shortSha}</span>
                      )}{' '}
                      {r.lastChange.pullRequest ? (
                        <Badge tone="accent">PR #{r.lastChange.pullRequest}</Badge>
                      ) : (
                        <span className="text-ink-3">no PR</span>
                      )}
                      <p className="text-ink-2">{formatDateTime(r.lastChange.date)}</p>
                    </>
                  ) : r.tests.length ? (
                    <span className="text-ink-3">not committed</span>
                  ) : (
                    <span className="text-ink-3">—</span>
                  )}
                  {r.specUncommitted && <p className="text-warning-ink">has uncommitted edits</p>}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {rows.length > shown.length && (
        <p className="px-4 py-2 text-xs text-ink-2">Showing the first {shown.length}; filter to see the rest.</p>
      )}
    </Card>
  );
}

function JiraSection() {
  const jira = useApi<JiraView>('/api/jira');
  const integrations = useApi<IntegrationInfo[]>('/api/integrations');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const sync = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await apiPost<{ ok: boolean; message: string }>('/api/jira/sync'));
    } catch (e) {
      setResult({ ok: false, message: (e as ApiError).message });
    } finally {
      setBusy(false);
      jira.reload();
    }
  };
  const setup = integrations.data?.find((i) => i.id === 'jira');
  return (
    <AsyncView state={jira}>
      {(v) => (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                Jira <IntegrationBadge state={v.state} />
              </span>
            }
            subtitle={
              v.syncedAt
                ? `Read ${timeAgo(v.syncedAt)} (${formatDateTime(v.syncedAt)})${v.project ? ` · project ${v.project}` : ''}`
                : 'Nothing has been read from Jira yet.'
            }
            actions={
              v.configured && (
                <Button
                  size="sm"
                  onClick={() => void sync()}
                  disabled={busy}
                  title="Reads from Jira (GET requests only); recorded in the audit log"
                >
                  <RefreshCw className={busy ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden /> Refresh from
                  Jira
                </Button>
              )
            }
          />
          <CardBody className="space-y-3">
            {!v.configured && (
              <NotAvailable title="Jira is not connected">
                <p>{v.reason}</p>
                {setup && (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {setup.setup.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-2">The matrix above works without Jira: it traces the local requirement documents.</p>
              </NotAvailable>
            )}
            {v.configured && v.reason && !result && <ErrorState message={`Last refresh failed: ${v.reason}`} />}
            {result &&
              (result.ok ? (
                <p className="text-sm text-good-ink">{result.message}</p>
              ) : (
                <ErrorState message={result.message} />
              ))}
            <div>
              <h3 className="text-xs font-medium text-ink-2 uppercase">Jira keys named in this repository</h3>
              {v.referenceNote && <p className="mt-1 text-xs text-ink-2">{v.referenceNote}</p>}
              {v.references.length ? (
                <ul className="mt-1 space-y-1 text-sm">
                  {v.references.map((r) => {
                    const issue = v.issues.find((i) => i.key === r.key);
                    return (
                      <li key={r.key}>
                        <span className="font-mono">{r.key}</span>{' '}
                        {issue ? (
                          <>
                            <Badge tone="neutral">{issue.status}</Badge> {issue.summary}
                          </>
                        ) : (
                          <span className="text-xs text-ink-3">not read from Jira</span>
                        )}
                        <span className="ml-2 text-xs text-ink-2">
                          in {r.where.map((w) => `${w.kind.replace('-', ' ')} ${w.ref}`).join(', ')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-ink-3">None found.</p>
              )}
            </div>
          </CardBody>
          {v.issues.length > 0 && (
            <Table aria-label="Jira issues">
              <thead>
                <tr>
                  <Th>Issue</Th>
                  <Th>Type</Th>
                  <Th>Status</Th>
                  <Th>Assignee</Th>
                  <Th>Links</Th>
                  <Th>Updated</Th>
                </tr>
              </thead>
              <tbody>
                {v.issues.map((i) => (
                  <tr key={i.key}>
                    <Td className="max-w-md">
                      <a
                        className="font-mono text-accent hover:underline"
                        href={i.url ?? '#'}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {i.key}
                      </a>{' '}
                      {i.summary}
                    </Td>
                    <Td className="text-xs">{i.type}</Td>
                    <Td>
                      <Badge tone="neutral">{i.status}</Badge>
                    </Td>
                    <Td className="text-xs">{i.assignee ?? 'unassigned'}</Td>
                    <Td className="text-xs">
                      {i.links.length
                        ? i.links.map((l) => (
                            <div key={`${l.key}${l.type}`}>
                              {l.type} {l.key}{' '}
                              {l.issueType && (
                                <span className="text-ink-3">
                                  ({l.issueType}, {l.status})
                                </span>
                              )}
                            </div>
                          ))
                        : '—'}
                    </Td>
                    <Td className="text-xs whitespace-nowrap">{formatDateTime(i.updatedAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </AsyncView>
  );
}

export function TraceabilityPage({ params }: { params: URLSearchParams }) {
  const trace = useApi<Traceability>('/api/traceability');
  useRunsReload(trace.reload);
  const [view, setView] = useState<{ path: string; line?: number } | null>(null);
  const open = (path: string, line?: number) => setView({ path, line });
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Every link here is written down somewhere: a case's Requirement field and its file's header, the case ID at
          the start of a test title, the recorded runs, git history and GitHub's merge messages. Nothing is matched by
          guesswork.
        </p>
        <Freshness state={trace} />
      </div>
      <AsyncView state={trace}>
        {(t) => (
          <>
            {t.testsError && (
              <ErrorState message={`The test list could not be read: ${t.testsError}. Test links are missing.`} />
            )}
            {t.requirements.map((r) => (
              <RequirementCard key={r.id} r={r} onOpen={open} params={params} />
            ))}
            <Gaps t={t} />
            <Matrix t={t} params={params} onOpen={open} />
          </>
        )}
      </AsyncView>
      <DefectsSection />
      <JiraSection />
      {view && <FileViewer path={view.path} line={view.line} onClose={() => setView(null)} />}
    </div>
  );
}
