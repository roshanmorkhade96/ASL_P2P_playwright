// Updates the execution tracker in Google Sheets after a run.
//
// It writes three tabs and leaves every other tab alone (for example the imported test plan):
//   Dashboard     latest run, per-browser results, automation coverage and case counts (rewritten each run)
//   Run history   one row appended per run, for trends
//   Case status   every case with its status and latest result per browser (rewritten each run)
// Missing tabs are created on the first run.
//
// Settings (repository secrets in CI, .env locally):
//   GOOGLE_SHEET_ID               the spreadsheet ID (the long part of its URL between /d/ and /edit)
//   GOOGLE_SERVICE_ACCOUNT_JSON   the service account key, as JSON or base64 of the JSON. Share the spreadsheet
//                                 with the service account's e-mail (client_email) as an Editor.
//
//   node scripts/sheets-sync.mjs             update the sheet (skips with a notice when not configured)
//   node scripts/sheets-sync.mjs --dry-run   print what would be written
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleAuth } from 'google-auth-library';
import { root, readResults, countResults, caseStats, runInfo, formatIst } from './run-summary.mjs';

dotenv.config({ path: path.join(root, '.env'), quiet: true });

const dryRun = process.argv.includes('--dry-run');
const sheetId = (process.env.GOOGLE_SHEET_ID ?? '').trim();
const keyRaw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '').trim();
if ((!sheetId || !keyRaw) && !dryRun) {
  console.log(
    'sheets-sync: GOOGLE_SHEET_ID or GOOGLE_SERVICE_ACCOUNT_JSON is not set; skipping the Google Sheets update.',
  );
  process.exit(0);
}

const TABS = { dashboard: 'Dashboard', history: 'Run history', cases: 'Case status' };

// ---------- data ----------
const results = readResults();
const run = runInfo();
const totals = countResults(results);
const stats = caseStats();
const projects = [...new Set(results.map((r) => r.project))].sort((a, b) => a.localeCompare(b));
const when = formatIst(run.when);
const problems = totals.failed + totals.broken;
const verdict = !results.length ? 'NO RESULTS' : problems ? 'FAILED' : 'PASSED';
const minutes = Math.round(totals.durationMs / 6000) / 10;
const link = (url, text) => (url ? `=HYPERLINK("${url}","${text}")` : '');

// Latest result per case and browser (a case with several tests: any failure wins).
const RANK = { failed: 4, broken: 3, skipped: 2, unknown: 1, passed: 0 };
const caseResult = new Map(); // id -> project -> { status, message }
for (const r of results) {
  if (!r.caseId) continue;
  const perProject = caseResult.get(r.caseId) ?? new Map();
  const prev = perProject.get(r.project);
  if (!prev || (RANK[r.status] ?? 1) > (RANK[prev.status] ?? 1)) {
    perProject.set(r.project, { status: r.status, message: r.message });
  }
  caseResult.set(r.caseId, perProject);
}

// ---------- tab contents ----------
const dashboard = [
  ['ASL Procure-to-Payment: test execution tracker'],
  [`Updated ${when} by the daily regression. Rewritten on every run; do not edit this tab.`],
  [],
  ['Latest run', ''],
  ['Result', verdict],
  ['When', when],
  ['Trigger', run.trigger],
  ['Tests run', totals.total],
  ['Passed', totals.passed],
  ['Failed', totals.failed],
  ['Broken', totals.broken],
  ['Skipped', totals.skipped],
  ['Flaky (passed on retry)', totals.flaky],
  ['Duration (min)', minutes],
  ['Site', run.baseUrl],
  ['Run and Allure report', link(run.runUrl, 'Open run')],
  [],
  ['By browser', 'Tests', 'Passed', 'Failed', 'Broken', 'Skipped', 'Pass rate'],
  ...projects.map((p) => {
    const c = countResults(results.filter((r) => r.project === p));
    return [
      p,
      c.total,
      c.passed,
      c.failed,
      c.broken,
      c.skipped,
      c.total ? `${Math.round((c.passed / c.total) * 100)}%` : '—',
    ];
  }),
  [],
  ['Test cases', 'Count'],
  ['Total cases (excluding Deprecated)', stats.live],
  ['Automated', stats.automated],
  ['Approved, awaiting automation', stats.approvedPending],
  ['Draft (awaiting review)', stats.draft],
  ['Needs update', stats.needsUpdate],
  ['Deprecated', stats.deprecated],
  ['Automation coverage', `${stats.coveragePct}%`],
  [],
  ['By priority', 'Cases', 'Automated', 'Awaiting automation', 'Draft'],
  ...['High', 'Medium', 'Low'].map((p) => {
    const list = stats.cases.filter((c) => c.priority === p && c.status !== 'Deprecated');
    const n = (s) => list.filter((c) => c.status === s).length;
    return [p, list.length, n('Automated'), n('Approved'), n('Draft')];
  }),
  [],
  ['By feature', 'Cases', 'Automated', 'Awaiting automation', 'Draft'],
  ...[...new Set(stats.cases.map((c) => c.file.split('/')[1]))]
    .sort((a, b) => a.localeCompare(b))
    .map((f) => {
      const list = stats.cases.filter((c) => c.file.split('/')[1] === f && c.status !== 'Deprecated');
      const n = (s) => list.filter((c) => c.status === s).length;
      return [f, list.length, n('Automated'), n('Approved'), n('Draft')];
    }),
];

const historyHeader = [
  'Date (IST)',
  'Trigger',
  'Result',
  'Tests',
  'Passed',
  'Failed',
  'Broken',
  'Skipped',
  'Flaky',
  'Duration (min)',
  'Browsers',
  'Automated cases',
  'Awaiting automation',
  'Draft',
  'Coverage %',
  'Commit',
  'Run',
];
const historyRow = [
  when,
  run.trigger,
  verdict,
  totals.total,
  totals.passed,
  totals.failed,
  totals.broken,
  totals.skipped,
  totals.flaky,
  minutes,
  projects.join(', '),
  stats.automated,
  stats.approvedPending,
  stats.draft,
  stats.coveragePct,
  run.commit,
  link(run.runUrl, 'Open run'),
];

const browserCols = projects.length ? projects : ['chromium', 'firefox', 'webkit'];
const casesHeader = [
  'Case ID',
  'Feature',
  'Title',
  'Priority',
  'Status',
  'Requirement',
  'Automated in',
  ...browserCols.map((p) => `Last result: ${p}`),
  'Last run (IST)',
  'Last error',
];
const casesRows = [...stats.cases]
  .sort((a, b) => a.file.localeCompare(b.file) || a.id.localeCompare(b.id, undefined, { numeric: true }))
  .map((c) => {
    const perProject = caseResult.get(c.id);
    const cells = browserCols.map((p) => {
      const r = perProject?.get(p);
      if (r) return r.status;
      return c.status === 'Automated' ? 'not run' : '—';
    });
    const error = perProject ? [...perProject.values()].find((r) => r.message && r.status !== 'passed')?.message : '';
    return [
      c.id,
      c.file.split('/')[1],
      c.title,
      c.priority ?? '',
      c.status ?? '',
      c.requirement ?? '',
      c.automatedIn ?? '',
      ...cells,
      perProject ? when : '',
      error ?? '',
    ];
  });

if (dryRun) {
  const show = (title, rows) => console.log(`\n== ${title} ==\n${rows.map((r) => r.join(' | ')).join('\n')}`);
  show(TABS.dashboard, dashboard);
  show(`${TABS.history} (appended row)`, [historyHeader, historyRow]);
  show(`${TABS.cases} (first 15 of ${casesRows.length})`, [casesHeader, ...casesRows.slice(0, 15)]);
  process.exit(0);
}

// ---------- Google Sheets API ----------
let credentials;
try {
  credentials = JSON.parse(keyRaw.startsWith('{') ? keyRaw : Buffer.from(keyRaw, 'base64').toString('utf8'));
} catch {
  console.error('sheets-sync: GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON (or base64 of JSON).');
  process.exit(1);
}
const auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const client = await auth.getClient();
const api = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;

async function call(method, url, body) {
  try {
    const res = await client.request({ url, method, data: body });
    return res.data;
  } catch (err) {
    const status = err.response?.status;
    if (status === 403 || status === 404) {
      console.error(
        `sheets-sync: Google answered ${status}. Check GOOGLE_SHEET_ID, and share the spreadsheet with ` +
          `${credentials.client_email} as an Editor.`,
      );
    } else {
      console.error(`sheets-sync: ${err.message}`);
    }
    process.exit(1);
  }
}
const range = (tab, a1 = '') => encodeURIComponent(`'${tab}'${a1 ? `!${a1}` : ''}`);

// Create missing tabs, with a bold, frozen header where it helps.
const meta = await call('GET', `${api}?fields=sheets.properties`);
const existing = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
const missing = Object.values(TABS).filter((t) => !existing.has(t));
if (missing.length) {
  const added = await call('POST', `${api}:batchUpdate`, {
    requests: missing.map((title) => ({
      addSheet: { properties: { title, gridProperties: { frozenRowCount: title === TABS.dashboard ? 0 : 1 } } },
    })),
  });
  for (const reply of added.replies) existing.set(reply.addSheet.properties.title, reply.addSheet.properties.sheetId);

  const format = [];
  for (const title of missing) {
    if (title === TABS.dashboard) continue;
    format.push({
      repeatCell: {
        range: { sheetId: existing.get(title), startRowIndex: 0, endRowIndex: 1 },
        cell: {
          userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.9, green: 0.93, blue: 0.97 } },
        },
        fields: 'userEnteredFormat(textFormat,backgroundColor)',
      },
    });
  }
  if (missing.includes(TABS.cases)) {
    const id = existing.get(TABS.cases);
    const colour = (text, red, green, blue) => ({
      addConditionalFormatRule: {
        index: 0,
        rule: {
          ranges: [{ sheetId: id, startRowIndex: 1, startColumnIndex: 7, endColumnIndex: 7 + browserCols.length }],
          booleanRule: {
            condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: text }] },
            format: { backgroundColor: { red, green, blue } },
          },
        },
      },
    });
    format.push(
      colour('passed', 0.85, 0.94, 0.86),
      colour('failed', 0.98, 0.83, 0.83),
      colour('broken', 0.99, 0.9, 0.8),
    );
  }
  if (format.length) await call('POST', `${api}:batchUpdate`, { requests: format });
}

// Dashboard and Case status: replace the contents.
for (const [tab, rows] of [
  [TABS.dashboard, dashboard],
  [TABS.cases, [casesHeader, ...casesRows]],
]) {
  await call('POST', `${api}/values/${range(tab)}:clear`, {});
  await call('PUT', `${api}/values/${range(tab, 'A1')}?valueInputOption=USER_ENTERED`, { values: rows });
}

// Run history: add the header once, then append this run.
const head = await call('GET', `${api}/values/${range(TABS.history, 'A1:A1')}`);
if (!head.values?.length) {
  await call('PUT', `${api}/values/${range(TABS.history, 'A1')}?valueInputOption=USER_ENTERED`, {
    values: [historyHeader],
  });
}
if (results.length) {
  await call(
    'POST',
    `${api}/values/${range(TABS.history, 'A1')}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      values: [historyRow],
    },
  );
}

console.log(
  `sheets-sync: updated "${TABS.dashboard}", "${TABS.cases}" (${casesRows.length} cases)` +
    `${results.length ? ` and added a "${TABS.history}" row` : ''} in https://docs.google.com/spreadsheets/d/${sheetId}`,
);
