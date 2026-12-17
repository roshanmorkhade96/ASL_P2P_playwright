import { ExternalLink, GitCommit, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  CASE_STATUSES,
  type AutomationState,
  type CaseInventory,
  type ResultRow,
  type TestCaseDetail,
} from '@shared/types';
import { FileViewer } from '../components/FileViewer';
import { AUTOMATION_LABEL, AutomationBadge, CaseStatusBadge, ResultBadge } from '../components/badges';
import { AsyncView, EmptyState, Freshness, NotAvailable } from '../components/states';
import { Badge, Button, Card, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime } from '../lib/utils';

const FILTER_KEYS = ['q', 'status', 'priority', 'feature', 'requirement', 'automation'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function setParam(params: URLSearchParams, key: string, value: string | null) {
  const next: Record<string, string> = Object.fromEntries(params.entries());
  if (value) next[key] = value;
  else delete next[key];
  navigate('/cases', next, key === 'q');
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Latest recorded results of a case, across runs and projects. */
function CaseHistory({ id }: { id: string }) {
  const state = useApi<(ResultRow & { runStartedAt: string | null })[]>(
    `/api/test-cases/${encodeURIComponent(id)}/history`,
  );
  useRunsReload(state.reload);
  return (
    <AsyncView state={state}>
      {(rows) =>
        rows.length === 0 ? (
          <p className="text-sm text-ink-2">No recorded run includes this case.</p>
        ) : (
          <Table aria-label={`Results of ${id}`}>
            <thead>
              <tr>
                <Th>Run</Th>
                <Th>Project</Th>
                <Th>Result</Th>
                <Th>Error</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.resultId}>
                  <Td className="text-xs whitespace-nowrap">
                    <a
                      className="text-accent hover:underline"
                      href={href('/runs', { run: r.runId, result: String(r.resultId) })}
                    >
                      {formatDateTime(r.runStartedAt)}
                    </a>
                  </Td>
                  <Td className="text-xs">{r.project}</Td>
                  <Td>
                    <ResultBadge status={r.status} flaky={r.flaky} />
                  </Td>
                  <Td className="max-w-[16rem] truncate text-xs" title={r.errorMessage ?? undefined}>
                    {r.errorMessage}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    </AsyncView>
  );
}

function CaseDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useApi<TestCaseDetail>(`/api/test-cases/${encodeURIComponent(id)}`);
  const [file, setFile] = useState<{ path: string; line?: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !file && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, file]);

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} aria-hidden />
      <aside
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-2xl flex-col border-l border-border bg-surface shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Test case ${id}`}
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-3">
          <span className="font-mono text-sm font-semibold">{id}</span>
          <Button size="icon" variant="ghost" className="ml-auto" onClick={onClose} aria-label="Close case">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <AsyncView state={state}>
            {(c) => (
              <div>
                <h2 className="mt-3 text-lg font-semibold">{c.title}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <CaseStatusBadge status={c.status} />
                  <AutomationBadge state={c.automationState} />
                  {c.priority && <Badge>Priority {c.priority}</Badge>}
                  {c.dataImpact && <Badge tone="warning">Data impact: {c.dataImpact}</Badge>}
                </div>

                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-ink-2">Feature</dt>
                  <dd>
                    {c.featureTitle} <span className="text-ink-3">({c.feature})</span>
                  </dd>
                  <dt className="text-ink-2">Requirement</dt>
                  <dd>{c.requirement ?? '—'}</dd>
                  <dt className="text-ink-2">Approved</dt>
                  <dd>{c.approved ?? <span className="text-ink-3">not recorded in the case file</span>}</dd>
                  <dt className="text-ink-2">Automated in</dt>
                  <dd className="font-mono text-xs">{c.automatedIn ?? '—'}</dd>
                  {Object.entries(c.fields)
                    .filter(
                      ([k]) =>
                        !['Status', 'Priority', 'Requirement', 'Approved', 'Automated in', 'Data impact'].includes(k),
                    )
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-ink-2">{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  <dt className="text-ink-2">Source</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <button
                      className="cursor-pointer font-mono text-xs text-accent hover:underline"
                      onClick={() => setFile({ path: c.file, line: c.line })}
                    >
                      {c.file}:{c.line}
                    </button>
                    {c.sourceUrl && (
                      <a
                        href={c.sourceUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                      >
                        on GitHub <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                    )}
                  </dd>
                  <dt className="text-ink-2">File last changed</dt>
                  <dd className="text-sm">
                    {c.fileLastCommit ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <GitCommit className="h-3.5 w-3.5 text-ink-3" aria-hidden />
                        <span title={c.fileLastCommit.date}>{formatDateTime(c.fileLastCommit.date)}</span> by{' '}
                        {c.fileLastCommit.author} ·{' '}
                        <span className="font-mono text-xs">{c.fileLastCommit.shortSha}</span>{' '}
                        {c.fileLastCommit.subject}
                      </span>
                    ) : (
                      '—'
                    )}
                    {c.fileUncommitted && (
                      <Badge tone="warning" className="ml-2">
                        uncommitted edits
                      </Badge>
                    )}
                  </dd>
                </dl>

                <Section title="Starting point">
                  <p className="text-sm whitespace-pre-line">{c.startingPoint ?? '—'}</p>
                </Section>
                <Section title="Steps">
                  {c.steps.length ? (
                    <ol className="list-decimal space-y-1 pl-5 text-sm">
                      {c.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-ink-3">No steps written.</p>
                  )}
                </Section>
                <Section title="Expected">
                  {c.expected.length ? (
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {c.expected.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-ink-3">No expected results written.</p>
                  )}
                </Section>
                {c.notes && (
                  <Section title="Other notes">
                    <p className="text-sm whitespace-pre-line text-ink-2">{c.notes}</p>
                  </Section>
                )}

                <Section title="Playwright tests">
                  {c.automationState === 'automated-unverified' ? (
                    <p className="text-sm text-ink-2">The test list could not be read, so links are unknown.</p>
                  ) : c.linkedTests.length === 0 ? (
                    <p className="text-sm text-ink-2">No test title starts with {c.id}.</p>
                  ) : (
                    <ul className="space-y-2">
                      {c.linkedTests.map((t) => (
                        <li key={`${t.file}:${t.line}`} className="rounded-md border border-border p-2.5 text-sm">
                          <p>{t.title}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <button
                              className="cursor-pointer font-mono text-xs text-accent hover:underline"
                              onClick={() => setFile({ path: t.file, line: t.line })}
                            >
                              {t.file}:{t.line}
                            </button>
                            {t.projects.map((p) => (
                              <Badge key={p}>{p}</Badge>
                            ))}
                            {t.tags.map((tag) => (
                              <Badge key={tag} tone="muted">
                                @{tag}
                              </Badge>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-xs text-ink-3">{AUTOMATION_LABEL[c.automationState]}.</p>
                </Section>

                <Section title="Execution history">
                  <CaseHistory id={c.id} />
                </Section>
              </div>
            )}
          </AsyncView>
        </div>
      </aside>
      {file && <FileViewer path={file.path} line={file.line} onClose={() => setFile(null)} />}
    </>
  );
}

export function TestCasesPage({ params }: { params: URLSearchParams }) {
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<FilterKey, string>;
  const query = FILTER_KEYS.filter((k) => filters[k])
    .map((k) => `${k}=${encodeURIComponent(filters[k])}`)
    .join('&');
  const all = useApi<CaseInventory & { total: number }>('/api/test-cases');
  const list = useApi<CaseInventory & { total: number }>(`/api/test-cases${query ? `?${query}` : ''}`);
  const [search, setSearch] = useState(filters.q);
  const [syncedQ, setSyncedQ] = useState(filters.q);
  const openId = params.get('id');

  // The address bar changed q (Clear filters, back button): take its value. Done during render, as React advises.
  if (syncedQ !== filters.q) {
    setSyncedQ(filters.q);
    setSearch(filters.q);
  }
  useEffect(() => {
    if (search === filters.q) return;
    const t = setTimeout(() => setParam(params, 'q', search.trim() ? search : null), 250);
    return () => clearTimeout(t);
  }, [search, filters.q, params]);

  const facets = useMemo(() => {
    const cases = all.data?.cases ?? [];
    const uniq = (f: (c: (typeof cases)[number]) => string) => [...new Set(cases.map(f))].sort();
    return {
      priority: uniq((c) => c.priority ?? '(none)'),
      feature: uniq((c) => c.feature),
      requirement: uniq((c) => c.requirement ?? '(none)'),
    };
  }, [all.data]);

  const active = FILTER_KEYS.filter((k) => filters[k]).length;
  const reload = () => {
    all.reload();
    list.reload();
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">
          Read live from <span className="font-mono">test-cases/**/*.md</span> (the source of truth). The dashboard
          never edits cases: status changes go through the approval gates.
        </p>
        <Freshness state={{ ...list, reload }} />
      </div>

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-ink-3" aria-hidden />
            <Input
              className="pl-8"
              placeholder="Search case ID or title"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search case ID or title"
            />
          </div>
          <Select
            aria-label="Status"
            value={filters.status}
            onChange={(e) => setParam(params, 'status', e.target.value || null)}
          >
            <option value="">All statuses</option>
            {CASE_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Select
            aria-label="Priority"
            value={filters.priority}
            onChange={(e) => setParam(params, 'priority', e.target.value || null)}
          >
            <option value="">All priorities</option>
            {facets.priority.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Select
            aria-label="Feature"
            value={filters.feature}
            onChange={(e) => setParam(params, 'feature', e.target.value || null)}
          >
            <option value="">All features</option>
            {facets.feature.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Select
            aria-label="Requirement"
            value={filters.requirement}
            onChange={(e) => setParam(params, 'requirement', e.target.value || null)}
          >
            <option value="">All requirements</option>
            {facets.requirement.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Select
            aria-label="Automation"
            value={filters.automation}
            onChange={(e) => setParam(params, 'automation', e.target.value || null)}
          >
            <option value="">Any automation state</option>
            {(Object.keys(AUTOMATION_LABEL) as AutomationState[]).map((s) => (
              <option key={s} value={s}>
                {AUTOMATION_LABEL[s]}
              </option>
            ))}
          </Select>
          {active > 0 && (
            <Button variant="ghost" size="sm" onClick={() => navigate('/cases')}>
              <X className="h-3.5 w-3.5" aria-hidden /> Clear filters
            </Button>
          )}
        </div>
      </Card>

      {list.data?.testsError && (
        <NotAvailable title="Test links unavailable">
          The Playwright test list could not be read ({list.data.testsError}), so automation states are shown as
          unverified.
        </NotAvailable>
      )}

      <Card>
        <AsyncView state={list}>
          {(inv) =>
            inv.cases.length === 0 ? (
              <EmptyState title={inv.total === 0 ? 'No test cases found' : 'No cases match these filters'}>
                {inv.total === 0
                  ? 'Add cases under test-cases/ (see test-cases/README.md).'
                  : 'Change or clear the filters.'}
              </EmptyState>
            ) : (
              <>
                <p className="px-4 pt-3 text-xs text-ink-2">
                  Showing {inv.cases.length} of {inv.total} cases
                  {inv.testsListedAt && <> · test list from {formatDateTime(inv.testsListedAt)}</>}
                </p>
                <Table aria-label="Test cases">
                  <thead>
                    <tr>
                      <Th>ID</Th>
                      <Th>Title</Th>
                      <Th>Status</Th>
                      <Th>Priority</Th>
                      <Th>Feature</Th>
                      <Th>Requirement</Th>
                      <Th>Automation</Th>
                      <Th>Spec</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.cases.map((c) => (
                      <tr
                        key={c.id}
                        className="cursor-pointer hover:bg-surface-2"
                        onClick={() => setParam(params, 'id', c.id)}
                        tabIndex={0}
                        onKeyDown={(e) => e.key === 'Enter' && setParam(params, 'id', c.id)}
                        aria-label={`Open ${c.id}`}
                      >
                        <Td className="font-mono text-xs whitespace-nowrap">{c.id}</Td>
                        <Td className="min-w-64">{c.title}</Td>
                        <Td>
                          <CaseStatusBadge status={c.status} />
                        </Td>
                        <Td>{c.priority ?? '—'}</Td>
                        <Td className="whitespace-nowrap text-ink-2">{c.feature}</Td>
                        <Td className="whitespace-nowrap">{c.requirement ?? '—'}</Td>
                        <Td>
                          <AutomationBadge state={c.automationState} />
                        </Td>
                        <Td className="font-mono text-xs text-ink-2">
                          {[...new Set(c.linkedTests.map((t) => t.file.replace(/^tests\//, '')))].join(', ') || '—'}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </>
            )
          }
        </AsyncView>
      </Card>

      {openId && <CaseDrawer id={openId} onClose={() => setParam(params, 'id', null)} />}
    </div>
  );
}
