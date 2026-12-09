// Export the plain-English test cases (test-cases/**.md, the source of truth) to an Excel workbook for review.
//
//   npm run cases:export                       -> test-cases/test-plan.xlsx (every case)
//   npm run cases:export -- --req REQ-01       -> only cases traced to REQ-01, plan text from that requirement
//   npm run cases:export -- --out <file.xlsx>
//
// The workbook is a review view, never edited back into the repo by hand: reviewers fill "Review decision" and
// "Reviewer comments", then `npm run cases:import -- <file.xlsx>` reads those columns and the approvals are
// applied to the markdown at Gate 1 (where the approval hook asks for confirmation).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { STATUSES } from './case-catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- arguments ----------
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const reqFilter = opt('req');
const outFile = path.resolve(root, opt('out') ?? `test-cases/${reqFilter ? `${reqFilter}-` : ''}test-plan.xlsx`);

// ---------- parsing ----------
const HEADING = /^###\s+([A-Z][A-Z0-9]{1,9}-\d{2,})\s+[—–-]\s+(.+?)\s*$/;
const FIELD = /^\s*-\s*\*\*([A-Za-z ]+):\*\*\s*(.*?)\s*$/;
const LABEL = /^\*\*([^*]+?):\*\*\s*(.*)$/;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith('_') ? [] : walk(full);
    return e.name.endsWith('.md') && e.name !== 'README.md' ? [full] : [];
  });
}

/** Full parse of one case file: feature title plus every case with fields and body sections. */
function parseFile(file) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const feature = (lines.find((l) => /^#\s/.test(l)) ?? `# ${rel}`).replace(/^#\s+/, '').trim();
  const area = rel.split('/')[1] ?? '';
  const cases = [];
  let c = null;
  let inFields = false;
  let section = null;

  for (const raw of lines) {
    const h = raw.match(HEADING);
    if (h) {
      c = { id: h[1], title: h[2], fields: {}, sections: {}, extra: [], file: rel, feature, area };
      cases.push(c);
      inFields = true;
      section = null;
      continue;
    }
    if (/^#{1,3}\s/.test(raw)) {
      c = null;
      continue;
    }
    if (!c) continue;
    const f = inFields && raw.match(FIELD);
    if (f) {
      c.fields[f[1].trim()] = f[2] === '—' || f[2] === '-' ? '' : f[2];
      continue;
    }
    if (raw.trim() === '') continue;
    inFields = false;
    const label = raw.match(LABEL);
    if (label) {
      section = label[1].trim();
      c.sections[section] = label[2] ? [label[2]] : [];
      continue;
    }
    if (raw.trim() === '---') continue;
    (section ? c.sections[section] : c.extra).push(raw.trim());
  }
  return cases;
}

const clean = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
const block = (arr) => clean((arr ?? []).join('\n')).trim();
const pick = (c, ...names) => {
  for (const n of names) if (c.sections[n]) return block(c.sections[n]);
  return '';
};

const all = walk(path.join(root, 'test-cases')).sort().flatMap(parseFile);
const cases = reqFilter ? all.filter((c) => (c.fields.Requirement ?? '').split(/[ ,]+/).includes(reqFilter)) : all;
if (!cases.length) {
  console.error(`No cases found${reqFilter ? ` for ${reqFilter}` : ''} under test-cases/.`);
  process.exit(1);
}

// Requirement snapshot (for the plan sheet and known behaviour), when one is named or all cases share one.
const reqIds = [...new Set(cases.map((c) => c.fields.Requirement).filter(Boolean))];
const reqId = reqFilter ?? (reqIds.length === 1 ? reqIds[0] : undefined);
const reqFile = reqId && fs.readdirSync(path.join(root, 'requirements')).find((f) => f.startsWith(`${reqId}-`));
const reqText = reqFile ? fs.readFileSync(path.join(root, 'requirements', reqFile), 'utf8') : '';

/** Rows of the markdown table that follows a heading line (exact heading text). */
function tableAfter(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^#{1,6}\s/.test(l)) break;
    if (!l.startsWith('|')) {
      if (rows.length) break;
      continue;
    }
    if (/^\|\s*-/.test(l)) continue;
    rows.push(
      l
        .slice(1, -1)
        .split('|')
        .map((x) => clean(x.trim())),
    );
  }
  return rows.slice(1); // drop the header row
}

// ---------- workbook ----------
const wb = new ExcelJS.Workbook();
wb.creator = 'asl-p2p-playwright cases:export';
wb.created = new Date();

const NAVY = 'FF1F3864';
const headerStyle = (row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 30;
};
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = { style: 'thin', color: { argb: 'FFBFBFBF' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };

const DECISIONS = ['Approve', 'Request changes', 'Reject'];
const today = new Date().toISOString().slice(0, 10);

// Plan sheet first in the tab order; it is filled after the cases sheet so it can count from it.
const plan = wb.addWorksheet('Test plan');

// --- Cases sheet ---
const ws = wb.addWorksheet('Test cases', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
ws.columns = [
  { header: 'Case ID', key: 'id', width: 10 },
  { header: 'Pack ID', key: 'pack', width: 9 },
  { header: 'Feature', key: 'feature', width: 22 },
  { header: 'Title', key: 'title', width: 40 },
  { header: 'Priority', key: 'priority', width: 9 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Data impact', key: 'impact', width: 16 },
  { header: 'Automation', key: 'automation', width: 22 },
  { header: 'Starting point', key: 'start', width: 38 },
  { header: 'Steps', key: 'steps', width: 60 },
  { header: 'Expected result', key: 'expected', width: 60 },
  { header: 'Notes', key: 'notes', width: 30 },
  { header: 'Review decision', key: 'decision', width: 16 },
  { header: 'Reviewer comments', key: 'comments', width: 40 },
  { header: 'Reviewed by', key: 'reviewer', width: 16 },
  { header: 'Requirement', key: 'req', width: 11 },
  { header: 'Jira key', key: 'jira', width: 11 },
  { header: 'Automated in', key: 'automatedIn', width: 30 },
  { header: 'Source file', key: 'file', width: 32 },
];
headerStyle(ws.getRow(1));

const known = new Set(['Starting point', 'Steps', 'Expected', 'Expected result']);
for (const c of cases) {
  const notes = [
    ...c.extra.map(clean),
    ...Object.entries(c.sections)
      .filter(([k]) => !known.has(k))
      .map(([k, v]) => `${k}: ${block(v)}`),
    ...['Overlaps'].filter((k) => c.fields[k]).map((k) => `${k}: ${c.fields[k]}`),
  ].join('\n');
  const row = ws.addRow({
    id: c.id,
    pack: c.fields['Pack ID'] ?? '',
    feature: c.feature,
    title: clean(c.title),
    priority: c.fields.Priority ?? '',
    status: c.fields.Status ?? '',
    impact: c.fields['Data impact'] ?? '',
    automation: c.fields.Automation ?? '',
    start: pick(c, 'Starting point'),
    steps: pick(c, 'Steps'),
    expected: pick(c, 'Expected', 'Expected result'),
    notes,
    decision: c.fields.Status === 'Approved' || c.fields.Status === 'Automated' ? 'Approve' : '',
    comments: '',
    reviewer: c.fields.Approved ? c.fields.Approved.split(',')[0] : '',
    req: c.fields.Requirement ?? '',
    jira: c.fields.Jira ?? '',
    automatedIn: c.fields['Automated in'] ?? '',
    file: c.file,
  });
  row.alignment = { vertical: 'top', wrapText: true };
  row.eachCell({ includeEmpty: true }, (cell) => (cell.border = border));
  row.getCell('decision').dataValidation = {
    type: 'list',
    allowBlank: true,
    formulae: [`"${DECISIONS.join(',')}"`],
    showErrorMessage: true,
    errorTitle: 'Review decision',
    error: `Choose ${DECISIONS.join(' / ')}`,
  };
  row.getCell('decision').fill = fill('FFFFF2CC');
  row.getCell('comments').fill = fill('FFFFF2CC');
  row.getCell('reviewer').fill = fill('FFFFF2CC');
}
const last = ws.rowCount;
ws.autoFilter = { from: 'A1', to: { row: last, column: ws.columnCount } };
ws.addConditionalFormatting({
  ref: `E2:E${last}`,
  rules: [
    {
      type: 'cellIs',
      operator: 'equal',
      formulae: ['"High"'],
      style: { fill: fill('FFF8CBAD'), font: { bold: true } },
    },
    { type: 'cellIs', operator: 'equal', formulae: ['"Medium"'], style: { fill: fill('FFFFE699') } },
    { type: 'cellIs', operator: 'equal', formulae: ['"Low"'], style: { fill: fill('FFE2EFDA') } },
  ],
});
ws.addConditionalFormatting({
  ref: `M2:M${last}`,
  rules: [
    { type: 'cellIs', operator: 'equal', formulae: ['"Approve"'], style: { fill: fill('FFC6EFCE') } },
    { type: 'cellIs', operator: 'equal', formulae: ['"Request changes"'], style: { fill: fill('FFFFEB9C') } },
    { type: 'cellIs', operator: 'equal', formulae: ['"Reject"'], style: { fill: fill('FFFFC7CE') } },
  ],
});

// --- Plan sheet ---
plan.columns = [
  { width: 30 },
  { width: 14 },
  { width: 10 },
  { width: 10 },
  { width: 10 },
  { width: 14 },
  { width: 14 },
  { width: 14 },
  { width: 14 },
];
const meta = (line) => (reqText.match(new RegExp(`\\*\\*${line}:\\*\\*\\s*(.+)`)) ?? [])[1] ?? '';
const reqTitle = (reqText.match(/^#\s+(.+)$/m) ?? [])[1] ?? 'Test plan';

plan.addRow([`Test plan — ${reqTitle}`]).font = { bold: true, size: 16, color: { argb: NAVY } };
plan.addRow([
  `Generated ${today} from test-cases/ by npm run cases:export. The markdown files are the source of truth; this workbook is for review.`,
]).font = { italic: true, color: { argb: 'FF595959' } };
plan.addRow([]);
const kv = (k, v) => {
  const r = plan.addRow([k, v]);
  r.getCell(1).font = { bold: true };
  plan.mergeCells(r.number, 2, r.number, 9);
  r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  r.height = Math.max(15, Math.ceil(String(v).length / 110) * 15);
};
const section = (t) => {
  plan.addRow([]);
  const r = plan.addRow([t]);
  r.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
  for (let i = 1; i <= 9; i++) r.getCell(i).fill = fill(NAVY);
};

section('1. Overview');
kv('Requirement', reqFile ? `${reqId} — requirements/${reqFile}` : reqIds.join(', ') || '—');
kv('Source document', meta('Source') || '—');
kv('Release under test', meta('Release') || '—');
kv('Application', 'https://p2p.dnt.publicvm.com (BASE_URL in .env)');
kv(
  'Objective',
  'Verify the Procure-to-Pay demo end to end for the four roles that can sign in (Requester, Budget Holder, Procurement, Supplier), against the behaviour the manual test pack defines, and automate the cases that are stable to automate.',
);

section('2. Scope');
kv(
  'In scope',
  'Sign-in and role navigation; raising requisitions; budget classification; approval routing by value; return / resubmit / decline; sourcing and award; purchase orders and supplier acknowledgement; display of goods receipt, invoice match and payment stages on seeded data; supplier portal and registration; out-of-office cover; visibility and permissions; lists, filters and alerts; phone and tablet layout; regression checks.',
);
kv(
  'Out of scope',
  'Actions owned by Receiver, SSC/AP, Treasury and CFO (switched off in the demo): recording goods receipt, invoice matching and exception resolution, posting and payment. Email/EDI/Peppol and SAP integration (none in this build). Items on the "Known behaviour — do not raise" list.',
);

section('3. Approach');
kv(
  'Test levels',
  'Manual execution from these cases; UI automation with Playwright + TypeScript (page object model) for cases marked "Candidate".',
);
kv(
  'Gated workflow',
  'Gate 1 approve cases (this workbook) → Jira batch → Gate 2 approve automation plan → Gate 3 review code diff → Gate 4 approve each fix → PR and merge (card In Review → Done).',
);
kv(
  'Browsers / devices',
  'Chrome at 1440px by default (automation: Chromium, Firefox, WebKit). Layout cases at 390px, 768px, 1023px and 1024px, light and dark theme.',
);
kv(
  'Priority use',
  'High = smoke suite on every build (npm run test:smoke); High + Medium = regression; Low = full run.',
);

section('4. Test data and environment');
kv(
  'Shared, resetting data',
  'Data lives in memory: every backend restart or deployment resets to the seed (forced reset: POST https://api-p2p.dnt.publicvm.com/api/reset). The demo is shared, so cases that create or change records affect every tester. Never assume fixed counts or record numbers.',
);
kv('Moving dates', 'Seeded dates are relative to today; required-by dates, ageing and overdue counts change daily.');
kv(
  'Exchange rates',
  '£1 = €1.17, $1 = €0.92 (fixed, pending client confirmation). Approval tiers: ≤€5,000 and ≤€25,000 auto-approve; >€25,000 Budget Holder; >€100,000 Budget Holder.',
);

section('5. Entry and exit criteria');
kv(
  'Entry',
  'Build deployed and reachable; release shown on the login page matches the plan; seed data present (reset if needed).',
);
kv(
  'Exit',
  'All High cases executed and passing (or failing with a logged defect); no open defect of severity High without an agreed workaround; traceability report (reports/traceability.md) produced.',
);

section('6. Risks');
kv(
  'Shared data',
  'Parallel testers or automated runs can change records under a manual tester. Mitigation: each case creates its own records; automation never relies on fixed counts.',
);
kv(
  'Resets on deploy',
  'A deployment mid-run wipes created records. Mitigation: finish a scenario in one sitting; re-check record IDs.',
);
kv(
  'Unreachable roles',
  'Goods receipt, matching and payment can only be checked on seeded data; behaviour after those steps is not end-to-end tested.',
);

section('7. Coverage summary (live — counts the "Test cases" sheet)');
const sumHeader = plan.addRow([
  'Feature',
  'Cases',
  'High',
  'Medium',
  'Low',
  'Candidate',
  'Approve',
  'Changes',
  'Reject',
]);
headerStyle(sumHeader);
const features = [...new Set(cases.map((c) => c.feature))];
const R = `'Test cases'!`;
const first = sumHeader.number + 1;
for (const f of features) {
  const n = plan.rowCount + 1;
  const crit = `${R}$C$2:$C$${last},$A${n}`;
  const r = plan.addRow([
    f,
    { formula: `COUNTIF(${R}$C$2:$C$${last},A${n})` },
    { formula: `COUNTIFS(${crit},${R}$E$2:$E$${last},"High")` },
    { formula: `COUNTIFS(${crit},${R}$E$2:$E$${last},"Medium")` },
    { formula: `COUNTIFS(${crit},${R}$E$2:$E$${last},"Low")` },
    { formula: `COUNTIFS(${crit},${R}$H$2:$H$${last},"Candidate*")` },
    { formula: `COUNTIFS(${crit},${R}$M$2:$M$${last},"Approve")` },
    { formula: `COUNTIFS(${crit},${R}$M$2:$M$${last},"Request changes")` },
    { formula: `COUNTIFS(${crit},${R}$M$2:$M$${last},"Reject")` },
  ]);
  r.eachCell({ includeEmpty: true }, (cell) => (cell.border = border));
}
const lastSum = plan.rowCount;
const tot = plan.addRow([
  'Total',
  ...'BCDEFGHI'.split('').map((col) => ({ formula: `SUM(${col}${first}:${col}${lastSum})` })),
]);
tot.font = { bold: true };
tot.eachCell({ includeEmpty: true }, (cell) => (cell.border = border));

section('8. Sign-off');
kv('Reviewed by', '');
kv('Date', '');
kv('Decision', 'Fill "Review decision" per case on the Test cases sheet, then return this file.');

// --- Known behaviour sheet ---
const deliberate = tableAfter(reqText, '### Deliberate');
const logged = tableAfter(reqText, '### Already logged');
if (deliberate.length || logged.length) {
  const kb = wb.addWorksheet('Known behaviour');
  kb.columns = [
    { header: 'Type', width: 14 },
    { header: 'Behaviour', width: 70 },
    { header: 'Why / note', width: 60 },
  ];
  headerStyle(kb.getRow(1));
  for (const [b, w] of deliberate) kb.addRow(['Deliberate', b, w]);
  for (const [b, w] of logged) kb.addRow(['Already logged', b, w]);
  kb.eachRow((r, i) => i > 1 && (r.alignment = { wrapText: true, vertical: 'top' }));
}

// --- Open questions sheet (optional file requirements/<REQ>-open-questions.md with a markdown table) ---
const qFile = reqId && path.join(root, 'requirements', `${reqId}-open-questions.md`);
if (qFile && fs.existsSync(qFile)) {
  const text = fs.readFileSync(qFile, 'utf8');
  const heading = text
    .split(/\r?\n/)
    .find((l) => /^#{1,6}\s/.test(l))
    ?.trim();
  const rows = heading ? tableAfter(text, heading) : [];
  if (rows.length) {
    const oq = wb.addWorksheet('Open questions');
    oq.columns = [
      { header: '#', width: 5 },
      { header: 'Cases', width: 16 },
      { header: 'Question', width: 70 },
      { header: 'Proposed answer', width: 45 },
      { header: 'Answer (reviewer)', width: 45 },
    ];
    headerStyle(oq.getRow(1));
    for (const r of rows) {
      const row = oq.addRow([...r.slice(0, 4), '']);
      row.alignment = { wrapText: true, vertical: 'top' };
      row.getCell(5).fill = fill('FFFFF2CC');
    }
  }
}

// --- Lists sheet (status values, for reference) ---
const lists = wb.addWorksheet('Legend');
lists.columns = [
  { header: 'Column', width: 18 },
  { header: 'Values', width: 90 },
];
headerStyle(lists.getRow(1));
[
  ['Status', [...STATUSES].join(' / ') + ' — set in the repo only; Draft until approved at Gate 1.'],
  [
    'Priority',
    'High = core flow, access control, money boundaries, regressions · Medium = secondary · Low = cosmetic / layout',
  ],
  ['Data impact', 'Read-only · Creates records · Changes shared records (shared demo data, resets on deploy)'],
  ['Automation', 'Candidate = will be automated after approval · Manual only — reason'],
  ['Review decision', `${DECISIONS.join(' / ')} — "Request changes" and "Reject" need a comment.`],
].forEach((r) => (lists.addRow(r).alignment = { wrapText: true, vertical: 'top' }));

fs.mkdirSync(path.dirname(outFile), { recursive: true });
await wb.xlsx.writeFile(outFile);
const by = (k) => cases.reduce((m, c) => ((m[c.fields[k] || '—'] = (m[c.fields[k] || '—'] ?? 0) + 1), m), {});
console.log(`Wrote ${path.relative(root, outFile)}: ${cases.length} cases in ${features.length} features.`);
console.log('  priority:', by('Priority'), ' status:', by('Status'));
