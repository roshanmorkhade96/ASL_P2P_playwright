#!/usr/bin/env node
// Runs only the tests whose case has the given priority, read from test-cases/ (no tags to keep in sync).
// Usage: npm run test:priority -- High            (or High,Medium)  [any other playwright test options]
//        npm run test:smoke                       (High priority, Chromium)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog, AUTOMATABLE } from './case-catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [priorityArg, ...playwrightArgs] = process.argv.slice(2);
const wanted = new Set(
  (priorityArg ?? '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean),
);
if (!wanted.size) {
  console.error('Usage: npm run test:priority -- <High|Medium|Low>[,...] [playwright options]');
  process.exit(2);
}

const ids = [...loadCatalog(root).byId.values()]
  .filter((c) => AUTOMATABLE.has(c.status) && wanted.has((c.priority ?? '').toLowerCase()))
  .map((c) => c.id);
if (!ids.length) {
  console.error(`No Approved/Automated cases with priority ${priorityArg}.`);
  process.exit(1);
}

console.log(`Priority ${priorityArg}: ${ids.length} case(s) — ${ids.join(', ')}`);
const grep = `\\b(${ids.join('|')})\\b`;
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const run = spawnSync(process.execPath, [cli, 'test', '--grep', grep, ...playwrightArgs], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
