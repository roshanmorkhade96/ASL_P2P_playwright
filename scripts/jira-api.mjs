// Shared Jira REST helpers for the jira-* scripts. Needs no npm packages, so CI jobs can run it without `npm ci`.
// Login: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN from the environment (CI secrets) or from .env (local runs).
try {
  process.loadEnvFile(); // .env, never overriding variables that are already set
} catch {
  // no .env (CI): use the environment as it is
}

const { JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
const BASE = (process.env.JIRA_BASE_URL || '').replace(/\/(jira|browse)\b.*$/, '').replace(/\/$/, '');

/** Jira project key for this app's tickets (JIRA_PROJECT). Empty until the project exists: nothing is moved. */
export const PROJECT = (process.env.JIRA_PROJECT || '').toUpperCase();
export const jiraConfigured = Boolean(BASE && JIRA_EMAIL && JIRA_API_TOKEN);

export async function jira(method, url, body) {
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
  const res = await fetch(`${BASE}/rest/api/2${url}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

/** Moves an issue to the status named `target` (case-insensitive). Returns what happened, for logs. */
export async function moveTo(key, target) {
  const issue = await jira('GET', `/issue/${key}?fields=status`);
  if (issue.fields.status.name.toLowerCase() === target.toLowerCase()) return `already "${target}"`;
  const { transitions } = await jira('GET', `/issue/${key}/transitions`);
  const t = transitions.find((x) => x.to.name.toLowerCase() === target.toLowerCase());
  if (!t) return `no transition to "${target}" (available: ${transitions.map((x) => x.to.name).join(', ')})`;
  await jira('POST', `/issue/${key}/transitions`, { transition: { id: t.id } });
  return `moved from "${issue.fields.status.name}" to "${target}"`;
}

/** Jira keys of this project found in free text such as a branch name ("p2p-4-approve-pr") or a PR title. */
export function keysIn(text) {
  if (!PROJECT) return [];
  const found =
    String(text)
      .toUpperCase()
      .match(new RegExp(`\\b${PROJECT}-\\d+\\b`, 'g')) ?? [];
  return [...new Set(found)];
}
