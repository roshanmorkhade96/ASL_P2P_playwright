// Adds labels from test-cases/** to Allure results, so the Allure report can group and filter by them.
// Run after the tests and before `allure generate` (npm run allure:generate does both).
//
// Each test title starts with its case ID ("SGN-01 ..."). For that case the script sets:
//   - severity  from Priority (High -> critical, Medium -> normal, Low -> minor)
//   - epic      the requirement (REQ-01, or the Jira key once Jira is set up)
//   - feature   the case file's folder (auth, approvals, finance, ...)
//   - story     "<ID> — <case title>"
//   - tag       the case ID, its status and its priority
//   - link      to the case in the repository (only when the repository URL is known, e.g. on GitHub Actions)
//
// Usage: node scripts/allure-enrich.mjs [resultsDir]   (default: allure-results)
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog, idOfTitle } from './case-catalog.mjs';

const root = path.resolve(import.meta.dirname, '..');
const resultsDir = path.resolve(root, process.argv[2] ?? 'allure-results');

const SEVERITY = { High: 'critical', Medium: 'normal', Low: 'minor' };

/** Base URL of the repository at this commit, for links to case files; null when unknown. */
function repoBlobUrl() {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_SHA } = process.env;
  if (GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_SHA) {
    return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/${GITHUB_SHA}`;
  }
  return process.env.ALLURE_REPO_BLOB_URL ?? null;
}

if (!fs.existsSync(resultsDir)) {
  console.log(`allure-enrich: no ${path.relative(root, resultsDir)} folder; run the tests first.`);
  process.exit(0);
}

// Keep the trend charts: carry the previous report's history into the new results.
const previousHistory = path.join(root, 'allure-report', 'history');
if (fs.existsSync(previousHistory)) {
  fs.cpSync(previousHistory, path.join(resultsDir, 'history'), { recursive: true });
}

const { byId } = loadCatalog(root);
const blobUrl = repoBlobUrl();
let enriched = 0;
let unmatched = 0;

for (const name of fs.readdirSync(resultsDir)) {
  if (!name.endsWith('-result.json')) continue;
  const file = path.join(resultsDir, name);
  const result = JSON.parse(fs.readFileSync(file, 'utf8'));
  const id = idOfTitle(result.name ?? '');
  const c = id && byId.get(id);
  if (!c) {
    unmatched++;
    continue;
  }

  const set = (labelName, value) => {
    if (!value) return;
    result.labels = (result.labels ?? []).filter((l) => l.name !== labelName);
    result.labels.push({ name: labelName, value });
  };
  const add = (labelName, value) => {
    if (!value) return;
    result.labels = result.labels ?? [];
    if (!result.labels.some((l) => l.name === labelName && l.value === value)) {
      result.labels.push({ name: labelName, value });
    }
  };

  set('severity', SEVERITY[c.priority]);
  set('epic', c.requirement);
  set('feature', c.file.split('/')[1]);
  set('story', `${c.id} — ${c.title}`);
  add('tag', c.id);
  add('tag', c.status);
  if (c.priority) add('tag', `${c.priority} priority`);

  if (blobUrl) {
    result.links = (result.links ?? []).filter((l) => l.name !== c.id);
    result.links.push({ name: c.id, type: 'tms', url: `${blobUrl}/${c.file}#L${c.line}` });
  }

  fs.writeFileSync(file, JSON.stringify(result));
  enriched++;
}

console.log(`allure-enrich: labelled ${enriched} result(s) from test-cases/**; ${unmatched} without a known case ID.`);
