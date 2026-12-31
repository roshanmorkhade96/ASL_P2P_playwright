import { describe, expect, it } from 'vitest';
import { openDb } from '../server/db/index.ts';
import { githubView, syncGitHub } from '../server/external/github.ts';
import { jiraView, keysIn, syncJira } from '../server/external/jira.ts';
import { parseRequirementHeader } from '../server/trace/sources.ts';

const GH_TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
const JIRA_TOKEN = 'jira-secret-token-value';
const REMOTE = 'https://github.com/owner/repo';

interface Call {
  url: string;
  method: string;
  auth: string | null;
}

/** A fake fetch: answers by URL prefix, records every call. Nothing leaves the process. */
function fakeFetch(routes: [string, number, unknown][], calls: Call[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization') });
    const hit = routes.find(([prefix]) => url.includes(prefix));
    if (!hit) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(hit[2]), { status: hit[1], headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const PULLS = [
  {
    number: 6,
    title: 'P2P-12: high priority batch',
    user: { login: 'dev' },
    state: 'closed',
    merged_at: '2026-12-15T10:00:00Z',
    head: { ref: 'feat/high-priority-batch', sha: 'abc' },
    base: { ref: 'main' },
    html_url: 'https://github.com/owner/repo/pull/6',
    requested_reviewers: [],
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-15T10:00:00Z',
    merge_commit_sha: '88dbc4e',
  },
];
const RUNS = {
  workflow_runs: [
    {
      id: 101,
      name: 'Daily regression',
      path: '.github/workflows/daily-regression.yml',
      event: 'schedule',
      status: 'completed',
      conclusion: 'failure',
      head_branch: 'main',
      head_sha: 'abc',
      run_attempt: 1,
      actor: { login: 'github-actions' },
      html_url: 'https://github.com/owner/repo/actions/runs/101',
      created_at: '2026-12-16T03:12:00Z',
      updated_at: '2026-12-16T03:30:00Z',
    },
  ],
};

describe('GitHub', () => {
  it('does nothing without a token and says why', async () => {
    const { db } = openDb(':memory:');
    const calls: Call[] = [];
    const deps = { db, env: {}, fetch: fakeFetch([], calls), remoteUrl: REMOTE, jiraKeysIn: () => [] };
    expect(await syncGitHub(deps)).toEqual({ ok: false, message: expect.stringMatching(/GITHUB_TOKEN/) as string });
    expect(calls).toEqual([]);
    expect(githubView(deps)).toMatchObject({
      state: 'not-configured',
      configured: false,
      pullRequests: [],
      syncedAt: null,
    });
  });

  it('reads pull requests, reviews, runs and artifacts with GET requests only', async () => {
    const { db } = openDb(':memory:');
    const calls: Call[] = [];
    const fetch = fakeFetch(
      [
        [
          '/pulls/6/reviews',
          200,
          [{ user: { login: 'lead' }, state: 'APPROVED', submitted_at: '2026-12-15T09:00:00Z' }],
        ],
        ['/pulls?', 200, PULLS],
        [
          '/actions/runs/101/artifacts',
          200,
          {
            artifacts: [
              { name: 'allure-results', size_in_bytes: 2048, expired: false, expires_at: '2026-12-30T00:00:00Z' },
            ],
          },
        ],
        ['/actions/runs?', 200, RUNS],
      ],
      calls,
    );
    const env = { GITHUB_TOKEN: GH_TOKEN, JIRA_PROJECT: 'P2P' };
    const deps = { db, env, fetch, remoteUrl: REMOTE, jiraKeysIn: (t: string) => keysIn(env, t) };
    const result = await syncGitHub(deps);
    expect(result.ok).toBe(true);
    expect(calls.every((c) => c.method === 'GET' && c.url.startsWith('https://api.github.com/repos/owner/repo/'))).toBe(
      true,
    );
    expect(calls.every((c) => c.auth === `Bearer ${GH_TOKEN}`)).toBe(true);
    const view = githubView(deps);
    expect(view.state).toBe('connected');
    expect(view.pullRequests[0]).toMatchObject({
      number: 6,
      merged: true,
      reviews: [{ user: 'lead', state: 'APPROVED' }],
      jiraKeys: ['P2P-12'],
    });
    expect(view.ciRuns[0]).toMatchObject({
      id: 101,
      conclusion: 'failure',
      artifacts: [{ name: 'allure-results', expired: false }],
    });
    expect(JSON.stringify(view)).not.toContain(GH_TOKEN);
  });

  it('keeps the earlier data, records a redacted error and never stores the token when a refresh fails', async () => {
    const { db } = openDb(':memory:');
    const calls: Call[] = [];
    const env = { GITHUB_TOKEN: GH_TOKEN };
    const ok = fakeFetch(
      [
        ['/pulls?', 200, PULLS],
        ['/actions/runs?', 200, { workflow_runs: [] }],
        ['/reviews', 200, []],
      ],
      calls,
    );
    await syncGitHub({ db, env, fetch: ok, remoteUrl: REMOTE, jiraKeysIn: () => [] });
    const refused = fakeFetch([['/pulls?', 401, { message: `bad credentials ${GH_TOKEN}` }]], calls);
    const deps = { db, env, fetch: refused, remoteUrl: REMOTE, jiraKeysIn: () => [] };
    const r = await syncGitHub(deps);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/HTTP 401.*refused/);
    const view = githubView(deps);
    expect(view.state).toBe('error');
    expect(view.pullRequests).toHaveLength(1); // the last good data stays, with its own sync time
    const stored = JSON.stringify(db.prepare('SELECT * FROM integration_status').all());
    expect(stored).not.toContain(GH_TOKEN);
  });
});

describe('Jira', () => {
  it('needs JIRA_PROJECT before treating text as a Jira key', () => {
    expect(keysIn({}, 'p2p-12-approve SGN-01')).toEqual([]);
    expect(keysIn({ JIRA_PROJECT: 'p2p' }, 'p2p-12-approve, SGN-01, P2P-12 and P2P-3')).toEqual(['P2P-12', 'P2P-3']);
  });

  it('does nothing without settings', async () => {
    const { db } = openDb(':memory:');
    const calls: Call[] = [];
    const r = await syncJira({ db, env: { JIRA_BASE_URL: 'https://x.atlassian.net' }, fetch: fakeFetch([], calls) }, [
      'P2P-1',
    ]);
    expect(r).toEqual({ ok: false, message: expect.stringMatching(/JIRA_EMAIL, JIRA_API_TOKEN missing/) as string });
    expect(calls).toEqual([]);
  });

  it('reads the project and referenced keys, falls back to /search, drops malformed keys', async () => {
    const { db } = openDb(':memory:');
    const calls: Call[] = [];
    const issue = (key: string, summary: string) => ({
      key,
      fields: {
        summary,
        status: { name: 'In Progress' },
        issuetype: { name: 'Story' },
        priority: { name: 'High' },
        assignee: { displayName: 'Sam' },
        updated: '2026-12-15T10:00:00.000+0000',
        labels: ['p2p'],
        issuelinks: [
          {
            type: { outward: 'is blocked by' },
            outwardIssue: { key: 'P2P-9', fields: { status: { name: 'Open' }, issuetype: { name: 'Bug' } } },
          },
        ],
      },
    });
    const fetch = fakeFetch(
      [
        ['/search/jql', 404, {}],
        [
          `/search?jql=${encodeURIComponent('project = "P2P" ORDER BY updated DESC')}`,
          200,
          { issues: [issue('P2P-12', 'Approve')] },
        ],
        ['/search?jql=key', 200, { issues: [issue('OPS-3', 'Other board')] }],
      ],
      calls,
    );
    const env = {
      JIRA_BASE_URL: 'https://x.atlassian.net/jira/software',
      JIRA_EMAIL: 'qa@example.com',
      JIRA_API_TOKEN: JIRA_TOKEN,
      JIRA_PROJECT: 'P2P',
    };
    const r = await syncJira({ db, env, fetch }, ['P2P-12', 'OPS-3', 'not a key) OR (1=1']);
    expect(r.ok).toBe(true);
    expect(calls.every((c) => c.method === 'GET' && c.url.startsWith('https://x.atlassian.net/rest/api/2/'))).toBe(
      true,
    );
    expect(calls.some((c) => decodeURIComponent(c.url).includes('1=1'))).toBe(false);
    const view = jiraView({ db, env, fetch }, [], null);
    expect(view.state).toBe('connected');
    expect(view.issues.map((i) => [i.key, i.foundBy])).toEqual(
      expect.arrayContaining([
        ['P2P-12', 'project-search'],
        ['OPS-3', 'reference'],
      ]),
    );
    expect(view.issues.find((i) => i.key === 'P2P-12')).toMatchObject({
      url: 'https://x.atlassian.net/browse/P2P-12',
      links: [{ key: 'P2P-9', type: 'is blocked by', issueType: 'Bug' }],
    });
    expect(JSON.stringify(view)).not.toContain(JIRA_TOKEN);
  });
});

describe('requirement headers', () => {
  it('reads the requirement, its document and section from a case file header', () => {
    expect(
      parseRequirementHeader('Requirement: REQ-01 — requirements/REQ-01-pack.md, section "Sign-in, roles"'),
    ).toEqual({
      requirement: 'REQ-01',
      doc: 'requirements/REQ-01-pack.md',
      section: 'Sign-in, roles',
    });
    expect(parseRequirementHeader('Requirement: P2P-12')).toEqual({ requirement: 'P2P-12', doc: null, section: null });
    expect(parseRequirementHeader('Spec: tests/x.spec.ts')).toBeNull();
  });
});
