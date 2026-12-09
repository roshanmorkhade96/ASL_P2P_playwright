// Read a reviewed test-plan workbook (made by cases:export) and report the review decisions.
//
//   npm run cases:import -- test-cases/REQ-01-test-plan.xlsx [--json]
//
// This script never edits test-cases/: approvals are applied at Gate 1 by the main thread, where the approval
// hook (.claude/hooks/require-approved-cases.mjs) asks for confirmation. It writes a review summary next to
// the workbook (<name>-review.md and .json) that lists, per decision, the case IDs and reviewer comments.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { loadCatalog } from './case-catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run cases:import -- <workbook.xlsx> [--json]');
  process.exit(2);
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve(file));
const ws = wb.getWorksheet('Test cases');
if (!ws) {
  console.error('No "Test cases" sheet: is this a workbook made by cases:export?');
  process.exit(2);
}

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
  return String(v).trim();
};
const header = ws.getRow(1).values.map(text);
const col = (name) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`Column "${name}" not found in the Test cases sheet`);
  return i;
};
const C = {
  id: col('Case ID'),
  decision: col('Review decision'),
  comments: col('Reviewer comments'),
  reviewer: col('Reviewed by'),
};

const { byId } = loadCatalog(root);
const problems = /** @type {string[]} */ ([]);
const out = { approve: [], changes: [], reject: [], undecided: [], problems };

ws.eachRow((row, n) => {
  if (n === 1) return;
  const v = row.values;
  const id = text(v[C.id]);
  if (!id) return;
  const decision = text(v[C.decision]);
  const entry = { id, comments: text(v[C.comments]), reviewer: text(v[C.reviewer]) };
  const c = byId.get(id);
  if (!c) return out.problems.push(`${id}: not found in test-cases/ (renamed or deleted since the export?)`);
  entry.status = c.status;
  entry.file = c.file;
  if (decision === 'Approve') {
    if (c.status === 'Approved' || c.status === 'Automated') return; // nothing to do
    out.approve.push(entry);
  } else if (decision === 'Request changes') {
    if (!entry.comments) out.problems.push(`${id}: "Request changes" without a comment`);
    out.changes.push(entry);
  } else if (decision === 'Reject') {
    if (!entry.comments) out.problems.push(`${id}: "Reject" without a comment`);
    out.reject.push(entry);
  } else if (decision) {
    out.problems.push(`${id}: unknown decision "${decision}"`);
  } else if (c.status === 'Draft' || c.status === 'Needs-update') {
    out.undecided.push(entry);
  }
});

const base = path.resolve(file).replace(/\.xlsx$/i, '');
const lines = [
  `# Review of ${path.basename(file)}`,
  '',
  `Read ${new Date().toISOString().slice(0, 10)} by cases:import. Apply at Gate 1; this file changes nothing.`,
  '',
  `- Approve: ${out.approve.length}`,
  `- Request changes: ${out.changes.length}`,
  `- Reject: ${out.reject.length}`,
  `- No decision yet (Draft / Needs-update): ${out.undecided.length}`,
  '',
  '## Approve',
  out.approve.map((e) => e.id).join(', ') || '—',
  '',
  '## Request changes',
  ...(out.changes.length
    ? out.changes.map((e) => `- **${e.id}** (${e.file}): ${e.comments || '(no comment)'}`)
    : ['—']),
  '',
  '## Reject',
  ...(out.reject.length ? out.reject.map((e) => `- **${e.id}** (${e.file}): ${e.comments || '(no comment)'}`) : ['—']),
  '',
  '## Comments on approved cases',
  ...(out.approve.filter((e) => e.comments).map((e) => `- **${e.id}**: ${e.comments}`) || []),
  '',
  '## Problems',
  ...(out.problems.length ? out.problems.map((p) => `- ${p}`) : ['—']),
  '',
];
fs.writeFileSync(`${base}-review.md`, lines.join('\n'));
fs.writeFileSync(`${base}-review.json`, JSON.stringify(out, null, 2));

if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 2));
else {
  console.log(
    `Approve ${out.approve.length} · Request changes ${out.changes.length} · Reject ${out.reject.length} · undecided ${out.undecided.length}`,
  );
  for (const p of out.problems) console.log(`  ! ${p}`);
  console.log(`Summary: ${path.relative(root, base)}-review.md`);
}
process.exit(out.problems.length ? 1 : 0);
