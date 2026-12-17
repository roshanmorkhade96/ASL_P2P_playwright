// The tests that exist, per project, as Playwright itself sees them: `playwright test --list --reporter=json`.
// Listing loads playwright.config.ts but runs no test and no globalSetup, so allure-results/ and the shared demo
// data are untouched. The JSON reporter is used only for this listing, never for a run.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { LinkedTest } from '../../shared/types.ts';

const run = promisify(execFile);

export interface TestList {
  tests: LinkedTest[];
  projects: string[];
  listedAt: string;
}

interface JsonSpec {
  title: string;
  file: string;
  line: number;
  tags?: string[];
  tests: { projectName: string }[];
}
interface JsonSuite {
  specs?: JsonSpec[];
  suites?: JsonSuite[];
}
interface JsonReport {
  config: { projects: { name: string }[]; rootDir: string };
  suites: JsonSuite[];
  errors?: { message?: string }[];
}

/** Flatten the JSON report. Exported for tests. */
export function parseTestList(report: JsonReport, repoRoot: string): Omit<TestList, 'listedAt'> {
  const testDir = path.relative(repoRoot, report.config.rootDir).split(path.sep).join('/');
  const tests: LinkedTest[] = [];
  const visit = (suite: JsonSuite) => {
    for (const spec of suite.specs ?? []) {
      tests.push({
        title: spec.title,
        file: [testDir, spec.file.split('\\').join('/')].filter(Boolean).join('/'),
        line: spec.line,
        projects: [...new Set(spec.tests.map((t) => t.projectName))].sort(),
        tags: spec.tags ?? [],
      });
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const s of report.suites) visit(s);
  return { tests, projects: report.config.projects.map((p) => p.name) };
}

/** Newest modification time of the files that decide the test list. */
function fingerprint(root: string): number {
  let newest = 0;
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else newest = Math.max(newest, fs.statSync(full).mtimeMs);
    }
  };
  walk(path.join(root, 'tests'));
  const config = path.join(root, 'playwright.config.ts');
  if (fs.existsSync(config)) newest = Math.max(newest, fs.statSync(config).mtimeMs);
  return newest;
}

export class TestLister {
  private cache: { fp: number; value: TestList } | null = null;
  private pending: Promise<TestList> | null = null;
  lastError: string | null = null;
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  /** Cached until a file under tests/ or playwright.config.ts changes. */
  async get(): Promise<TestList> {
    const fp = fingerprint(this.root);
    if (this.cache && this.cache.fp === fp) return this.cache.value;
    if (this.pending) return this.pending;
    this.pending = this.list()
      .then((value) => {
        this.cache = { fp, value };
        this.lastError = null;
        return value;
      })
      .catch((err: unknown) => {
        this.lastError = (err as Error).message.split('\n')[0].slice(0, 300);
        throw err;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  private async list(): Promise<TestList> {
    const cli = path.join(this.root, 'node_modules', '@playwright', 'test', 'cli.js');
    if (!fs.existsSync(cli))
      throw new Error('Playwright is not installed in the repository (run npm install at the root).');
    const { stdout } = await run(process.execPath, [cli, 'test', '--list', '--reporter=json'], {
      cwd: this.root,
      timeout: 60_000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    const report = JSON.parse(stdout) as JsonReport;
    const errors = (report.errors ?? []).map((e) => e.message ?? '').filter(Boolean);
    if (errors.length) throw new Error(`Playwright could not list the tests: ${errors[0].split('\n')[0]}`);
    return { ...parseTestList(report, this.root), listedAt: new Date().toISOString() };
  }
}
