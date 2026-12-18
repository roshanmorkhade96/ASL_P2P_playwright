import { ChevronDown, ChevronRight, Info, Search } from 'lucide-react';
import { useState } from 'react';
import type { FailureCategory, FailureGroup, FailureIntelligence } from '@shared/types';
import { DefectLinks } from '../components/DefectLinks';
import { HBarChart } from '../components/HBarChart';
import { ResultBadge } from '../components/badges';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime } from '../lib/utils';
import { Tile } from './Overview';

export const CATEGORY_LABEL: Record<FailureCategory, string> = {
  network: 'Network',
  environment: 'Environment',
  locator: 'Locator',
  timeout: 'Timeout',
  'test-data': 'Test data',
  assertion: 'Assertion',
  automation: 'Automation code',
  product: 'Product defect',
  unknown: 'Unclassified',
};

/** Categories are names, not states: one neutral badge style, the label carries the meaning. */
export function CategoryBadge({ category, title }: { category: FailureCategory; title?: string }) {
  return (
    <Badge tone={category === 'unknown' ? 'muted' : 'neutral'} title={title}>
      {CATEGORY_LABEL[category] ?? category}
    </Badge>
  );
}

function CaseLink({ caseId, title }: { caseId: string | null; title: string }) {
  return (
    <>
      {caseId && (
        <a className="font-mono text-xs text-accent hover:underline" href={href('/cases', { id: caseId })}>
          {caseId}
        </a>
      )}{' '}
      {caseId ? title.replace(caseId, '').trim() : title}
    </>
  );
}

function GroupRow({ g, reload }: { g: FailureGroup; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  const outcome = [
    g.passedSince ? `${g.passedSince} passed since` : null,
    g.notRunSince ? `${g.notRunSince} not run since` : null,
    g.tests.length - g.passedSince - g.notRunSince > 0
      ? `${g.tests.length - g.passedSince - g.notRunSince} still not passing`
      : null,
  ].filter(Boolean);
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <button
          className="mt-0.5 cursor-pointer text-ink-3 hover:text-ink"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? 'Hide occurrences' : 'Show occurrences'}
        >
          <Chevron className="h-4 w-4" aria-hidden />
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryBadge category={g.category} />
            <span className="text-sm font-medium">
              {g.occurrences} failure{g.occurrences === 1 ? '' : 's'} · {g.tests.length} test
              {g.tests.length === 1 ? '' : 's'} · {g.runs} run{g.runs === 1 ? '' : 's'}
            </span>
            <span className="text-xs text-ink-2">{g.projects.join(', ')}</span>
          </div>
          <p className="font-mono text-xs break-words text-ink">{g.sampleMessage ?? '(no error message recorded)'}</p>
          <p className="flex items-start gap-1 text-xs text-ink-2">
            <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
            <span>
              <span className="font-medium">Why this category:</span> {g.rule}
            </span>
          </p>
          {g.evidence.length > 0 && (
            <ul className="space-y-0.5 rounded-md bg-surface-2 px-3 py-2 font-mono text-xs text-ink-2">
              {g.evidence.map((e) => (
                <li key={e} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-2">
            First seen {formatDateTime(g.firstSeen)} · last seen {formatDateTime(g.lastSeen)}
            {outcome.length > 0 && <> · {outcome.join(', ')}</>}
          </p>
          <p className="text-xs text-ink-2">
            {g.features.length > 0 && <>Features: {g.features.join(', ')} · </>}
            Builds: {g.builds.length ? g.builds.map((b) => `#${b}`).join(', ') : 'not identifiable'}
            {g.workflows.length > 0 && (
              <>
                {' '}
                · Agent workflow{g.workflows.length === 1 ? '' : 's'}:{' '}
                {g.workflows.map((w, i) => (
                  <span key={w}>
                    {i > 0 && ', '}
                    <a className="text-accent hover:underline" href={href('/workflows', { id: w })}>
                      {w.slice(0, 12)}
                    </a>
                  </span>
                ))}
              </>
            )}
          </p>
          <p className="text-xs text-ink-2">
            <span className="font-medium">Possible cause (a suggestion to check):</span> {g.suggestion}
            {g.alsoPasses &&
              ' An affected test also passed in other runs, so it may be intermittent rather than a steady fault.'}
          </p>
          <DefectLinks
            target={{ targetKind: 'signature', signatureId: g.signatureId }}
            defects={g.defects}
            onChange={reload}
          />
        </div>
      </div>
      {open && (
        <div className="mt-2 ml-7">
          <Table aria-label="Occurrences of this failure">
            <thead>
              <tr>
                <Th>Run</Th>
                <Th>Test</Th>
                <Th>Project</Th>
                <Th>Result</Th>
              </tr>
            </thead>
            <tbody>
              {g.latest.map((o) => (
                <tr key={o.resultId}>
                  <Td className="text-xs">
                    <a className="text-accent hover:underline" href={href('/runs', { run: o.runId })}>
                      {formatDateTime(o.runStartedAt)}
                    </a>
                  </Td>
                  <Td className="text-sm">
                    <CaseLink caseId={o.caseId} title={o.title} />
                  </Td>
                  <Td className="text-xs">{o.project}</Td>
                  <Td>
                    <ResultBadge status={o.status} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-1 font-mono text-[11px] break-all text-ink-3" title="Same fingerprint = same failure">
            Fingerprint: {g.fingerprint}
          </p>
        </div>
      )}
    </li>
  );
}

function Intermittent({ data }: { data: FailureIntelligence }) {
  if (!data.intermittent.length)
    return (
      <p className="px-4 py-3 text-sm text-ink-2">
        No test both failed and passed across the last {data.runsConsidered} recorded run(s).
      </p>
    );
  return (
    <>
      <Table aria-label="Tests that failed in some runs and passed in others">
        <thead>
          <tr>
            <Th>Test</Th>
            <Th>Project</Th>
            <Th>Results, oldest first</Th>
            <Th className="text-right">Changes</Th>
            <Th className="text-right">Flake rate</Th>
            <Th>Last failed</Th>
            <Th>Failed on builds</Th>
          </tr>
        </thead>
        <tbody>
          {data.intermittent.map((t) => (
            <tr key={`${t.title}|${t.project}`}>
              <Td className="text-sm">
                <CaseLink caseId={t.caseId} title={t.title} />
              </Td>
              <Td className="text-xs">{t.project}</Td>
              <Td>
                <span className="flex flex-wrap gap-1">
                  {t.sequence.map((x) => (
                    <a key={x.runId} href={href('/runs', { run: x.runId })} title={formatDateTime(x.startedAt)}>
                      <ResultBadge status={x.status} flaky={x.retried} />
                    </a>
                  ))}
                </span>
              </Td>
              <Td className="text-right tabular-nums">{t.flips}</Td>
              <Td className="text-right tabular-nums" title="Status changes ÷ (runs − 1): 100% changes every run">
                {Math.round(t.flakeRate * 100)}%
              </Td>
              <Td className="text-xs">{formatDateTime(t.lastFailAt)}</Td>
              <Td className="text-xs">
                {t.failedOnBuilds.length ? t.failedOnBuilds.map((b) => `#${b}`).join(', ') : '—'}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="px-4 py-2 text-xs text-ink-3">
        A test that failed in one run and passed in another is not proven flaky: the app, its shared demo data or the
        network may have changed between runs. Open the failed run to see its error.
      </p>
    </>
  );
}

export function FailuresPage({ params }: { params: URLSearchParams }) {
  const category = params.get('category') ?? '';
  const [text, setText] = useState(params.get('q') ?? '');
  const query = new URLSearchParams();
  if (category) query.set('category', category);
  if (params.get('q')) query.set('q', params.get('q')!);
  const state = useApi<FailureIntelligence>(`/api/failures${query.size ? `?${query}` : ''}`);
  const all = useApi<FailureIntelligence>(query.size ? '/api/failures' : null);
  useRunsReload(state.reload);
  const set = (key: string, value: string | null) => {
    const next = Object.fromEntries(params.entries());
    if (value) next[key] = value;
    else delete next[key];
    navigate('/failures', next, true);
  };
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Failed and broken results from the recorded runs, grouped by the same error. Each group's category comes from
          a fixed rule over the error text, and the rule is shown. No rule calls a failure a product defect: that needs
          a person to triage it.
        </p>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(d) => {
          const overall = all.data ?? d;
          return (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label="Failed results recorded" value={overall.failedResults} sub="all recorded runs" />
                <Tile label="Distinct failures" value={overall.groups.length} sub="same error = one group" />
                <Tile
                  label="Failed, then passed"
                  value={overall.intermittent.length}
                  sub={`tests, last ${overall.runsConsidered} run(s)`}
                />
                <Tile label="Passed after a retry" value={overall.retriedPasses.length} sub="needed a second attempt" />
              </div>
              {overall.failedResults === 0 ? (
                <EmptyState title="No failed results recorded">
                  Failures appear here after a recorded run has a failed or broken test.
                </EmptyState>
              ) : (
                <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  <Card>
                    <CardHeader title="Failures by category" subtitle="Occurrences, all recorded runs" />
                    <CardBody>
                      <HBarChart
                        ariaLabel="Failures by category"
                        valueLabel="Failures"
                        labelWidth={120}
                        data={overall.byCategory.map((c) => ({
                          label: CATEGORY_LABEL[c.category],
                          value: c.occurrences,
                          detail: `${c.groups} distinct failure${c.groups === 1 ? '' : 's'}`,
                          onSelect: () => set('category', c.category),
                        }))}
                      />
                      <Table aria-label="Failures per run by category" className="mt-3">
                        <thead>
                          <tr>
                            <Th>Run</Th>
                            <Th>Failures</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...overall.perRun].reverse().map((r) => (
                            <tr key={r.runId}>
                              <Td className="text-xs">
                                <a className="text-accent hover:underline" href={href('/runs', { run: r.runId })}>
                                  {formatDateTime(r.startedAt)}
                                </a>
                              </Td>
                              <Td className="text-xs">
                                {Object.keys(r.counts).length
                                  ? Object.entries(r.counts)
                                      .map(([c, n]) => `${CATEGORY_LABEL[c as FailureCategory]} ${n}`)
                                      .join(', ')
                                  : 'none'}
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </CardBody>
                  </Card>
                  <Card>
                    <CardHeader
                      title="Failure groups"
                      subtitle={`${d.groups.length} shown${category || params.get('q') ? ' (filtered)' : ''}`}
                    />
                    <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
                      <Select
                        aria-label="Category"
                        value={category}
                        onChange={(e) => set('category', e.target.value || null)}
                      >
                        <option value="">All categories</option>
                        {overall.byCategory.map((c) => (
                          <option key={c.category} value={c.category}>
                            {CATEGORY_LABEL[c.category]} ({c.occurrences})
                          </option>
                        ))}
                      </Select>
                      <form
                        className="flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          set('q', text.trim() || null);
                        }}
                      >
                        <Input
                          aria-label="Search error or test"
                          placeholder="Error text, case ID or test"
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                        />
                        <Button size="sm" variant="ghost" type="submit" aria-label="Search">
                          <Search className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </form>
                      {(category || params.get('q')) && (
                        <Button size="sm" variant="ghost" onClick={() => navigate('/failures', {}, true)}>
                          Clear
                        </Button>
                      )}
                    </div>
                    {d.groups.length ? (
                      <ul className="divide-y divide-border">
                        {d.groups.map((g) => (
                          <GroupRow key={g.signatureId} g={g} reload={state.reload} />
                        ))}
                      </ul>
                    ) : (
                      <p className="px-4 py-3 text-sm text-ink-2">No failure group matches the filter.</p>
                    )}
                  </Card>
                </div>
              )}
              <Card>
                <CardHeader
                  title="Failed in some runs, passed in others"
                  subtitle={`Last ${overall.runsConsidered} recorded run(s)`}
                />
                <Intermittent data={overall} />
              </Card>
              <Card>
                <CardHeader
                  title="Passed after a retry"
                  subtitle="The failed attempt's error, classified by the same rules"
                />
                {overall.retriedPasses.length ? (
                  <Table aria-label="Results that passed after a failed attempt">
                    <thead>
                      <tr>
                        <Th>Run</Th>
                        <Th>Test</Th>
                        <Th>Project</Th>
                        <Th>Failed attempt</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {overall.retriedPasses.map((r) => (
                        <tr key={r.resultId}>
                          <Td className="text-xs">
                            <a className="text-accent hover:underline" href={href('/runs', { run: r.runId })}>
                              {formatDateTime(r.runStartedAt)}
                            </a>
                          </Td>
                          <Td className="text-sm">
                            <CaseLink caseId={r.caseId} title={r.title} />
                          </Td>
                          <Td className="text-xs">{r.project}</Td>
                          <Td className="text-xs">
                            <CategoryBadge category={r.category} title={r.rule} />{' '}
                            <span className="font-mono">{r.attemptMessage ?? '(no message)'}</span>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                ) : (
                  <p className="px-4 py-3 text-sm text-ink-2">
                    No result needed a retry in these runs. Local runs have no retries (CI retries twice), so this fills
                    mainly from CI runs.
                  </p>
                )}
              </Card>
              <Card>
                <CardHeader title="Classification rules" subtitle="Checked in this order; the first match wins" />
                <Table aria-label="Classification rules">
                  <tbody>
                    {overall.rules.map((r) => (
                      <tr key={r.category}>
                        <Td className="w-40">
                          <CategoryBadge category={r.category} />
                        </Td>
                        <Td className="text-xs text-ink-2">{r.rule}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}
