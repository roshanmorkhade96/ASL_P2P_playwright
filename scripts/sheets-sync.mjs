// Updates the execution tracker in Google Sheets after a run.
//
// Tabs it owns (every other tab, e.g. the imported test plan, is left alone; missing ones are created):
//   Dashboard     KPI tiles, trend sparklines, failed tests, coverage tables and five charts (rebuilt each run)
//   Run history   one row appended per run, banded, result coloured
//   Case status   every case with status and latest result per browser, coloured, with filters (rewritten each run)
//   Chart data    hidden; the small tables the charts read (rewritten each run)
// Charts are created once and then only re-pointed at their data, so moving or resizing a chart is kept.
// A chart is found by its title: renaming one makes the next run add a new copy.
//
// Settings (repository secrets / variables in CI, .env locally):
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

const TABS = { dashboard: 'Dashboard', history: 'Run history', cases: 'Case status', data: 'Chart data' };

// ---------- colours (dataviz reference palette; categorical order and status steps validated) ----------
const C = {
  text: '#191919',
  textMuted: '#666666',
  surface: '#ffffff',
  panel: '#f5f7fa',
  rule: '#dfe3e8',
  header: '#e8f0fb',
  headerText: '#0f4a96',
  // Case states: categorical slots 1-4, the same entity colour in every chart.
  automated: '#257de0',
  awaiting: '#f47230',
  draft: '#00b894',
  needsUpdate: '#f2a600',
  // Run results: reserved status colours, always shown with their label.
  good: '#0aac23',
  critical: '#dc3c3d',
  serious: '#f18a59',
  neutral: '#9c9c9c',
  // Cell tints (backgrounds behind dark text) for the same meanings.
  goodTint: '#dcf3e0',
  goodText: '#006c10',
  criticalTint: '#fbdcdc',
  criticalText: '#a51d1e',
  seriousTint: '#fde6da',
  seriousText: '#9a3b12',
  blueTint: '#dcebfc',
  blueText: '#0f4a96',
  aquaTint: '#d6f4ed',
  aquaText: '#00684f',
  yellowTint: '#fdf0cf',
  yellowText: '#7a5300',
  greyTint: '#efefef',
};
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
};
const colorStyle = (hex) => ({ rgbColor: rgb(hex) });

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
const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const feature = (c) => c.file.split('/')[1];
const blobBase =
  process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/blob/main`
    : '';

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

const liveCases = stats.cases.filter((c) => c.status !== 'Deprecated');
const countBy = (list, status) => list.filter((c) => c.status === status).length;
const features = [...new Set(liveCases.map(feature))].sort((a, b) => a.localeCompare(b));
const featureRows = features.map((f) => {
  const list = liveCases.filter((c) => feature(c) === f);
  return [f, countBy(list, 'Automated'), countBy(list, 'Approved'), countBy(list, 'Draft')];
});
const priorityRows = ['High', 'Medium', 'Low'].map((p) => {
  const list = liveCases.filter((c) => c.priority === p);
  const automated = countBy(list, 'Automated');
  return [
    p,
    list.length,
    automated,
    countBy(list, 'Approved'),
    countBy(list, 'Draft'),
    `${pct(automated, list.length)}%`,
  ];
});
const statusRows = [
  ['Automated', stats.automated],
  ['Awaiting automation', stats.approvedPending],
  ['Draft', stats.draft],
  ['Needs update', stats.needsUpdate],
];
const browserRows = projects.map((p) => {
  const c = countResults(results.filter((r) => r.project === p));
  return [p, c.passed, c.failed, c.broken, c.skipped];
});
const failures = results.filter((r) => r.status === 'failed' || r.status === 'broken');

// ---------- Run history row ----------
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

// ---------- Case status rows ----------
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
    const cells = browserCols.map((p) => perProject?.get(p)?.status ?? (c.status === 'Automated' ? 'not run' : '—'));
    const error = perProject ? [...perProject.values()].find((r) => r.message && r.status !== 'passed')?.message : '';
    return [
      blobBase ? link(`${blobBase}/${c.file}#L${c.line}`, c.id) : c.id,
      feature(c),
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
  show('KPI', [
    ['Result', verdict],
    ['Tests passed', `${totals.passed} / ${totals.total}`],
    ['Coverage', `${stats.coveragePct}%`],
    ['Awaiting automation', stats.approvedPending],
  ]);
  show('Cases by status', statusRows);
  show('Automation by feature', [['Feature', 'Automated', 'Awaiting', 'Draft'], ...featureRows]);
  show('Coverage by priority', priorityRows);
  show('Results by browser', [['Browser', 'Passed', 'Failed', 'Broken', 'Skipped'], ...browserRows]);
  show('Failed tests', failures.length ? failures.map((f) => [f.name, f.project, f.message]) : [['none']]);
  show(`${TABS.history} (appended row)`, [historyHeader, historyRow]);
  show(`${TABS.cases} (first 5 of ${casesRows.length})`, [casesHeader, ...casesRows.slice(0, 5)]);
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
    const detail = err.response?.data?.error?.message ?? err.message;
    if (status === 403 || status === 404) {
      console.error(
        `sheets-sync: Google answered ${status} (${detail}). Check GOOGLE_SHEET_ID, and share the spreadsheet with ` +
          `${credentials.client_email} as an Editor.`,
      );
    } else {
      console.error(`sheets-sync: ${detail}`);
    }
    process.exit(1);
  }
}
const batch = (requests) => (requests.length ? call('POST', `${api}:batchUpdate`, { requests }) : null);
const range = (tab, a1 = '') => encodeURIComponent(`'${tab}'${a1 ? `!${a1}` : ''}`);
const put = (tab, a1, values) =>
  call('PUT', `${api}/values/${range(tab, a1)}?valueInputOption=USER_ENTERED`, { values });
const clear = (tab) => call('POST', `${api}/values/${range(tab)}:clear`, {});
const gr = (sheet, r0, r1, c0, c1) => ({
  sheetId: sheet,
  startRowIndex: r0,
  ...(r1 === undefined ? {} : { endRowIndex: r1 }),
  startColumnIndex: c0,
  endColumnIndex: c1,
});

const META =
  'sheets(properties(sheetId,title,index),charts(chartId,spec(title)),conditionalFormats,bandedRanges(bandedRangeId))';
const loadMeta = async () => {
  const m = await call('GET', `${api}?fields=${encodeURIComponent(META)}`);
  return new Map(m.sheets.map((s) => [s.properties.title, s]));
};

// 1. Tabs.
let sheets = await loadMeta();
const missing = Object.values(TABS).filter((t) => !sheets.has(t));
if (missing.length) {
  await batch(
    missing.map((title) => ({
      addSheet: {
        properties: { title, hidden: title === TABS.data, gridProperties: { rowCount: 1000, columnCount: 26 } },
      },
    })),
  );
  sheets = await loadMeta();
}
if (missing.includes(TABS.data)) {
  // First run of this layout: put the Dashboard first.
  await batch([
    {
      updateSheetProperties: {
        properties: { sheetId: sheets.get(TABS.dashboard).properties.sheetId, index: 0 },
        fields: 'index',
      },
    },
  ]);
}
const id = (tab) => sheets.get(tab).properties.sheetId;

// 2. Run history: header once, append this run, then read the last 30 runs for the trend charts.
const head = await call('GET', `${api}/values/${range(TABS.history, 'A1:A1')}`);
if (!head.values?.length) await put(TABS.history, 'A1', [historyHeader]);
if (results.length) {
  await call(
    'POST',
    `${api}/values/${range(TABS.history, 'A1')}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { values: [historyRow] },
  );
}
const historyValues = (await call('GET', `${api}/values/${range(TABS.history, 'A2:Q')}`)).values ?? [];
const trend = historyValues.slice(-30).map((row) => {
  const tests = Number(row[3]) || 0;
  const passed = Number(row[4]) || 0;
  const label = `'${String(row[0] ?? '')
    .replace(' IST', '')
    .replace(/ \d{4},/, '')}`; // text "14 Dec 09:12"
  return [label, pct(passed, tests), Number(row[11]) || 0];
});

// 3. Chart data (hidden). Fixed origins; the charts read these blocks.
const DATA = { status: [0, 0], feature: [0, 3], browser: [0, 8], trend: [0, 14] }; // [row, col]
await clear(TABS.data);
await put(TABS.data, 'A1', [['Status', 'Cases'], ...statusRows]);
await put(TABS.data, 'D1', [['Feature', 'Automated', 'Awaiting automation', 'Draft'], ...featureRows]);
await put(TABS.data, 'I1', [['Browser', 'Passed', 'Failed', 'Broken', 'Skipped'], ...browserRows]);
await put(TABS.data, 'O1', [['Run', 'Pass rate %', 'Automated cases'], ...trend]);

// 4. Case status values.
await clear(TABS.cases);
await put(TABS.cases, 'A1', [casesHeader, ...casesRows]);

// 5. Dashboard values. Layout (0-based rows; 12 columns A-L):
//   0 title · 1 subtitle · 3-5 KPI tiles · 7 sparklines · 9.. failed tests · 22.. coverage + run details · 29.. charts
const D = id(TABS.dashboard);
const MAX_FAILURES = 10;
const ROW = { tiles: 3, spark: 7, failTitle: 9, failHead: 10, coverTitle: 22, coverHead: 23, charts: 29 };
const tile = (label, value, caption) => [label, value, caption];
const tiles = [
  tile('Result', verdict, `${when} · ${run.trigger}`),
  tile(
    'Tests passed',
    `${totals.passed} / ${totals.total}`,
    `${projects.length} browser${projects.length === 1 ? '' : 's'} · ${totals.flaky} flaky · ${minutes} min`,
  ),
  tile('Automation coverage', `${stats.coveragePct}%`, `${stats.automated} of ${stats.live} cases automated`),
  tile(
    'Awaiting automation',
    String(stats.approvedPending),
    `approved, not automated · ${stats.draft} drafts to review`,
  ),
];
const sparkFormula = (col, color, max) =>
  trend.length
    ? `=SPARKLINE('${TABS.data}'!${col}2:${col}${trend.length + 1},{"charttype","line";"color","${color}";"linewidth",2;"ymin",0${max ? `;"ymax",${max}` : ''}})`
    : 'no history yet';
const shown = failures.slice(0, MAX_FAILURES);

const dashValues = [
  { range: 'A1', values: [['ASL Procure-to-Payment · Test execution dashboard']] },
  {
    range: 'A2',
    values: [[`Updated ${when} by the daily regression. Rebuilt on every run; edit other tabs, not this one.`]],
  },
  ...tiles.flatMap((t, i) => {
    const col = String.fromCharCode(65 + i * 3);
    return [{ range: `${col}${ROW.tiles + 1}`, values: [[t[0]], [t[1]], [t[2]]] }];
  }),
  { range: `A${ROW.spark + 1}`, values: [[`Pass rate, last ${trend.length} run(s)`]] },
  { range: `D${ROW.spark + 1}`, values: [[sparkFormula('P', C.good, 100)]] },
  { range: `G${ROW.spark + 1}`, values: [[`Automated cases, last ${trend.length} run(s)`]] },
  { range: `J${ROW.spark + 1}`, values: [[sparkFormula('Q', C.automated, 0)]] },
  {
    range: `A${ROW.failTitle + 1}`,
    values: [[failures.length ? `Failed tests in this run (${failures.length})` : 'Failed tests in this run: none']],
  },
  ...(shown.length
    ? [
        { range: `A${ROW.failHead + 1}`, values: [['Test']] },
        { range: `F${ROW.failHead + 1}`, values: [['Browser']] },
        { range: `G${ROW.failHead + 1}`, values: [['Error']] },
        ...shown.flatMap((f, i) => [
          { range: `A${ROW.failHead + 2 + i}`, values: [[f.name]] },
          { range: `F${ROW.failHead + 2 + i}`, values: [[f.project]] },
          { range: `G${ROW.failHead + 2 + i}`, values: [[f.message]] },
        ]),
        ...(failures.length > shown.length
          ? [
              {
                range: `A${ROW.failHead + 2 + shown.length}`,
                values: [[`…and ${failures.length - shown.length} more: see the run`]],
              },
            ]
          : []),
      ]
    : [{ range: `A${ROW.failHead + 1}`, values: [['Every test passed in this run.']] }]),
  { range: `A${ROW.coverTitle + 1}`, values: [['Coverage by priority']] },
  {
    range: `A${ROW.coverHead + 1}`,
    values: [['Priority', 'Cases', 'Automated', 'Awaiting', 'Draft', 'Coverage'], ...priorityRows],
  },
  { range: `H${ROW.coverTitle + 1}`, values: [['Latest run']] },
  {
    range: `H${ROW.coverHead + 1}`,
    values: [
      ['When', when],
      ['Trigger', run.trigger],
      ['Commit', run.commit || '—'],
      ['Site', run.baseUrl],
      ['Report', link(run.runUrl, 'Open run and Allure report') || '—'],
    ],
  },
];
await clear(TABS.dashboard);
await call('POST', `${api}/values:batchUpdate`, {
  valueInputOption: 'USER_ENTERED',
  data: dashValues.map((v) => ({ range: `'${TABS.dashboard}'!${v.range}`, values: v.values })),
});

// 6. Formatting.
const fmt = (sheet, r0, r1, c0, c1, f) => {
  const format = {};
  const fields = [];
  if (f.bg) {
    format.backgroundColor = rgb(f.bg);
    fields.push('backgroundColor');
  }
  const text = {};
  if (f.color) text.foregroundColor = rgb(f.color);
  if (f.bold !== undefined) text.bold = f.bold;
  if (f.size) text.fontSize = f.size;
  if (Object.keys(text).length) {
    format.textFormat = text;
    fields.push(...Object.keys(text).map((k) => `textFormat.${k}`));
  }
  if (f.halign) {
    format.horizontalAlignment = f.halign;
    fields.push('horizontalAlignment');
  }
  if (f.valign) {
    format.verticalAlignment = f.valign;
    fields.push('verticalAlignment');
  }
  if (f.wrap) {
    format.wrapStrategy = f.wrap;
    fields.push('wrapStrategy');
  }
  if (f.border) {
    const side = { style: 'SOLID', colorStyle: colorStyle(f.border) };
    format.borders = { top: side, bottom: side, left: side, right: side };
    fields.push('borders');
  }
  return {
    repeatCell: {
      range: gr(sheet, r0, r1, c0, c1),
      cell: { userEnteredFormat: format },
      fields: `userEnteredFormat(${fields.join(',')})`,
    },
  };
};
const merge = (sheet, r0, r1, c0, c1) => ({ mergeCells: { range: gr(sheet, r0, r1, c0, c1), mergeType: 'MERGE_ALL' } });
const widths = (sheet, list) =>
  list.map(([c0, c1, px]) => ({
    updateDimensionProperties: {
      range: { sheetId: sheet, dimension: 'COLUMNS', startIndex: c0, endIndex: c1 },
      properties: { pixelSize: px },
      fields: 'pixelSize',
    },
  }));
const heights = (sheet, r0, r1, px) => ({
  updateDimensionProperties: {
    range: { sheetId: sheet, dimension: 'ROWS', startIndex: r0, endIndex: r1 },
    properties: { pixelSize: px },
    fields: 'pixelSize',
  },
});
const textRule = (sheet, rng, text, bg, color, bold) => ({
  addConditionalFormatRule: {
    index: 0,
    rule: {
      ranges: [rng],
      booleanRule: {
        condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: text }] },
        format: { backgroundColor: rgb(bg), textFormat: { foregroundColor: rgb(color), bold: !!bold } },
      },
    },
  },
});
const dropRules = (tab) =>
  (sheets.get(tab).conditionalFormats ?? []).map((_, i, all) => ({
    deleteConditionalFormatRule: { sheetId: id(tab), index: all.length - 1 - i },
  }));

// Dashboard: reset, then lay out.
const tileBg = verdict === 'PASSED' ? C.good : verdict === 'FAILED' ? C.critical : C.neutral;
const dash = [
  { unmergeCells: { range: gr(D, 0, 120, 0, 12) } },
  { updateCells: { range: gr(D, 0, 120, 0, 12), fields: 'userEnteredFormat' } },
  {
    updateSheetProperties: {
      properties: { sheetId: D, gridProperties: { hideGridlines: true, frozenRowCount: 0 } },
      fields: 'gridProperties(hideGridlines,frozenRowCount)',
    },
  },
  ...widths(D, [[0, 12, 112]]),
  heights(D, 0, 1, 40),
  heights(D, ROW.tiles + 1, ROW.tiles + 2, 48),
  heights(D, ROW.spark, ROW.spark + 1, 34),
  fmt(D, 0, 1, 0, 12, { size: 18, bold: true, color: C.text, valign: 'MIDDLE' }),
  fmt(D, 1, 2, 0, 12, { size: 10, color: C.textMuted }),
  merge(D, 0, 1, 0, 12),
  merge(D, 1, 2, 0, 12),
];
for (let i = 0; i < 4; i++) {
  const c0 = i * 3;
  const solid = i === 0;
  const bg = solid ? tileBg : C.panel;
  const ink = solid ? C.surface : C.text;
  const sub = solid ? C.surface : C.textMuted;
  dash.push(
    merge(D, ROW.tiles, ROW.tiles + 1, c0, c0 + 3),
    merge(D, ROW.tiles + 1, ROW.tiles + 2, c0, c0 + 3),
    merge(D, ROW.tiles + 2, ROW.tiles + 3, c0, c0 + 3),
    fmt(D, ROW.tiles, ROW.tiles + 3, c0, c0 + 3, { bg, halign: 'CENTER', valign: 'MIDDLE' }),
    fmt(D, ROW.tiles, ROW.tiles + 1, c0, c0 + 3, { color: sub, size: 10, bold: true }),
    fmt(D, ROW.tiles + 1, ROW.tiles + 2, c0, c0 + 3, { color: ink, size: 24, bold: true }),
    fmt(D, ROW.tiles + 2, ROW.tiles + 3, c0, c0 + 3, { color: sub, size: 9, wrap: 'WRAP' }),
  );
}
dash.push(
  merge(D, ROW.spark, ROW.spark + 1, 0, 3),
  merge(D, ROW.spark, ROW.spark + 1, 3, 6),
  merge(D, ROW.spark, ROW.spark + 1, 6, 9),
  merge(D, ROW.spark, ROW.spark + 1, 9, 12),
  fmt(D, ROW.spark, ROW.spark + 1, 0, 12, { color: C.textMuted, size: 10, valign: 'MIDDLE', bg: C.panel }),
);
// Failed tests block.
const failRows = shown.length + (failures.length > shown.length ? 1 : 0);
dash.push(
  fmt(D, ROW.failTitle, ROW.failTitle + 1, 0, 12, {
    size: 13,
    bold: true,
    color: failures.length ? C.criticalText : C.goodText,
  }),
);
if (shown.length) {
  dash.push(
    merge(D, ROW.failHead, ROW.failHead + 1, 0, 5),
    merge(D, ROW.failHead, ROW.failHead + 1, 6, 12),
    fmt(D, ROW.failHead, ROW.failHead + 1, 0, 12, { bg: C.header, color: C.headerText, bold: true }),
  );
  for (let i = 0; i < failRows; i++) {
    const r = ROW.failHead + 1 + i;
    dash.push(
      merge(D, r, r + 1, 0, 5),
      merge(D, r, r + 1, 6, 12),
      fmt(D, r, r + 1, 0, 12, { bg: C.criticalTint, color: C.text, wrap: 'CLIP', valign: 'MIDDLE' }),
    );
  }
} else {
  dash.push(
    merge(D, ROW.failHead, ROW.failHead + 1, 0, 12),
    fmt(D, ROW.failHead, ROW.failHead + 1, 0, 12, { bg: C.goodTint, color: C.goodText }),
  );
}
// Coverage by priority + latest run.
dash.push(
  fmt(D, ROW.coverTitle, ROW.coverTitle + 1, 0, 12, { size: 13, bold: true, color: C.text }),
  fmt(D, ROW.coverHead, ROW.coverHead + 1, 0, 6, { bg: C.header, color: C.headerText, bold: true }),
  fmt(D, ROW.coverHead + 1, ROW.coverHead + 4, 0, 6, { border: C.rule }),
  fmt(D, ROW.coverHead + 1, ROW.coverHead + 4, 5, 6, { bold: true, color: C.blueText, bg: C.blueTint }),
  fmt(D, ROW.coverHead, ROW.coverHead + 4, 1, 6, { halign: 'CENTER' }),
  fmt(D, ROW.coverHead, ROW.coverHead + 5, 7, 8, { bold: true, color: C.textMuted }),
);
for (let i = 0; i < 5; i++) dash.push(merge(D, ROW.coverHead + i, ROW.coverHead + i + 1, 8, 12));
// Section heading for charts.
dash.push(fmt(D, ROW.charts - 1, ROW.charts, 0, 12, { size: 13, bold: true, color: C.text }));
await batch(dash);
await put(TABS.dashboard, `A${ROW.charts}`, [['Charts']]);

// Case status: header, filter, widths, coloured status and results.
const S = id(TABS.cases);
const nCols = casesHeader.length;
const resultCols = [7, 7 + browserCols.length];
const caseFmt = [
  ...dropRules(TABS.cases),
  {
    updateSheetProperties: {
      properties: { sheetId: S, gridProperties: { frozenRowCount: 1, frozenColumnCount: 1 } },
      fields: 'gridProperties(frozenRowCount,frozenColumnCount)',
    },
  },
  { updateCells: { range: gr(S, 0, 1000, 0, nCols), fields: 'userEnteredFormat' } },
  fmt(S, 0, 1, 0, nCols, { bg: C.header, color: C.headerText, bold: true, valign: 'MIDDLE', wrap: 'WRAP' }),
  fmt(S, 1, casesRows.length + 1, 0, nCols, { valign: 'MIDDLE', wrap: 'CLIP' }),
  fmt(S, 1, casesRows.length + 1, 0, 1, { bold: true }),
  fmt(S, 1, casesRows.length + 1, 3, 5, { halign: 'CENTER' }),
  fmt(S, 1, casesRows.length + 1, resultCols[0], resultCols[1], { halign: 'CENTER' }),
  heights(S, 0, 1, 36),
  ...widths(S, [
    [0, 1, 80],
    [1, 2, 105],
    [2, 3, 420],
    [3, 4, 75],
    [4, 5, 125],
    [5, 6, 95],
    [6, 7, 210],
    [resultCols[0], resultCols[1], 125],
    [resultCols[1], resultCols[1] + 1, 150],
    [resultCols[1] + 1, resultCols[1] + 2, 420],
  ]),
  { setBasicFilter: { filter: { range: gr(S, 0, casesRows.length + 1, 0, nCols) } } },
];
const statusCol = gr(S, 1, 1000, 4, 5);
const resultRange = gr(S, 1, 1000, resultCols[0], resultCols[1]);
caseFmt.push(
  textRule(S, statusCol, 'Automated', C.blueTint, C.blueText, true),
  textRule(S, statusCol, 'Approved', C.seriousTint, C.seriousText, true),
  textRule(S, statusCol, 'Draft', C.aquaTint, C.aquaText),
  textRule(S, statusCol, 'Needs-update', C.yellowTint, C.yellowText, true),
  textRule(S, statusCol, 'Deprecated', C.greyTint, C.textMuted),
  textRule(S, gr(S, 1, 1000, 3, 4), 'High', C.surface, C.criticalText, true),
  textRule(S, resultRange, 'passed', C.goodTint, C.goodText, true),
  textRule(S, resultRange, 'failed', C.criticalTint, C.criticalText, true),
  textRule(S, resultRange, 'broken', C.seriousTint, C.seriousText, true),
  textRule(S, resultRange, 'not run', C.greyTint, C.textMuted),
);
await batch(caseFmt);

// Run history: header, banding, coloured result.
const H = id(TABS.history);
const histFmt = [
  ...dropRules(TABS.history),
  {
    updateSheetProperties: {
      properties: { sheetId: H, gridProperties: { frozenRowCount: 1 } },
      fields: 'gridProperties.frozenRowCount',
    },
  },
  fmt(H, 0, 1, 0, historyHeader.length, {
    bg: C.header,
    color: C.headerText,
    bold: true,
    valign: 'MIDDLE',
    wrap: 'WRAP',
  }),
  fmt(H, 1, 1000, 2, 10, { halign: 'CENTER' }),
  fmt(H, 1, 1000, 11, 15, { halign: 'CENTER' }),
  heights(H, 0, 1, 36),
  ...widths(H, [
    [0, 1, 160],
    [1, 2, 130],
    [2, 3, 100],
    [3, 10, 80],
    [10, 11, 190],
    [11, 15, 110],
    [15, 17, 110],
  ]),
  textRule(H, gr(H, 1, 1000, 2, 3), 'PASSED', C.goodTint, C.goodText, true),
  textRule(H, gr(H, 1, 1000, 2, 3), 'FAILED', C.criticalTint, C.criticalText, true),
];
if (!(sheets.get(TABS.history).bandedRanges ?? []).length) {
  histFmt.push({
    addBanding: {
      bandedRange: {
        range: gr(H, 1, undefined, 0, historyHeader.length),
        rowProperties: { firstBandColorStyle: colorStyle(C.surface), secondBandColorStyle: colorStyle(C.panel) },
      },
    },
  });
}
await batch(histFmt);

// 7. Charts: created once, then re-pointed at their data every run.
const T = id(TABS.data);
const src = (r0, r1, c) => ({ sourceRange: { sources: [gr(T, r0, r1, c, c + 1)] } });
const font = { fontFamily: 'Roboto', foregroundColorStyle: colorStyle(C.text) };
const base = (title, subtitle) => ({
  title,
  subtitle,
  titleTextFormat: { ...font, bold: true, fontSize: 13 },
  subtitleTextFormat: { fontFamily: 'Roboto', foregroundColorStyle: colorStyle(C.textMuted), fontSize: 10 },
  fontName: 'Roboto',
  backgroundColorStyle: colorStyle(C.surface),
  hiddenDimensionStrategy: 'SHOW_ALL', // the data tab is hidden
});
const series = (r0, r1, c, color, axis, extra = {}) => ({
  series: src(r0, r1, c),
  targetAxis: axis,
  colorStyle: colorStyle(color),
  ...extra,
});
const nStatus = statusRows.length + 1;
const nFeature = featureRows.length + 1;
const nBrowser = Math.max(browserRows.length, 1) + 1;
const nTrend = Math.max(trend.length, 1) + 1;
const labels = { dataLabel: { type: 'DATA', placement: 'OUTSIDE_END', textFormat: { ...font, fontSize: 10 } } };

const charts = [
  {
    spec: {
      ...base('Cases by status', 'All test cases in test-cases/** (excluding Deprecated)'),
      basicChart: {
        chartType: 'BAR',
        legendPosition: 'NO_LEGEND',
        headerCount: 1,
        axis: [{ position: 'BOTTOM_AXIS', title: 'Cases' }],
        domains: [{ domain: src(0, nStatus, DATA.status[1]) }],
        series: [
          series(0, nStatus, DATA.status[1] + 1, C.automated, 'BOTTOM_AXIS', {
            ...labels,
            styleOverrides: [C.automated, C.awaiting, C.draft, C.needsUpdate].map((hex, index) => ({
              index,
              colorStyle: colorStyle(hex),
            })),
          }),
        ],
      },
    },
    at: [ROW.charts, 0],
  },
  {
    spec: {
      ...base('Automation by feature', 'Automated vs awaiting automation vs draft, per feature folder'),
      basicChart: {
        chartType: 'BAR',
        stackedType: 'STACKED',
        legendPosition: 'BOTTOM_LEGEND',
        headerCount: 1,
        axis: [{ position: 'BOTTOM_AXIS', title: 'Cases' }],
        domains: [{ domain: src(0, nFeature, DATA.feature[1]) }],
        series: [
          series(0, nFeature, DATA.feature[1] + 1, C.automated, 'BOTTOM_AXIS'),
          series(0, nFeature, DATA.feature[1] + 2, C.awaiting, 'BOTTOM_AXIS'),
          series(0, nFeature, DATA.feature[1] + 3, C.draft, 'BOTTOM_AXIS'),
        ],
      },
    },
    at: [ROW.charts, 6],
  },
  {
    spec: {
      ...base('Pass rate per run (%)', 'Passed tests ÷ tests run, last 30 runs'),
      basicChart: {
        chartType: 'LINE',
        legendPosition: 'NO_LEGEND',
        headerCount: 1,
        axis: [
          {
            position: 'LEFT_AXIS',
            title: 'Pass rate %',
            viewWindowOptions: { viewWindowMode: 'EXPLICIT', viewWindowMin: 0, viewWindowMax: 100 },
          },
        ],
        domains: [{ domain: src(0, nTrend, DATA.trend[1]) }],
        series: [
          series(0, nTrend, DATA.trend[1] + 1, C.good, 'LEFT_AXIS', {
            lineStyle: { width: 2 },
            pointStyle: { shape: 'CIRCLE', size: 6 },
          }),
        ],
      },
    },
    at: [ROW.charts + 17, 0],
  },
  {
    spec: {
      ...base('Automated cases over time', 'How many cases are automated, last 30 runs'),
      basicChart: {
        chartType: 'LINE',
        legendPosition: 'NO_LEGEND',
        headerCount: 1,
        axis: [
          {
            position: 'LEFT_AXIS',
            title: 'Automated cases',
            viewWindowOptions: { viewWindowMode: 'EXPLICIT', viewWindowMin: 0 },
          },
        ],
        domains: [{ domain: src(0, nTrend, DATA.trend[1]) }],
        series: [
          series(0, nTrend, DATA.trend[1] + 2, C.automated, 'LEFT_AXIS', {
            lineStyle: { width: 2 },
            pointStyle: { shape: 'CIRCLE', size: 6 },
          }),
        ],
      },
    },
    at: [ROW.charts + 17, 6],
  },
  {
    spec: {
      ...base('Results by browser (this run)', 'Passed, failed, broken and skipped tests per browser'),
      basicChart: {
        chartType: 'COLUMN',
        stackedType: 'STACKED',
        legendPosition: 'BOTTOM_LEGEND',
        headerCount: 1,
        axis: [{ position: 'LEFT_AXIS', title: 'Tests' }],
        domains: [{ domain: src(0, nBrowser, DATA.browser[1]) }],
        series: [
          series(0, nBrowser, DATA.browser[1] + 1, C.good, 'LEFT_AXIS'),
          series(0, nBrowser, DATA.browser[1] + 2, C.critical, 'LEFT_AXIS'),
          series(0, nBrowser, DATA.browser[1] + 3, C.serious, 'LEFT_AXIS'),
          series(0, nBrowser, DATA.browser[1] + 4, C.neutral, 'LEFT_AXIS'),
        ],
      },
    },
    at: [ROW.charts + 34, 0],
  },
];

sheets = await loadMeta();
const existingCharts = new Map((sheets.get(TABS.dashboard).charts ?? []).map((ch) => [ch.spec?.title, ch.chartId]));
await batch(
  charts.map(({ spec, at }) =>
    existingCharts.has(spec.title)
      ? { updateChartSpec: { chartId: existingCharts.get(spec.title), spec } }
      : {
          addChart: {
            chart: {
              spec,
              position: {
                overlayPosition: {
                  anchorCell: { sheetId: D, rowIndex: at[0], columnIndex: at[1] },
                  offsetXPixels: 4,
                  offsetYPixels: 4,
                  widthPixels: 660,
                  heightPixels: 330,
                },
              },
            },
          },
        },
  ),
);

console.log(
  `sheets-sync: updated Dashboard (${charts.length} charts), "${TABS.cases}" (${casesRows.length} cases)` +
    `${results.length ? ` and added a "${TABS.history}" row` : ''}: https://docs.google.com/spreadsheets/d/${sheetId}`,
);
