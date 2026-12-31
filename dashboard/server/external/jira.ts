// Jira: issues of JIRA_PROJECT and issues named in the repository, read over REST with the same settings as the
// jira-* scripts (JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN). Only GET requests; credentials stay in this process.
// A Jira key is recognised only with JIRA_PROJECT set: without it "P2P-12" cannot be told apart from a case ID.
import type { IntegrationState, JiraIssueInfo, JiraReference, JiraView } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { integrationRow, jiraBase, recordIntegrationResult, redact } from '../integrations.ts';

export interface JiraDeps {
  db: Db;
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
}

export const JIRA_KEY = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/;
const FIELDS = 'summary,status,issuetype,priority,assignee,updated,labels,issuelinks,parent';
const PROJECT_LIMIT = 100;

export const jiraProject = (env: NodeJS.ProcessEnv): string | null => {
  const p = env.JIRA_PROJECT?.trim().toUpperCase() ?? '';
  return /^[A-Z][A-Z0-9]{0,9}$/.test(p) ? p : null;
};

export function jiraConfigured(env: NodeJS.ProcessEnv): { configured: boolean; reason: string | null } {
  const missing = ['JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN'].filter((n) => !env[n]?.trim());
  return missing.length
    ? { configured: false, reason: `Jira is not set up: ${missing.join(', ')} missing in .env.` }
    : { configured: true, reason: null };
}

/** Keys of JIRA_PROJECT in free text ("p2p-12-approve", "P2P-12: ..."); none without JIRA_PROJECT. */
export function keysIn(env: NodeJS.ProcessEnv, text: string): string[] {
  const project = jiraProject(env);
  if (!project) return [];
  return [...new Set(text.toUpperCase().match(new RegExp(`\\b${project}-\\d+\\b`, 'g')) ?? [])];
}

interface JiraApiIssue {
  key: string;
  fields: {
    summary?: string;
    status?: { name?: string };
    issuetype?: { name?: string };
    priority?: { name?: string } | null;
    assignee?: { displayName?: string } | null;
    updated?: string;
    labels?: string[];
    parent?: { key?: string } | null;
    issuelinks?: {
      type?: { inward?: string; outward?: string; name?: string };
      inwardIssue?: { key: string; fields?: { status?: { name?: string }; issuetype?: { name?: string } } };
      outwardIssue?: { key: string; fields?: { status?: { name?: string }; issuetype?: { name?: string } } };
    }[];
  };
}

async function search(deps: JiraDeps, jql: string, max: number): Promise<JiraApiIssue[]> {
  const base = jiraBase(deps.env);
  const auth = Buffer.from(`${deps.env.JIRA_EMAIL?.trim()}:${deps.env.JIRA_API_TOKEN?.trim()}`).toString('base64');
  const q = `jql=${encodeURIComponent(jql)}&maxResults=${max}&fields=${FIELDS}`;
  const call = (path: string) =>
    deps.fetch(`${base}/rest/api/2${path}?${q}`, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  // Jira Cloud's current search endpoint first; older servers only have /search (same as scripts/jira-fetch.mjs).
  let res = await call('/search/jql');
  if (res.status === 404 || res.status === 405) res = await call('/search');
  if (!res.ok)
    throw new Error(
      `Jira answered HTTP ${res.status} to a search${res.status === 401 ? ': the email or API token was refused' : res.status === 400 ? ' (unknown project or key?)' : ''}`,
    );
  return ((await res.json()) as { issues?: JiraApiIssue[] }).issues ?? [];
}

/**
 * One issue's summary and description as plain text, for Requirement Studio (GET only). Throws a message that is safe
 * to show: never the URL with credentials or the response body.
 */
export async function fetchIssueText(
  deps: Pick<JiraDeps, 'env' | 'fetch'>,
  key: string,
): Promise<{ key: string; summary: string; text: string; url: string }> {
  const cfg = jiraConfigured(deps.env);
  if (!cfg.configured) throw new Error(cfg.reason ?? 'Jira is not set up');
  if (!JIRA_KEY.test(key)) throw new Error('invalid Jira key');
  const base = jiraBase(deps.env);
  const auth = Buffer.from(`${deps.env.JIRA_EMAIL?.trim()}:${deps.env.JIRA_API_TOKEN?.trim()}`).toString('base64');
  const res = await deps.fetch(`${base}/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,description`, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok)
    throw new Error(
      `Jira answered HTTP ${res.status} for ${key}${res.status === 404 ? ': no such issue, or no access' : res.status === 401 ? ': the email or API token was refused' : ''}`,
    );
  const body = (await res.json()) as { key?: string; fields?: { summary?: string; description?: unknown } };
  const summary = body.fields?.summary ?? '';
  const d = body.fields?.description;
  // API v2 returns description as wiki text (a string); anything else is not guessed at.
  const description = typeof d === 'string' ? d : '';
  return {
    key: body.key ?? key,
    summary,
    text: [summary, description].filter(Boolean).join('\n\n'),
    url: `${base}/browse/${body.key ?? key}`,
  };
}

const toInfo = (base: string, i: JiraApiIssue, foundBy: JiraIssueInfo['foundBy'], now: string): JiraIssueInfo => ({
  key: i.key,
  summary: i.fields.summary ?? null,
  type: i.fields.issuetype?.name ?? null,
  status: i.fields.status?.name ?? null,
  priority: i.fields.priority?.name ?? null,
  assignee: i.fields.assignee?.displayName ?? null,
  url: `${base}/browse/${i.key}`,
  updatedAt: i.fields.updated ? new Date(i.fields.updated).toISOString() : null,
  labels: i.fields.labels ?? [],
  parentKey: i.fields.parent?.key ?? null,
  links: (i.fields.issuelinks ?? []).flatMap((l) => {
    const other = l.outwardIssue ?? l.inwardIssue;
    if (!other) return [];
    const outward = !!l.outwardIssue;
    return [
      {
        key: other.key,
        type: (outward ? l.type?.outward : l.type?.inward) ?? l.type?.name ?? 'relates to',
        direction: outward ? ('outward' as const) : ('inward' as const),
        status: other.fields?.status?.name ?? null,
        issueType: other.fields?.issuetype?.name ?? null,
      },
    ];
  }),
  foundBy,
  syncedAt: now,
});

/** Read the project's recent issues and every referenced key; store them only when the requests worked. */
export async function syncJira(deps: JiraDeps, referenced: string[]): Promise<{ ok: boolean; message: string }> {
  const cfg = jiraConfigured(deps.env);
  if (!cfg.configured) return { ok: false, message: cfg.reason ?? 'Jira is not set up' };
  const base = jiraBase(deps.env);
  const project = jiraProject(deps.env);
  const keys = [...new Set(referenced.filter((k) => JIRA_KEY.test(k)))].slice(0, 200);
  if (!project && !keys.length)
    return {
      ok: false,
      message: 'Nothing to read: set JIRA_PROJECT (the board key), or reference a Jira key from a workflow.',
    };
  try {
    const now = new Date().toISOString();
    const found = new Map<string, JiraIssueInfo>();
    if (project)
      for (const i of await search(deps, `project = "${project}" ORDER BY updated DESC`, PROJECT_LIMIT))
        found.set(i.key, toInfo(base, i, 'project-search', now));
    const missing = keys.filter((k) => !found.has(k));
    for (let i = 0; i < missing.length; i += 50) {
      const chunk = missing.slice(i, i + 50);
      for (const issue of await search(deps, `key in (${chunk.join(',')})`, chunk.length))
        found.set(issue.key, toInfo(base, issue, 'reference', now));
    }
    const db = deps.db;
    db.exec('BEGIN');
    try {
      const up = db.prepare(
        `INSERT INTO jira_issue (issue_key, project_key, summary, issue_type, status, priority, assignee, url, updated_at,
           synced_at, labels_json, links_json, parent_key, found_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (issue_key) DO UPDATE SET project_key = excluded.project_key, summary = excluded.summary,
           issue_type = excluded.issue_type, status = excluded.status, priority = excluded.priority,
           assignee = excluded.assignee, url = excluded.url, updated_at = excluded.updated_at,
           synced_at = excluded.synced_at, labels_json = excluded.labels_json, links_json = excluded.links_json,
           parent_key = excluded.parent_key, found_by = excluded.found_by`,
      );
      for (const i of found.values())
        up.run(
          i.key,
          i.key.split('-')[0],
          i.summary,
          i.type,
          i.status,
          i.priority,
          i.assignee,
          i.url,
          i.updatedAt,
          now,
          JSON.stringify(i.labels),
          JSON.stringify(i.links),
          i.parentKey,
          i.foundBy,
        );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const notFound = keys.filter((k) => !found.has(k));
    const message = `Read ${found.size} issue(s)${notFound.length ? `; not found or not visible: ${notFound.join(', ')}` : ''}`;
    recordIntegrationResult(deps.db, 'jira', true, message);
    return { ok: true, message };
  } catch (err) {
    const message = redact((err as Error).message.split('\n')[0].slice(0, 300), deps.env);
    recordIntegrationResult(deps.db, 'jira', false, message);
    return { ok: false, message };
  }
}

export function jiraIssues(db: Db): Map<string, JiraIssueInfo> {
  const rows = db.prepare('SELECT * FROM jira_issue ORDER BY updated_at DESC').all() as Record<string, string | null>[];
  const json = <T>(v: string | null, fallback: T): T => {
    try {
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  return new Map(
    rows.map((r) => [
      String(r.issue_key),
      {
        key: String(r.issue_key),
        summary: r.summary,
        type: r.issue_type,
        status: r.status,
        priority: r.priority,
        assignee: r.assignee,
        url: r.url,
        updatedAt: r.updated_at,
        labels: json<string[]>(r.labels_json, []),
        parentKey: r.parent_key,
        links: json<JiraIssueInfo['links']>(r.links_json, []),
        foundBy: r.found_by === 'reference' ? 'reference' : 'project-search',
        syncedAt: String(r.synced_at),
      },
    ]),
  );
}

export function jiraView(deps: JiraDeps, references: JiraReference[], referenceNote: string | null): JiraView {
  const cfg = jiraConfigured(deps.env);
  const row = integrationRow(deps.db, 'jira');
  let state: IntegrationState = 'not-configured';
  if (cfg.configured)
    state = row.lastResult === 'ok' ? 'connected' : row.lastResult === 'error' ? 'error' : 'configured';
  const synced = deps.db.prepare('SELECT MAX(synced_at) AS at FROM jira_issue').get() as { at: string | null };
  return {
    state,
    configured: cfg.configured,
    reason: cfg.reason ?? (row.lastResult === 'error' ? row.lastError : null),
    syncedAt: synced.at,
    lastAttemptAt: row.lastCheckedAt,
    baseUrl: jiraBase(deps.env) || null,
    project: jiraProject(deps.env),
    issues: [...jiraIssues(deps.db).values()],
    references,
    referenceNote,
  };
}
