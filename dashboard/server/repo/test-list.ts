// The tests that exist, per project, as Playwright itself sees them: `playwright test --list --reporter=json`.
// Listing loads playwright.config.ts but runs no test and no globalSetup, so allure-results/ and the shared demo
// data are untouched. The JSON reporter is used only for this listing, never for a run.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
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

/**
 * What decides the test list: every file under tests/ and playwright.config.ts, by path, size and modification time.
 * Adding, removing, renaming or editing any of them changes it. Exported for tests.
 */
export function fingerprint(root: string): string {
  const hash = createHash('sha256');
  const add = (full: string) => {
    const s = fs.statSync(full);
    hash.update(`${path.relative(root, full)}\0${s.size}\0${s.mtimeMs}\n`);
  };
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else add(full);
    }
  };
  walk(path.join(root, 'tests'));
  const config = path.join(root, 'playwright.config.ts');
  if (fs.existsSync(config)) add(config);
  return hash.digest('hex');
}

export class TestLister {
  private cache: { fp: string; value: TestList } | null = null;
  private pending: Promise<TestList> | null = null;
  lastError: string | null = null;
  private readonly root: string;
  private readonly cacheFile: string | null;

  /**
   * `cacheFile` keeps the last listing on disk with its fingerprint, so a restart with unchanged tests answers at once
   * instead of starting Playwright. It is only reused when the fingerprint still matches.
   */
  constructor(root: string, cacheFile: string | null = null) {
    this.root = root;
    this.cacheFile = cacheFile;
  }

  /** Cached until a file under tests/ or playwright.config.ts changes. */
  async get(): Promise<TestList> {
    const fp = fingerprint(this.root);
    if (this.cache && this.cache.fp === fp) return this.cache.value;
    if (!this.cache) {
      const saved = this.readSaved();
      if (saved && saved.fp === fp) {
        this.cache = saved;
        return saved.value;
      }
    }
    if (this.pending) return this.pending;
    this.pending = this.list()
      .then((value) => {
        this.cache = { fp, value };
        this.lastError = null;
        this.save(this.cache);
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

  private readSaved(): { fp: string; value: TestList } | null {
    if (!this.cacheFile || !fs.existsSync(this.cacheFile)) return null;
    try {
      const s = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as { fp?: unknown; value?: TestList };
      if (typeof s.fp !== 'string' || !s.value || !Array.isArray(s.value.tests) || !Array.isArray(s.value.projects))
        return null;
      return { fp: s.fp, value: s.value };
    } catch {
      return null; // unreadable: list again
    }
  }

  private save(entry: { fp: string; value: TestList }) {
    if (!this.cacheFile) return;
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      const tmp = `${this.cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(entry));
      fs.renameSync(tmp, this.cacheFile);
    } catch {
      // The cache only saves time; failing to write it changes nothing else.
    }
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
