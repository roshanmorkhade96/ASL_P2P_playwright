// GitHub: pull requests (with reviews) and Actions workflow runs (with artifact expiry), read with GITHUB_TOKEN.
// Only GET requests; the token stays in this process (never sent to the browser, never logged, redacted from every
// error). Data is cached in the database only after a sync succeeded, and is shown with the time of that sync.
import type { CiRunInfo, GitHubView, IntegrationState, PullRequestInfo } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { githubRepo, integrationRow, recordIntegrationResult, redact } from '../integrations.ts';

export interface GitHubDeps {
  db: Db;
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
  remoteUrl: string | null;
  /** Jira keys named in a branch or title (only with JIRA_PROJECT set). */
  jiraKeysIn: (text: string) => string[];
}

const API = 'https://api.github.com';
const PULLS = 50;
const REVIEWED = 15; // reviews are fetched for the most recently updated pull requests only
const RUNS = 50;
const WITH_ARTIFACTS = 10;

interface GhUser {
  login?: string;
}
interface GhPull {
  number: number;
  title: string;
  user?: GhUser | null;
  state: string;
  draft?: boolean;
  merged_at?: string | null;
  closed_at?: string | null;
  merge_commit_sha?: string | null;
  head?: { ref?: string; sha?: string };
  base?: { ref?: string };
  html_url?: string;
  requested_reviewers?: GhUser[];
  created_at?: string;
  updated_at?: string;
}
interface GhReview {
  user?: GhUser | null;
  state: string;
  submitted_at?: string | null;
}
interface GhRun {
  id: number;
  name?: string | null;
  path?: string | null;
  event?: string | null;
  status?: string | null;
  conclusion?: string | null;
  head_branch?: string | null;
  head_sha?: string | null;
  run_attempt?: number | null;
  actor?: GhUser | null;
  html_url?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}
interface GhArtifact {
  name: string;
  size_in_bytes?: number;
  expired?: boolean;
  expires_at?: string | null;
}

export async function get<T>(deps: Pick<GitHubDeps, 'env' | 'fetch'>, url: string): Promise<T> {
  const token = deps.env.GITHUB_TOKEN?.trim();
  const res = await deps.fetch(`${API}${url}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'qa-command-center',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const hint =
      res.status === 401
        ? ': the token was refused'
        : res.status === 403 && remaining === '0'
          ? ': rate limit reached, try again later'
          : res.status === 403 || res.status === 404
            ? ': the token cannot read this (it needs read access to Contents, Pull requests and Actions)'
            : '';
    throw new Error(`GitHub answered HTTP ${res.status} for ${url.split('?')[0]}${hint}`);
  }
  return (await res.json()) as T;
}

/**
 * Downloads an Actions artifact ZIP. GitHub answers with a redirect to short-lived storage: the token goes to
 * api.github.com only, never to the storage host (the redirect is followed by hand, without Authorization).
 */
export async function downloadArtifact(
  deps: Pick<GitHubDeps, 'env' | 'fetch'>,
  repo: string,
  artifactId: number,
  maxBytes: number,
): Promise<Buffer> {
  const token = deps.env.GITHUB_TOKEN?.trim();
  const first = await deps.fetch(`${API}/repos/${repo}/actions/artifacts/${artifactId}/zip`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'qa-command-center',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  let res = first;
  if (first.status >= 300 && first.status < 400) {
    const location = first.headers.get('location');
    if (!location || !location.startsWith('https://')) throw new Error('GitHub did not give a download address');
    res = await deps.fetch(location, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  }
  if (!res.ok) {
    const hint =
      res.status === 410
        ? ': the artifact has expired'
        : res.status === 403 || res.status === 404
          ? ': the token cannot read Actions artifacts'
          : '';
    throw new Error(`artifact ${artifactId}: HTTP ${res.status}${hint}`);
  }
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new Error(`artifact ${artifactId} is ${declared} bytes (limit ${maxBytes})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`artifact ${artifactId} is ${buf.length} bytes (limit ${maxBytes})`);
  return buf;
}

export function githubStatus(deps: Pick<GitHubDeps, 'db' | 'env' | 'remoteUrl'>): {
  repo: string | null;
  configured: boolean;
  reason: string | null;
} {
  const repo = githubRepo(deps.remoteUrl);
  if (!repo) return { repo, configured: false, reason: 'origin is not a github.com repository.' };
  if (!deps.env.GITHUB_TOKEN?.trim())
    return {
      repo,
      configured: false,
      reason: 'GITHUB_TOKEN is not set in .env: only local git history is shown.',
    };
  return { repo, configured: true, reason: null };
}

/** Read pull requests, reviews, workflow runs and artifacts; replace the cache only when every request worked. */
export async function syncGitHub(deps: GitHubDeps): Promise<{ ok: boolean; message: string }> {
  const status = githubStatus(deps);
  if (!status.configured || !status.repo) return { ok: false, message: status.reason ?? 'GitHub is not set up' };
  const repo = status.repo;
  try {
    const pulls = await get<GhPull[]>(
      deps,
      `/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=${PULLS}`,
    );
    const reviews = new Map<number, GhReview[]>();
    for (const p of pulls.slice(0, REVIEWED))
      reviews.set(p.number, await get<GhReview[]>(deps, `/repos/${repo}/pulls/${p.number}/reviews?per_page=100`));
    const runs = (await get<{ workflow_runs: GhRun[] }>(deps, `/repos/${repo}/actions/runs?per_page=${RUNS}`))
      .workflow_runs;
    const artifacts = new Map<number, GhArtifact[]>();
    for (const r of runs.slice(0, WITH_ARTIFACTS))
      artifacts.set(
        r.id,
        (await get<{ artifacts: GhArtifact[] }>(deps, `/repos/${repo}/actions/runs/${r.id}/artifacts?per_page=100`))
          .artifacts,
      );

    const now = new Date().toISOString();
    const db = deps.db;
    db.exec('BEGIN');
    try {
      const upPr = db.prepare(
        `INSERT INTO pull_request (number, title, author, state, merged, head_branch, base_branch, url, reviewers_json,
           created_at, updated_at, synced_at, draft, merged_at, closed_at, merge_commit_sha, head_sha, reviews_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (number) DO UPDATE SET title = excluded.title, author = excluded.author, state = excluded.state,
           merged = excluded.merged, head_branch = excluded.head_branch, base_branch = excluded.base_branch,
           url = excluded.url, reviewers_json = excluded.reviewers_json, created_at = excluded.created_at,
           updated_at = excluded.updated_at, synced_at = excluded.synced_at, draft = excluded.draft,
           merged_at = excluded.merged_at, closed_at = excluded.closed_at, merge_commit_sha = excluded.merge_commit_sha,
           head_sha = excluded.head_sha,
           reviews_json = COALESCE(excluded.reviews_json, pull_request.reviews_json)`,
      );
      for (const p of pulls) {
        const rv = reviews.get(p.number);
        upPr.run(
          p.number,
          p.title,
          p.user?.login ?? null,
          p.state,
          p.merged_at ? 1 : 0,
          p.head?.ref ?? null,
          p.base?.ref ?? null,
          p.html_url ?? null,
          JSON.stringify((p.requested_reviewers ?? []).map((u) => u.login).filter(Boolean)),
          p.created_at ?? null,
          p.updated_at ?? null,
          now,
          p.draft ? 1 : 0,
          p.merged_at ?? null,
          p.closed_at ?? null,
          p.merge_commit_sha ?? null,
          p.head?.sha ?? null,
          rv
            ? JSON.stringify(
                rv.map((r) => ({ user: r.user?.login ?? null, state: r.state, submittedAt: r.submitted_at ?? null })),
              )
            : null,
        );
      }
      const upRun = db.prepare(
        `INSERT INTO ci_run (ci_run_id, name, workflow_path, event, status, conclusion, head_branch, head_sha, run_attempt,
           actor, url, created_at, updated_at, artifacts_json, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (ci_run_id) DO UPDATE SET name = excluded.name, workflow_path = excluded.workflow_path,
           event = excluded.event, status = excluded.status, conclusion = excluded.conclusion,
           head_branch = excluded.head_branch, head_sha = excluded.head_sha, run_attempt = excluded.run_attempt,
           actor = excluded.actor, url = excluded.url, created_at = excluded.created_at, updated_at = excluded.updated_at,
           artifacts_json = COALESCE(excluded.artifacts_json, ci_run.artifacts_json), synced_at = excluded.synced_at`,
      );
      for (const r of runs) {
        const a = artifacts.get(r.id);
        upRun.run(
          r.id,
          r.name ?? null,
          r.path ?? null,
          r.event ?? null,
          r.status ?? null,
          r.conclusion ?? null,
          r.head_branch ?? null,
          r.head_sha ?? null,
          r.run_attempt ?? null,
          r.actor?.login ?? null,
          r.html_url ?? null,
          r.created_at ?? null,
          r.updated_at ?? null,
          a
            ? JSON.stringify(
                a.map((x) => ({
                  name: x.name,
                  sizeBytes: x.size_in_bytes ?? null,
                  expired: !!x.expired,
                  expiresAt: x.expires_at ?? null,
                })),
              )
            : null,
          now,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const message = `Read ${pulls.length} pull request(s) and ${runs.length} workflow run(s) from ${repo}`;
    recordIntegrationResult(deps.db, 'github', true, message);
    return { ok: true, message };
  } catch (err) {
    const message = redact((err as Error).message.split('\n')[0].slice(0, 300), deps.env);
    recordIntegrationResult(deps.db, 'github', false, message);
    return { ok: false, message };
  }
}

const json = <T>(v: string | null, fallback: T): T => {
  if (!v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export function githubView(deps: GitHubDeps): GitHubView {
  const status = githubStatus(deps);
  const row = integrationRow(deps.db, 'github');
  let state: IntegrationState = 'not-configured';
  if (status.configured)
    state = row.lastResult === 'ok' ? 'connected' : row.lastResult === 'error' ? 'error' : 'configured';
  const prRows = deps.db
    .prepare('SELECT * FROM pull_request ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 100')
    .all() as Record<string, string | number | null>[];
  const runRows = deps.db.prepare('SELECT * FROM ci_run ORDER BY created_at DESC LIMIT 100').all() as Record<
    string,
    string | number | null
  >[];
  const s = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));
  const pullRequests: PullRequestInfo[] = prRows.map((r) => ({
    number: Number(r.number),
    title: s(r.title) ?? '',
    author: s(r.author),
    state: s(r.state) ?? 'unknown',
    merged: !!r.merged,
    draft: !!r.draft,
    headBranch: s(r.head_branch),
    baseBranch: s(r.base_branch),
    url: s(r.url),
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
    mergedAt: s(r.merged_at),
    requestedReviewers: json<string[]>(s(r.reviewers_json), []),
    reviews: json<PullRequestInfo['reviews']>(s(r.reviews_json), []),
    jiraKeys: [...new Set([...deps.jiraKeysIn(s(r.head_branch) ?? ''), ...deps.jiraKeysIn(s(r.title) ?? '')])],
  }));
  const ciRuns: CiRunInfo[] = runRows.map((r) => ({
    id: Number(r.ci_run_id),
    name: s(r.name),
    workflowPath: s(r.workflow_path),
    event: s(r.event),
    status: s(r.status),
    conclusion: s(r.conclusion),
    branch: s(r.head_branch),
    sha: s(r.head_sha),
    attempt: r.run_attempt === null ? null : Number(r.run_attempt),
    actor: s(r.actor),
    url: s(r.url),
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
    artifacts: json<CiRunInfo['artifacts']>(s(r.artifacts_json), null),
  }));
  return {
    repo: status.repo,
    state,
    configured: status.configured,
    reason: status.reason ?? (row.lastResult === 'error' ? row.lastError : null),
    // When the cached data was read (a connection check alone does not count).
    syncedAt: (
      deps.db
        .prepare(
          'SELECT MAX(at) AS at FROM (SELECT MAX(synced_at) AS at FROM pull_request UNION ALL SELECT MAX(synced_at) FROM ci_run)',
        )
        .get() as { at: string | null }
    ).at,
    lastAttemptAt: row.lastCheckedAt,
    pullRequests,
    ciRuns,
  };
}
