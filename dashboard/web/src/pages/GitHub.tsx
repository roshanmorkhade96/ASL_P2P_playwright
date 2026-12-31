import { ExternalLink, GitBranch, GitMerge, GitPullRequest, RefreshCw, Workflow } from 'lucide-react';
import { useState } from 'react';
import type { CommitInfo, FileArea, GitHubView, IntegrationInfo, RepoActivity } from '@shared/types';
import { IntegrationBadge } from '../components/badges';
import { AsyncView, EmptyState, ErrorState, Freshness, NotAvailable } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { apiPost, useApi, type ApiError } from '../lib/api';
import { href } from '../lib/router';
import { formatDateTime, timeAgo } from '../lib/utils';

const AREA_LABEL: Partial<Record<FileArea, string>> = {
  spec: 'spec',
  'page-object': 'page object',
  component: 'component',
  flow: 'flow',
  fixture: 'fixture',
  data: 'test data',
  util: 'util',
  'framework-config': 'config',
  'test-case': 'case file',
  requirement: 'requirement',
  ci: 'CI',
  'agent-workflow': 'agent workflow',
  dashboard: 'dashboard',
  other: 'other',
};

function AreaChips({ c }: { c: CommitInfo }) {
  const counts = new Map<FileArea, number>();
  for (const f of c.files) counts.set(f.area, (counts.get(f.area) ?? 0) + 1);
  return (
    <div className="flex flex-wrap gap-1">
      {[...counts].map(([area, n]) => (
        <Badge key={area} tone="muted">
          {n} {AREA_LABEL[area] ?? area}
        </Badge>
      ))}
    </div>
  );
}

function BranchCard({ a }: { a: RepoActivity }) {
  const b = a.branch;
  return (
    <Card>
      <CardHeader
        title="This working copy"
        subtitle="From local git. Nothing is fetched: remote numbers are as of your last git fetch."
      />
      <CardBody className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-ink-2">Branch</p>
          <p className="flex items-center gap-1.5 font-medium">
            <GitBranch className="h-4 w-4 text-ink-3" aria-hidden /> {b.branch ?? 'detached HEAD'}
          </p>
          <p className="font-mono text-xs text-ink-3">{b.headSha?.slice(0, 10)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-2">Compared with {b.base ?? 'the default branch'}</p>
          <p className="font-medium">{b.ahead === null ? '—' : `${b.ahead} ahead · ${b.behind} behind`}</p>
          {b.ahead !== null && b.ahead > 0 && (
            <a className="text-xs text-accent hover:underline" href={href('/impact', { source: 'branch' })}>
              Impact of this branch
            </a>
          )}
        </div>
        <div>
          <p className="text-xs text-ink-2">Upstream</p>
          <p className="font-medium">
            {b.upstream
              ? `${b.upstream}: ${b.upstreamAhead} not pushed · ${b.upstreamBehind} not pulled`
              : 'Not pushed (no upstream)'}
          </p>
        </div>
        <div>
          <p className="text-xs text-ink-2">Uncommitted files</p>
          <p className="font-medium">{b.uncommitted}</p>
          {b.uncommitted > 0 && (
            <a className="text-xs text-accent hover:underline" href={href('/impact', { source: 'working' })}>
              Impact of uncommitted changes
            </a>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function Commits({ commits, remote }: { commits: CommitInfo[]; remote: string | null }) {
  return (
    <Table aria-label="Recent commits">
      <thead>
        <tr>
          <Th>Commit</Th>
          <Th>Message</Th>
          <Th>Files changed</Th>
          <Th>When</Th>
          <Th>
            <span className="sr-only">Impact</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {commits.map((c) => (
          <tr key={c.sha}>
            <Td className="whitespace-nowrap">
              {c.url ? (
                <a
                  className="font-mono text-xs text-accent hover:underline"
                  href={c.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {c.shortSha}
                </a>
              ) : (
                <span className="font-mono text-xs">{c.shortSha}</span>
              )}
            </Td>
            <Td className="max-w-lg">
              <div className="flex flex-wrap items-center gap-1.5">
                {c.merge && <GitMerge className="h-3.5 w-3.5 text-ink-3" aria-label="Merge commit" />}
                <span>{c.subject}</span>
                {c.pullRequest &&
                  (remote ? (
                    <a
                      href={`${remote}/pull/${c.pullRequest.number}`}
                      target="_blank"
                      rel="noreferrer noopener"
                      title="From GitHub's merge message"
                    >
                      <Badge tone="accent">PR #{c.pullRequest.number}</Badge>
                    </a>
                  ) : (
                    <Badge tone="accent">PR #{c.pullRequest.number}</Badge>
                  ))}
              </div>
              <p className="text-xs text-ink-3">{c.author}</p>
            </Td>
            <Td>{c.files.length ? <AreaChips c={c} /> : <span className="text-xs text-ink-3">none</span>}</Td>
            <Td className="text-xs whitespace-nowrap" title={c.date}>
              {formatDateTime(c.date)}
            </Td>
            <Td>
              {c.files.length > 0 && (
                <a
                  className="text-xs text-accent hover:underline"
                  href={href('/impact', { source: 'commit', sha: c.shortSha })}
                >
                  Impact
                </a>
              )}
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const CONCLUSION: Record<string, BadgeTone> = {
  success: 'good',
  failure: 'critical',
  cancelled: 'muted',
  timed_out: 'critical',
  skipped: 'muted',
  action_required: 'warning',
};

function GitHubSection() {
  const gh = useApi<GitHubView>('/api/github');
  const integration = useApi<IntegrationInfo[]>('/api/integrations');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const sync = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await apiPost<{ ok: boolean; message: string }>('/api/github/sync');
      setResult(r);
    } catch (e) {
      setResult({ ok: false, message: (e as ApiError).message });
    } finally {
      setBusy(false);
      gh.reload();
    }
  };
  const setup = integration.data?.find((i) => i.id === 'github');

  return (
    <AsyncView state={gh}>
      {(v) => (
        <>
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  Pull requests and CI runs <IntegrationBadge state={v.state} />
                </span>
              }
              subtitle={
                v.syncedAt
                  ? `Read from GitHub ${timeAgo(v.syncedAt)} (${formatDateTime(v.syncedAt)}). Shown as of then.`
                  : 'Nothing has been read from GitHub yet.'
              }
              actions={
                v.configured && (
                  <Button
                    size="sm"
                    onClick={() => void sync()}
                    disabled={busy}
                    title="Reads from the GitHub API (GET requests only); recorded in the audit log"
                  >
                    <RefreshCw className={busy ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden /> Refresh from
                    GitHub
                  </Button>
                )
              }
            />
            <CardBody className="space-y-3">
              {!v.configured && (
                <NotAvailable title="GitHub is not connected">
                  <p>{v.reason}</p>
                  {setup && (
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {setup.setup.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2">
                    Until then, pull requests show up only where GitHub's merge message names them in the commit list
                    below.
                  </p>
                </NotAvailable>
              )}
              {v.configured && v.reason && !result && <ErrorState message={`Last refresh failed: ${v.reason}`} />}
              {result &&
                (result.ok ? (
                  <p className="text-sm text-good-ink">{result.message}</p>
                ) : (
                  <ErrorState message={result.message} />
                ))}
            </CardBody>
            {v.pullRequests.length > 0 && (
              <Table aria-label="Pull requests">
                <thead>
                  <tr>
                    <Th>Pull request</Th>
                    <Th>State</Th>
                    <Th>Branch</Th>
                    <Th>Reviews</Th>
                    <Th>Updated</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.pullRequests.map((p) => (
                    <tr key={p.number}>
                      <Td className="max-w-md">
                        <a
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                          href={p.url ?? '#'}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <GitPullRequest className="h-3.5 w-3.5" aria-hidden />#{p.number}
                        </a>{' '}
                        {p.title}
                        <p className="text-xs text-ink-3">{p.author}</p>
                        {p.jiraKeys.length > 0 && <p className="text-xs text-ink-2">Jira: {p.jiraKeys.join(', ')}</p>}
                      </Td>
                      <Td>
                        <Badge tone={p.merged ? 'good' : p.state === 'open' ? 'accent' : 'muted'}>
                          {p.merged ? 'merged' : p.draft ? 'draft' : p.state}
                        </Badge>
                      </Td>
                      <Td className="font-mono text-xs">
                        {p.headBranch} → {p.baseBranch}
                      </Td>
                      <Td className="text-xs">
                        {p.reviews.length
                          ? p.reviews.map((r, i) => (
                              <div key={i}>
                                {r.user ?? 'unknown'}: {r.state.toLowerCase().replace('_', ' ')}
                              </div>
                            ))
                          : p.requestedReviewers.length
                            ? `requested: ${p.requestedReviewers.join(', ')}`
                            : 'none recorded'}
                      </Td>
                      <Td className="text-xs whitespace-nowrap">{formatDateTime(p.updatedAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          {v.ciRuns.length > 0 && (
            <Card>
              <CardHeader
                title="GitHub Actions runs"
                subtitle="Run metadata only. Test results inside CI artifacts are not imported into the run history yet."
              />
              <Table aria-label="GitHub Actions runs">
                <thead>
                  <tr>
                    <Th>Workflow</Th>
                    <Th>Result</Th>
                    <Th>Trigger</Th>
                    <Th>Branch</Th>
                    <Th>Artifacts</Th>
                    <Th>Started</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.ciRuns.map((r) => (
                    <tr key={r.id}>
                      <Td>
                        <a
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                          href={r.url ?? '#'}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <Workflow className="h-3.5 w-3.5" aria-hidden />
                          {r.name ?? r.workflowPath}
                          <ExternalLink className="h-3 w-3" aria-hidden />
                        </a>
                        {r.attempt && r.attempt > 1 && (
                          <span className="ml-1 text-xs text-ink-3">attempt {r.attempt}</span>
                        )}
                      </Td>
                      <Td>
                        <Badge tone={r.conclusion ? (CONCLUSION[r.conclusion] ?? 'neutral') : 'accent'}>
                          {r.conclusion ?? r.status ?? 'unknown'}
                        </Badge>
                      </Td>
                      <Td className="text-xs">{r.event}</Td>
                      <Td className="font-mono text-xs">
                        {r.branch} {r.sha && <span className="text-ink-3">{r.sha.slice(0, 7)}</span>}
                      </Td>
                      <Td className="text-xs">
                        {r.artifacts === null
                          ? 'not read'
                          : r.artifacts.length === 0
                            ? 'none'
                            : r.artifacts.map((x) => (
                                <div key={x.name}>
                                  {x.name}{' '}
                                  <span className={x.expired ? 'text-critical-ink' : 'text-ink-3'}>
                                    {x.expired ? 'expired' : x.expiresAt ? `until ${formatDateTime(x.expiresAt)}` : ''}
                                  </span>
                                </div>
                              ))}
                      </Td>
                      <Td className="text-xs whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
          {v.configured && v.syncedAt && v.pullRequests.length === 0 && v.ciRuns.length === 0 && (
            <EmptyState title="GitHub returned no pull requests or workflow runs" />
          )}
        </>
      )}
    </AsyncView>
  );
}

export function GitHubPage() {
  const activity = useApi<RepoActivity>('/api/repo/activity?limit=40');
  const remoteUrl = activity.data?.commits[0]?.url?.replace(/\/commit\/[0-9a-f]+$/, '') ?? null;
  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Local git history is always shown (read-only git commands). Pull requests, reviews and GitHub Actions runs
          need a GitHub token and are read only when you refresh them.
        </p>
        <Freshness state={activity} />
      </div>
      <AsyncView state={activity}>
        {(a) => (
          <>
            <BranchCard a={a} />
            <Card>
              <CardHeader
                title="Recent commits"
                subtitle="On this branch. A merge lists everything its pull request brought in; its PR number comes from GitHub's merge message."
              />
              {a.commits.length ? (
                <Commits commits={a.commits} remote={remoteUrl} />
              ) : (
                <EmptyState title="No commits yet" />
              )}
            </Card>
          </>
        )}
      </AsyncView>
      <GitHubSection />
    </div>
  );
}
