import { ChevronDown, ChevronRight, FileCode2, GitCommitHorizontal, Info, PlayCircle } from 'lucide-react';
import { useState } from 'react';
import type { CaseImpactLevel, ImpactedFile, ImpactReport, LatestCaseResult, RepoActivity } from '@shared/types';
import { CaseStatusBadge, ResultBadge } from '../components/badges';
import { FileViewer } from '../components/FileViewer';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Select,
  Table,
  Td,
  Th,
  type BadgeTone,
} from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime } from '../lib/utils';

export const LEVEL: Record<CaseImpactLevel, { label: string; title: string; tone: BadgeTone }> = {
  direct: {
    label: 'Changed directly',
    title: "The test's own lines (or its spec's shared setup) changed",
    tone: 'accent',
  },
  'case-text': {
    label: 'Case text changed',
    title: "The case's steps or expectations changed: its test may need updating",
    tone: 'accent',
  },
  'uses-changed-member': {
    label: 'Uses changed member',
    title: 'The test names a method, locator or fixture whose lines changed (matched by name)',
    tone: 'neutral',
  },
  'requirement-section': {
    label: 'Requirement changed',
    title: 'The requirement section its case file cites changed',
    tone: 'neutral',
  },
  'uses-changed-file': {
    label: 'Reaches changed file',
    title: 'The spec reaches the changed file through imports or fixtures, but names none of the changed members',
    tone: 'muted',
  },
  'framework-wide': {
    label: 'Framework-wide',
    title: 'Config or fixture setup that every test depends on changed',
    tone: 'muted',
  },
};

export function LevelBadge({ level }: { level: CaseImpactLevel }) {
  const l = LEVEL[level];
  return (
    <Badge tone={l.tone} title={l.title}>
      {l.label}
    </Badge>
  );
}

export function LatestResults({ latest }: { latest: LatestCaseResult[] }) {
  if (!latest.length) return <span className="text-xs text-ink-3">no recorded run</span>;
  return (
    <div className="flex flex-col gap-1">
      {latest.map((l) => (
        <a
          key={l.project}
          href={href('/runs', { run: l.runId })}
          className="inline-flex items-center gap-1.5 text-xs"
          title={`Latest recorded run: ${formatDateTime(l.startedAt)}`}
        >
          <span className="w-28 truncate text-ink-2">{l.project}</span>
          <ResultBadge status={l.status} flaky={l.flaky} />
        </a>
      ))}
    </div>
  );
}

const SOURCES = [
  { id: 'working', label: 'Uncommitted changes' },
  { id: 'branch', label: 'This branch vs default branch' },
  { id: 'commit', label: 'One commit' },
] as const;

const KIND_LABEL: Record<string, string> = {
  added: 'added',
  modified: 'modified',
  deleted: 'deleted',
  renamed: 'renamed',
  untracked: 'new, untracked',
};

function FilesList({ files, onOpen }: { files: ImpactedFile[]; onOpen: (p: string, line?: number) => void }) {
  const [showOther, setShowOther] = useState(false);
  const traced = files.filter((f) => f.tests > 0 || f.cases > 0);
  const other = files.filter((f) => f.tests === 0 && f.cases === 0);
  const row = (f: ImpactedFile) => (
    <li key={f.path} className="px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="cursor-pointer font-mono text-xs text-accent hover:underline"
          onClick={() => onOpen(f.path, f.ranges?.[0]?.[0])}
          disabled={f.kind === 'deleted'}
        >
          {f.path}
        </button>
        <Badge tone="muted">{KIND_LABEL[f.kind] ?? f.kind}</Badge>
        <Badge tone="neutral">{f.area}</Badge>
        {(f.tests > 0 || f.cases > 0) && (
          <span className="text-xs text-ink-2">
            {f.tests} test(s) · {f.cases} case(s)
          </span>
        )}
      </div>
      {f.oldPath && <p className="text-xs text-ink-3">renamed from {f.oldPath}</p>}
      {f.members.length > 0 && (
        <p className="mt-0.5 text-xs text-ink-2">
          Changed: <span className="font-mono">{f.members.slice(0, 12).join(', ')}</span>
          {f.members.length > 12 && ` and ${f.members.length - 12} more`}
        </p>
      )}
      {f.note && <p className="mt-0.5 text-xs text-ink-2">{f.note}</p>}
    </li>
  );
  return (
    <div>
      {traced.length ? (
        <ul className="divide-y divide-border">{traced.map(row)}</ul>
      ) : (
        <p className="px-4 py-3 text-sm text-ink-2">No changed file reaches a test or a case.</p>
      )}
      {other.length > 0 && (
        <div className="border-t border-border">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-1.5 px-4 py-2.5 text-left text-sm text-ink-2 hover:bg-surface-2"
            onClick={() => setShowOther((s) => !s)}
            aria-expanded={showOther}
          >
            {showOther ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            {other.length} changed file(s) that no test or case depends on
          </button>
          {showOther && <ul className="divide-y divide-border">{other.map(row)}</ul>}
        </div>
      )}
    </div>
  );
}

function Report({ r }: { r: ImpactReport }) {
  const [view, setView] = useState<{ path: string; line?: number } | null>(null);
  const [openTest, setOpenTest] = useState<string | null>(null);
  const runnable = r.cases.filter((c) => c.runnable).map((c) => c.id);
  const testLevels = r.tests.reduce<Record<string, number>>(
    (acc, t) => ({ ...acc, [t.level]: (acc[t.level] ?? 0) + 1 }),
    {},
  );
  const open = (path: string, line?: number) => setView({ path, line });

  return (
    <>
      {r.commit && (
        <Card>
          <CardBody className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-4 text-sm">
            <GitCommitHorizontal className="h-4 w-4 text-ink-3" aria-hidden />
            {r.commit.url ? (
              <a
                className="font-mono text-accent hover:underline"
                href={r.commit.url}
                target="_blank"
                rel="noreferrer noopener"
              >
                {r.commit.shortSha}
              </a>
            ) : (
              <span className="font-mono">{r.commit.shortSha}</span>
            )}
            <span className="font-medium">{r.commit.subject}</span>
            <span className="text-xs text-ink-2">
              {r.commit.author} · {formatDateTime(r.commit.date)}
            </span>
            {r.commit.pullRequest && <Badge tone="accent">PR #{r.commit.pullRequest.number}</Badge>}
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Files changed', r.files.length, `${r.files.filter((f) => f.tests || f.cases).length} reach tests or cases`],
          [
            'Tests affected',
            r.tests.length,
            Object.entries(testLevels)
              .map(([k, v]) => `${v} ${LEVEL[k as CaseImpactLevel].label.toLowerCase()}`)
              .join(' · ') || '—',
          ],
          [
            'Cases affected',
            r.cases.length,
            `${r.cases.filter((c) => c.level === 'case-text').length} with changed text`,
          ],
          ['Can be run now', runnable.length, 'Approved or Automated, with a test'],
        ].map(([label, value, sub]) => (
          <Card key={String(label)}>
            <CardBody className="pt-4">
              <p className="text-xs text-ink-2">{label}</p>
              <p className="font-display text-[26px] leading-8 font-semibold tabular-nums">{value}</p>
              <p className="mt-0.5 text-xs text-ink-2">{sub}</p>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader
          title="Affected test cases"
          subtitle="Strongest reason first. Results are the latest recorded run per project, not a fresh run."
          actions={
            runnable.length > 0 && (
              <a
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-sm font-medium hover:bg-surface-2"
                href={href('/runs', { select: runnable.join(',') })}
                title="Opens the Run tests control with these cases ticked. Nothing runs until you preview and start it there."
              >
                <PlayCircle className="h-4 w-4" aria-hidden /> Pick these in Run tests
              </a>
            )
          }
        />
        {r.cases.length === 0 ? (
          <EmptyState title="No test case is affected by these changes" />
        ) : (
          <Table aria-label="Affected test cases">
            <thead>
              <tr>
                <Th>Case</Th>
                <Th>Status</Th>
                <Th>Why</Th>
                <Th>Latest results</Th>
              </tr>
            </thead>
            <tbody>
              {r.cases.map((c) => (
                <tr key={c.id}>
                  <Td className="max-w-sm">
                    <a className="font-mono text-xs text-accent hover:underline" href={href('/cases', { id: c.id })}>
                      {c.id}
                    </a>
                    <p className="text-sm">{c.title}</p>
                  </Td>
                  <Td>
                    <CaseStatusBadge status={c.status} />
                  </Td>
                  <Td className="max-w-md">
                    <LevelBadge level={c.level} />
                    <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
                      {[...new Set(c.reasons.map((x) => x.changedFile))].slice(0, 4).map((file) => {
                        const members = [
                          ...new Set(c.reasons.filter((x) => x.changedFile === file).flatMap((x) => x.members)),
                        ];
                        return (
                          <li key={file} className="truncate" title={file}>
                            <span className="font-mono">{file}</span>
                            {members.length > 0 && <span> ({members.slice(0, 4).join(', ')})</span>}
                          </li>
                        );
                      })}
                      {new Set(c.reasons.map((x) => x.changedFile)).size > 4 && (
                        <li>and {new Set(c.reasons.map((x) => x.changedFile)).size - 4} more file(s)</li>
                      )}
                    </ul>
                  </Td>
                  <Td>
                    <LatestResults latest={c.latest} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Affected tests"
          subtitle="From the current test list. Open a row to see the path from the change to the test."
        />
        {r.tests.length === 0 ? (
          <EmptyState title="No test is affected by these changes" />
        ) : (
          <ul className="divide-y divide-border">
            {r.tests.map((t) => {
              const key = `${t.file}:${t.line}:${t.title}`;
              const isOpen = openTest === key;
              return (
                <li key={key} className="px-4 py-2 text-sm">
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-start gap-2 text-left"
                    onClick={() => setOpenTest(isOpen ? null : key)}
                    aria-expanded={isOpen}
                  >
                    {isOpen ? (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block">{t.title}</span>
                      <span className="font-mono text-xs text-ink-3">
                        {t.file}:{t.line} · {t.projects.join(', ')}
                      </span>
                    </span>
                    <LevelBadge level={t.level} />
                  </button>
                  {isOpen && (
                    <div className="mt-2 ml-6 space-y-1.5">
                      <Button size="sm" variant="ghost" onClick={() => open(t.file, t.line)}>
                        <FileCode2 className="h-3.5 w-3.5" aria-hidden /> Open the test
                      </Button>
                      {t.reasons.map((reason, i) => (
                        <div key={i} className="rounded-md border border-border p-2 text-xs">
                          <LevelBadge level={reason.level} />
                          <p className="mt-1 font-mono break-all text-ink-2">{reason.chain.join('  ›  ')}</p>
                          {reason.members.length > 0 && (
                            <p className="mt-0.5 text-ink-2">
                              Names it uses: <span className="font-mono">{reason.members.join(', ')}</span>
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={`Changed files (${r.files.length})`} subtitle={`Compared with ${r.base ?? '—'}`} />
        {r.files.length === 0 ? <EmptyState title="Nothing changed" /> : <FilesList files={r.files} onOpen={open} />}
      </Card>

      <Card>
        <CardHeader title="What this analysis cannot see" />
        <CardBody>
          <ul className="space-y-1.5 text-sm text-ink-2">
            {r.limits.map((l) => (
              <li key={l} className="flex gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
                {l}
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      {view && <FileViewer path={view.path} line={view.line} onClose={() => setView(null)} />}
    </>
  );
}

export function ImpactPage({ params }: { params: URLSearchParams }) {
  const source = (params.get('source') ?? 'working') as (typeof SOURCES)[number]['id'] | 'range';
  const sha = params.get('sha') ?? '';
  const to = params.get('to') ?? '';
  const activity = useApi<RepoActivity>(source === 'commit' ? '/api/repo/activity?limit=60' : null);
  const path =
    source === 'range'
      ? sha && to
        ? `/api/impact?source=range&sha=${encodeURIComponent(sha)}&to=${encodeURIComponent(to)}`
        : null
      : source === 'commit'
        ? sha
          ? `/api/impact?source=commit&sha=${encodeURIComponent(sha)}`
          : null
        : `/api/impact?source=${source}`;
  const report = useApi<ImpactReport>(path);

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 md:p-6">
      <p className="max-w-3xl text-sm text-ink-2">
        Which tests and test cases a change can affect, worked out from the code itself: the changed lines, the imports
        and fixtures that lead from a page object to a spec, the case blocks and the requirement sections the cases
        cite. Every row shows why it is listed. Nothing is run.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex rounded-md border border-border bg-surface p-0.5"
          role="tablist"
          aria-label="Changes to analyse"
        >
          {SOURCES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={source === s.id}
              className={cn(
                'cursor-pointer rounded px-3 py-1.5 text-sm',
                source === s.id ? 'bg-accent/12 font-medium text-accent' : 'text-ink-2 hover:text-ink',
              )}
              onClick={() => navigate('/impact', { source: s.id, sha: s.id === 'commit' ? sha : null })}
            >
              {s.label}
            </button>
          ))}
        </div>
        {source === 'commit' && (
          <Select
            aria-label="Commit"
            value={sha}
            onChange={(e) => navigate('/impact', { source: 'commit', sha: e.target.value || null })}
            className="max-w-md"
          >
            <option value="">Choose a commit…</option>
            {activity.data?.commits.map((c) => (
              <option key={c.sha} value={c.shortSha}>
                {c.shortSha} · {c.subject.slice(0, 70)}
              </option>
            ))}
            {sha && !activity.data?.commits.some((c) => c.shortSha === sha || c.sha === sha) && (
              <option value={sha}>{sha}</option>
            )}
          </Select>
        )}
        {source === 'range' && (
          <span className="text-sm text-ink-2">
            Between commits <span className="font-mono">{sha.slice(0, 7)}</span> and{' '}
            <span className="font-mono">{to.slice(0, 7)}</span>
            {params.get('label') ? ` (${params.get('label')})` : ''}
          </span>
        )}
        <div className="ml-auto">
          <Freshness state={report} />
        </div>
      </div>
      {path === null ? (
        <EmptyState title="Choose a commit to analyse">
          Or open one from the commit list on the GitHub Activity page.
        </EmptyState>
      ) : (
        <AsyncView state={report}>{(r) => <Report r={r} />}</AsyncView>
      )}
    </div>
  );
}
