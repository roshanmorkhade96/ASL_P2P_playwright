#!/usr/bin/env node
// Cross-checks test-cases/** (plain English) against the tests Playwright actually collects.
// Usage: npm run cases:check
// Exit code 1 when something is wrong; awaiting-automation items are informational only.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog, idOfTitle, AUTOMATABLE } from './case-catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { byId, problems } = loadCatalog(root);

// Collect real test titles (loops and template titles resolved) from Playwright itself.
// An empty suite is a valid state (a fresh baseline, before the first spec is written): Playwright then
// exits 1 with "No tests found", but still writes a usable JSON report to stdout. Any other failure is real.
let json;
try {
  json = execFileSync(
    process.execPath,
    [
      path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      '--list',
      '--reporter=json',
      '--project=chromium',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
} catch (err) {
  const out = typeof err.stdout === 'string' ? err.stdout : '';
  if (!out.includes('No tests found')) throw err;
  json = out;
}
const report = JSON.parse(json.slice(json.indexOf('{')));

const tests = [];
const visit = (suite) => {
  for (const spec of suite.specs ?? []) tests.push({ title: spec.title, file: spec.file.split(path.sep).join('/') });
  for (const child of suite.suites ?? []) visit(child);
};
report.suites.forEach(visit);

const errors = [...problems];
const warnings = [];
const testsById = new Map();

for (const t of tests) {
  const file = t.file.startsWith('tests/') ? t.file : `tests/${t.file}`;
  if (file === 'tests/seed.spec.ts' || file.endsWith('.setup.ts')) continue;
  const id = idOfTitle(t.title);
  if (!id) {
    errors.push(`${file}: test "${t.title}" has no case ID at the start of its title`);
    continue;
  }
  const c = byId.get(id);
  if (!c) errors.push(`${file}: test "${t.title}" refers to ${id}, which is not in test-cases/`);
  else if (c.status === 'Needs-update') {
    warnings.push(
      `${file}: test "${t.title}" automates ${id}, whose requirement changed (Needs-update, awaiting re-approval)`,
    );
  } else if (!AUTOMATABLE.has(c.status))
    errors.push(`${file}: test "${t.title}" automates ${id}, which is "${c.status}"`);
  if (!testsById.has(id)) testsById.set(id, new Set());
  testsById.get(id).add(file);
}

const awaiting = [];
for (const c of byId.values()) {
  const files = testsById.get(c.id);
  if (c.status === 'Automated' && !files) errors.push(`${c.file}: ${c.id} is "Automated" but no test has that ID`);
  if (c.status === 'Automated' && files && c.automatedIn && !files.has(c.automatedIn)) {
    warnings.push(
      `${c.file}: ${c.id} says "Automated in: ${c.automatedIn}" but its test is in ${[...files].join(', ')}`,
    );
  }
  if (c.status === 'Approved' && files) warnings.push(`${c.file}: ${c.id} has a test; set its status to Automated`);
  if (c.status === 'Approved' && !files) awaiting.push(`${c.id} — ${c.title} (${c.file})`);
  if (c.status === 'Deprecated' && files) errors.push(`${c.file}: ${c.id} is Deprecated but still has a test`);
}

const counts = {};
for (const c of byId.values()) counts[c.status] = (counts[c.status] ?? 0) + 1;

console.log(
  `Test cases: ${byId.size}  (${Object.entries(counts)
    .map(([s, n]) => `${s} ${n}`)
    .join(', ')})`,
);
const counted = tests.filter((t) => !t.file.endsWith('seed.spec.ts') && !t.file.endsWith('.setup.ts'));
console.log(`Tests collected (chromium, excl. seed and setup): ${counted.length}`);
const section = (label, items) =>
  items.length && console.log(`\n${label} (${items.length})\n${items.map((i) => `  - ${i}`).join('\n')}`);
section('Awaiting automation', awaiting);
section('Warnings', warnings);
section('Errors', errors);
if (!errors.length) console.log('\nOK: every test maps to an approved case.');
process.exit(errors.length ? 1 : 0);
