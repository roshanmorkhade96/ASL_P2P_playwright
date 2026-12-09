// Sends Playwright results to Jira: one comment per story, and moves the card when the verdict is clear.
// Input: reports/jira-results.json written by scripts/traceability-reporter.mjs (one per browser job in CI).
// Usage: node scripts/jira-sync.mjs <folder or file>...   JIRA_DRY_RUN=1 prints instead of calling Jira.
//
// PASS    = every case for the story is Automated and passed in every browser -> JIRA_PASS_STATUS (empty = comment only)
// FAIL    = any case failed or was flaky                                       -> JIRA_FAIL_STATUS (empty = comment only)
// PARTIAL = some cases did not run, or are not automated yet                   -> comment only, card stays put
// A test run never moves a card to Done: only merging its PR does (.github/workflows/jira-pr-status.yml).
// Jira errors never fail the run: they become warnings in the log and the job summary.
import fs from 'node:fs';
import path from 'node:path';
import { jira, jiraConfigured, moveTo } from './jira-api.mjs';

const { GITHUB_STEP_SUMMARY } = process.env;
const onlyByMerge = (s) => (s.trim().toLowerCase() === 'done' ? '' : s.trim());
const PASS_STATUS = onlyByMerge(process.env.JIRA_PASS_STATUS ?? '');
const FAIL_STATUS = onlyByMerge(process.env.JIRA_FAIL_STATUS ?? '');
const DRY_RUN = process.env.JIRA_DRY_RUN === '1';
const RUN_URL = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : 'local run';
const RANK = { passed: 0, skipped: 1, notRun: 2, flaky: 3, failed: 4 };
const ICON = { passed: '✅', failed: '❌', flaky: '⚠️', skipped: '⏭️', notRun: '—' };

function findResultFiles(p) {
  if (fs.statSync(p).isFile()) return [p];
  return fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return findResultFiles(path.join(p, e.name));
    return e.name === 'jira-results.json' ? [path.join(p, e.name)] : [];
  });
}

/** Merge the per-browser files: each case keeps its worst outcome over all browsers. */
function merge(files) {
  const stories = {};
  const projects = new Set();
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    data.projects.forEach((p) => projects.add(p));
    for (const [key, { cases }] of Object.entries(data.requirements)) {
      for (const [id, c] of Object.entries(cases)) {
        stories[key] ??= {};
        stories[key][id] ??= { ...c, outcome: 'passed' };
        if (RANK[c.outcome] > RANK[stories[key][id].outcome]) stories[key][id].outcome = c.outcome;
      }
    }
  }
  return { stories, projects: [...projects] };
}

function verdict(cases) {
  const all = Object.values(cases);
  if (all.some((c) => c.outcome === 'failed' || c.outcome === 'flaky')) return 'FAIL';
  if (all.every((c) => c.status === 'Automated' && c.outcome === 'passed')) return 'PASS';
  return 'PARTIAL';
}

function comment(cases, v, projects) {
  const all = Object.entries(cases);
  const passed = all.filter(([, c]) => c.outcome === 'passed').length;
  const clean = (s) => String(s).replace(/\|/g, '/');
  return [
    `*Automated test run: ${v}* (${passed}/${all.length} cases passed; browsers: ${projects.join(', ') || '—'})`,
    `Run: ${RUN_URL}`,
    v === 'PARTIAL' ? '_Not every case for this story ran and passed as automated, so the card was not moved._' : '',
    '||Case||Title||Case status||Result||',
    ...all.map(([id, c]) => `|${id}|${clean(c.title)}|${c.status}|${ICON[c.outcome]} ${c.outcome}|`),
  ]
    .filter(Boolean)
    .join('\n');
}

const inputs = process.argv.slice(2);
const files = (inputs.length ? inputs : ['reports']).filter((p) => fs.existsSync(p)).flatMap(findResultFiles);
if (!files.length) {
  console.log('jira-sync: no jira-results.json found, nothing to do');
  process.exit(0);
}
if (!DRY_RUN && !jiraConfigured) {
  console.log('::warning::jira-sync: JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN not set, skipping');
  process.exit(0);
}

const { stories, projects } = merge(files);
if (!Object.keys(stories).length) console.log('jira-sync: no case is linked to a Jira key (Requirement: P2P-1)');
const summary = ['## Jira sync', '', '| Story | Verdict | Action |', '|---|---|---|'];
for (const [key, cases] of Object.entries(stories)) {
  // A story none of whose cases ran (e.g. a run of one feature folder for a story of another) is left alone: no comment.
  if (Object.values(cases).every((c) => c.outcome === 'notRun')) {
    console.log(`${key}: none of its cases ran -> skipped`);
    continue;
  }
  const v = verdict(cases);
  const target = v === 'PASS' ? PASS_STATUS : v === 'FAIL' ? FAIL_STATUS : '';
  const body = comment(cases, v, projects);
  let action = 'comment only';
  try {
    if (DRY_RUN) {
      console.log(`\n--- ${key} (${v}) -> ${target || 'no move'}\n${body}`);
      action = `dry run${target ? `, would move to "${target}"` : ''}`;
    } else {
      await jira('POST', `/issue/${key}/comment`, { body });
      if (target) action = `comment, ${await moveTo(key, target)}`;
    }
  } catch (err) {
    action = `error: ${err.message}`;
    console.log(`::warning::jira-sync ${key}: ${err.message}`);
  }
  console.log(`${key}: ${v} -> ${action}`);
  summary.push(`| ${key} | ${v} | ${action.replace(/\|/g, '/')} |`);
}
if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
