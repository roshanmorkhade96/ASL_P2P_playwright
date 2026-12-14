// One run's results, read from Allure results and test-cases/**. Shared by notify-teams.mjs and sheets-sync.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog, idOfTitle } from './case-catalog.mjs';

export const root = path.resolve(import.meta.dirname, '..');

/** Final status per test and browser. With retries, a test that passed on a later attempt counts as passed (flaky). */
export function readResults(resultsDir = path.join(root, 'allure-results')) {
  const byKey = new Map();
  if (!fs.existsSync(resultsDir)) return [];
  for (const name of fs.readdirSync(resultsDir)) {
    if (!name.endsWith('-result.json')) continue;
    const r = JSON.parse(fs.readFileSync(path.join(resultsDir, name), 'utf8'));
    const project = r.parameters?.find((p) => p.name === 'Project')?.value ?? 'default';
    const key = `${r.historyId ?? r.fullName ?? r.name}|${project}`;
    const entry = {
      name: r.name,
      caseId: idOfTitle(r.name ?? ''),
      project,
      status: r.status ?? 'unknown',
      message: (r.statusDetails?.message ?? '').split('\n')[0].slice(0, 300),
      start: r.start ?? 0,
      stop: r.stop ?? 0,
      attempts: 1,
    };
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, entry);
      continue;
    }
    // Keep the latest attempt; remember it took more than one.
    const latest = entry.start >= prev.start ? entry : prev;
    latest.attempts = prev.attempts + 1;
    byKey.set(key, latest);
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.project.localeCompare(b.project));
}

/** Counts for a list of results. */
export function countResults(results) {
  const c = { total: results.length, passed: 0, failed: 0, broken: 0, skipped: 0, flaky: 0, durationMs: 0 };
  let first = Infinity;
  let last = 0;
  for (const r of results) {
    if (r.status === 'passed') c.passed++;
    else if (r.status === 'failed') c.failed++;
    else if (r.status === 'broken') c.broken++;
    else c.skipped++;
    if (r.status === 'passed' && r.attempts > 1) c.flaky++;
    if (r.start) first = Math.min(first, r.start);
    if (r.stop) last = Math.max(last, r.stop);
  }
  c.durationMs = last > first ? last - first : 0;
  return c;
}

/** Case counts from test-cases/** (the source of truth). */
export function caseStats() {
  const { byId } = loadCatalog(root);
  const cases = [...byId.values()];
  const by = (status) => cases.filter((c) => c.status === status).length;
  const automated = by('Automated');
  const approved = by('Approved');
  const live = cases.filter((c) => c.status !== 'Deprecated').length;
  return {
    cases,
    total: cases.length,
    live,
    automated,
    approvedPending: approved, // approved but not automated yet
    draft: by('Draft'),
    needsUpdate: by('Needs-update'),
    deprecated: by('Deprecated'),
    coveragePct: live ? Math.round((automated / live) * 1000) / 10 : 0,
  };
}

/** Facts about the CI run (empty values locally). */
export function runInfo() {
  const e = process.env;
  const runUrl =
    e.RUN_URL ||
    (e.GITHUB_SERVER_URL && e.GITHUB_REPOSITORY && e.GITHUB_RUN_ID
      ? `${e.GITHUB_SERVER_URL}/${e.GITHUB_REPOSITORY}/actions/runs/${e.GITHUB_RUN_ID}`
      : '');
  const trigger = { schedule: 'Morning schedule', push: 'Merge to main', workflow_dispatch: 'Manual' }[
    e.GITHUB_EVENT_NAME
  ];
  return {
    runUrl,
    trigger: trigger ?? (e.GITHUB_EVENT_NAME || 'Local'),
    commit: (e.GITHUB_SHA ?? '').slice(0, 7),
    baseUrl: e.BASE_URL || 'https://p2p.dnt.publicvm.com',
    when: new Date(),
  };
}

/** "14 Dec 2026, 09:12 IST" */
export function formatIst(date) {
  const s = date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
  return `${s} IST`;
}
