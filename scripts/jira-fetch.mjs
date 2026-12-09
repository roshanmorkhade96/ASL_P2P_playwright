// Reads Jira tickets for the agentic workflow, with the JIRA_* login from .env (or CI secrets).
//   node scripts/jira-fetch.mjs P2P-2     -> writes requirements/P2P-2-<slug>.md (snapshot used by /new-requirement)
//   node scripts/jira-fetch.mjs --pending -> lists tickets labelled "automate" that have no snapshot yet
// Read-only: it never changes Jira.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const { JIRA_BASE_URL = '', JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
const PROJECT = (process.env.JIRA_PROJECT || '').toUpperCase();
const LABEL = process.env.JIRA_AUTOMATE_LABEL || 'automate';
const BASE = JIRA_BASE_URL.replace(/\/(jira|browse)\b.*$/, '').replace(/\/$/, '');
const REQ_DIR = 'requirements';

if (!(BASE && JIRA_EMAIL && JIRA_API_TOKEN && PROJECT)) {
  console.error('Set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN and JIRA_PROJECT in .env (run npm run jira:check).');
  process.exit(1);
}

async function get(url) {
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
  const res = await fetch(`${BASE}/rest/api/2${url}`, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function search(jql, fields) {
  const q = `jql=${encodeURIComponent(jql)}&maxResults=50&fields=${fields}`;
  try {
    return await get(`/search/jql?${q}`);
  } catch {
    return get(`/search?${q}`);
  }
}

const snapshotFor = (key) => fs.readdirSync(REQ_DIR).find((f) => f.startsWith(`${key}-`) && f.endsWith('.md'));
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);

async function pending() {
  const jql = `project = ${PROJECT} AND labels = "${LABEL}" AND statusCategory != Done ORDER BY created ASC`;
  const { issues = [] } = await search(jql, 'summary,status');
  const todo = issues.filter((i) => !snapshotFor(i.key));
  if (!todo.length) {
    console.log(`No new ${PROJECT} tickets labelled "${LABEL}" without a snapshot in ${REQ_DIR}/.`);
    return;
  }
  console.log(`Tickets labelled "${LABEL}" not picked up yet (run /new-requirement <KEY> for each):`);
  for (const i of todo) console.log(`  ${i.key.padEnd(8)} ${i.fields.status.name.padEnd(12)} ${i.fields.summary}`);
}

async function snapshot(key) {
  const fields = 'summary,description,status,issuetype,labels,priority,subtasks,issuelinks,created,updated';
  const i = await get(`/issue/${key}?fields=${fields}`);
  const f = i.fields;
  const links = (f.issuelinks ?? [])
    .map((l) => l.outwardIssue ?? l.inwardIssue)
    .filter(Boolean)
    .map((x) => `- ${x.key}: ${x.fields?.summary ?? ''}`);
  const subtasks = (f.subtasks ?? []).map((s) => `- ${s.key}: ${s.fields?.summary ?? ''}`);
  const out = [
    `# ${key} — ${f.summary}`,
    '',
    `- **Source:** Jira ${BASE}/browse/${key}`,
    `- **Snapshot taken:** ${new Date().toISOString().slice(0, 10)}`,
    `- **Type / status / priority:** ${f.issuetype?.name ?? '—'} / ${f.status?.name ?? '—'} / ${f.priority?.name ?? '—'}`,
    `- **Labels:** ${(f.labels ?? []).join(', ') || '—'}`,
    `- **Jira last updated:** ${f.updated ?? '—'}`,
    '',
    '## Description (as written in Jira)',
    '',
    f.description?.trim() || '_No description in Jira._',
    '',
    ...(subtasks.length ? ['## Sub-tasks', '', ...subtasks, ''] : []),
    ...(links.length ? ['## Linked issues', '', ...links, ''] : []),
  ];
  const file = path.join(REQ_DIR, snapshotFor(key) ?? `${key}-${slug(f.summary)}.md`);
  const existed = fs.existsSync(file);
  fs.writeFileSync(file, out.join('\n'));
  console.log(`${existed ? 'Updated' : 'Created'} ${file.split(path.sep).join('/')}`);
  if (!f.description?.trim()) console.log('Warning: the ticket has no description; add acceptance criteria in Jira.');
}

const arg = process.argv[2] ?? '';
try {
  if (arg === '--pending') await pending();
  else if (/^[A-Z][A-Z0-9]+-\d+$/.test(arg)) await snapshot(arg);
  else {
    console.error('Usage: node scripts/jira-fetch.mjs <KEY> | --pending');
    process.exit(2);
  }
} catch (err) {
  console.error(`jira-fetch: ${err.message}`);
  process.exit(1);
}
