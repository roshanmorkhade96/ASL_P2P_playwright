// Quality checks on the repository as it is now, started by a person (never on page load). One run at a time.
// Each check is a fixed command or a read-only scan; nothing from the request reaches a command line, and no check
// runs a test or touches the shared demo data (test discovery only lists tests, with the JSON reporter).
//   typecheck   node <repo>/node_modules/typescript/bin/tsc --noEmit
//   lint        node <repo>/node_modules/oxlint/bin/oxlint --type-aware --deny-warnings
//   discovery   playwright test --list --reporter=json (through the test lister)
//   mapping     node scripts/check-cases.mjs (every test maps to an approved case)
//   duplicates  duplicate test titles in one file, duplicate case IDs in test-cases/
//   framework   CLAUDE.md rules: specs import from @fixtures, no raw selectors or `new XxxPage` in specs, no
//               waitForTimeout / networkidle, test titles start with a case ID, no XPath in page objects
// The run records which code files differed from HEAD and their content at the start; if any changes during the run,
// the run is marked as an error, so a result always belongs to the exact content it checked.
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- plain JS module from the framework, typed by its JSDoc only
import { loadCatalog } from '../../../scripts/case-catalog.mjs';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { redact } from '../integrations.ts';
import { changedCodeFiles, workingHash } from '../repo/git-index.ts';
import type { TestList } from '../repo/test-list.ts';

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const MAX_OUTPUT = 20_000;

export type CheckStatus = 'pending' | 'running' | 'passed' | 'failed' | 'warning' | 'error' | 'skipped';
export interface Finding {
  file: string;
  line: number | null;
  message: string;
}
interface CheckResult {
  status: CheckStatus;
  summary: string;
  output?: string;
  findings?: Finding[];
}

export const CHECKS = [
  { key: 'typecheck', label: 'TypeScript typecheck' },
  { key: 'lint', label: 'Lint (oxlint)' },
  { key: 'discovery', label: 'Test discovery' },
  { key: 'mapping', label: 'Test-case mapping' },
  { key: 'duplicates', label: 'Duplicate test and case IDs' },
  { key: 'framework', label: 'Page Object and framework rules' },
] as const;
export type CheckKey = (typeof CHECKS)[number]['key'];

export interface QualityDeps {
  db: Db;
  root: string;
  env: NodeJS.ProcessEnv;
  listTests: () => Promise<TestList>;
  /** Tests replace the command checks. */
  exec?: (file: string, args: string[]) => Promise<{ code: number; output: string }>;
}

function defaultExec(root: string, env: NodeJS.ProcessEnv) {
  return (file: string, args: string[]) =>
    new Promise<{ code: number; output: string }>((resolve) => {
      execFile(
        file,
        args,
        {
          cwd: root,
          timeout: 300_000,
          maxBuffer: 32 * 1024 * 1024,
          windowsHide: true,
          env: { ...env, FORCE_COLOR: '0', NO_COLOR: '1' },
        },
        (err, stdout, stderr) => {
          const code = err
            ? typeof (err as { code?: unknown }).code === 'number'
              ? (err as { code: number }).code
              : 1
            : 0;
          resolve({ code, output: `${stdout}${stderr}` });
        },
      );
    });
}

const clean = (s: string, env: NodeJS.ProcessEnv) => {
  const t = redact(s.replace(ANSI, ''), env).trim();
  return t.length > MAX_OUTPUT ? `${t.slice(0, MAX_OUTPUT)}\n… (cut at ${MAX_OUTPUT} characters)` : t;
};

function walk(dir: string, root: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, root, out);
    else out.push(path.relative(root, full).split(path.sep).join('/'));
  }
  return out;
}

/** The framework rules from CLAUDE.md, as a line scan. Exported for tests. */
export function frameworkFindings(root: string): Finding[] {
  const out: Finding[] = [];
  const add = (file: string, line: number, message: string) => out.push({ file, line, message });
  for (const f of walk(path.join(root, 'tests'), root).filter(
    (x) => x.endsWith('.spec.ts') && x !== 'tests/seed.spec.ts',
  )) {
    const lines = fs.readFileSync(path.join(root, f), 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => {
      const n = i + 1;
      if (/from\s+['"]@playwright\/test['"]/.test(l))
        add(f, n, "imports from '@playwright/test'; specs import test and expect from '@fixtures'");
      if (/\bpage\.(locator|getBy\w+|\$\$?)\(/.test(l)) add(f, n, 'raw selector in a spec; use a page object locator');
      if (/\bnew\s+[A-Z]\w*Page\s*\(/.test(l)) add(f, n, 'constructs a page object in a spec; use its fixture');
      if (/waitForTimeout\s*\(/.test(l)) add(f, n, 'waitForTimeout; use web-first assertions');
      if (/['"]networkidle['"]/.test(l)) add(f, n, "'networkidle'; use web-first assertions");
      const title = l.match(/\btest(?:\.(?:only|skip|fixme|fail))?\(\s*['"`]([^'"`]*)['"`]/);
      if (title && !/^[A-Z][A-Z0-9]{1,9}-\d{2,}\b/.test(title[1]))
        add(f, n, `test title "${title[1].slice(0, 60)}" does not start with a case ID`);
      if (/\btest\.only\(/.test(l)) add(f, n, 'test.only left in a spec');
    });
  }
  for (const f of walk(path.join(root, 'src', 'pages'), root).filter((x) => x.endsWith('.ts'))) {
    const lines = fs.readFileSync(path.join(root, f), 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => {
      if (/locator\(\s*['"`](\/\/|xpath=)/.test(l))
        add(f, i + 1, 'XPath locator; use getByRole / getByLabel / getByTestId');
      if (/waitForTimeout\s*\(/.test(l)) add(f, i + 1, 'waitForTimeout in a page object');
    });
  }
  return out;
}

/** Duplicate test titles within one file and project, and case IDs defined twice. Exported for tests. */
export function duplicateFindings(root: string, list: TestList): Finding[] {
  const out: Finding[] = [];
  const seen = new Map<string, number>();
  for (const t of list.tests) {
    for (const p of t.projects.length ? t.projects : ['']) {
      const key = `${t.file}\u0000${p}\u0000${t.title}`;
      if (seen.has(key))
        out.push({
          file: t.file,
          line: t.line,
          message: `duplicate test title "${t.title}"${p ? ` in ${p}` : ''} (also line ${seen.get(key)})`,
        });
      else seen.set(key, t.line);
    }
  }
  if (fs.existsSync(path.join(root, 'test-cases'))) {
    const { problems } = (loadCatalog as (r: string) => { problems: string[] })(root);
    for (const p of problems.filter((x) => x.includes('is also defined in'))) {
      const m = p.match(/^(.+?):(\d+) (.*)$/);
      out.push({ file: m?.[1] ?? 'test-cases', line: m ? Number(m[2]) : null, message: m?.[3] ?? p });
    }
  }
  return out;
}

export class QualityRunner extends EventEmitter<{ update: [{ runId: number; status: string; at: string }] }> {
  private current: number | null = null;
  private readonly deps: QualityDeps;
  constructor(deps: QualityDeps) {
    super();
    this.deps = deps;
    // A run the dashboard was stopped in the middle of never finished: say so, never leave it "running".
    deps.db
      .prepare(
        "UPDATE quality_run SET status = 'error', note = 'The dashboard stopped during this run.', ended_at = ? WHERE status = 'running'",
      )
      .run(new Date().toISOString());
    deps.db.prepare("UPDATE quality_check SET status = 'skipped' WHERE status IN ('pending', 'running')").run();
  }

  get running() {
    return this.current;
  }

  /** Starts a run in the background and returns its ID. 409 while another run is going. */
  start(opts: { userId: number | null; reqId: string | null; headSha: string | null }): number {
    if (this.current !== null) throw new HttpError(409, `Quality run #${this.current} is still running.`);
    const { db, root } = this.deps;
    const at = new Date().toISOString();
    const files = changedCodeFiles(root);
    db.exec('BEGIN IMMEDIATE');
    let runId: number;
    try {
      runId = Number(
        db
          .prepare('INSERT INTO quality_run (req_id, status, head_sha, started_by, started_at) VALUES (?, ?, ?, ?, ?)')
          .run(opts.reqId, 'running', opts.headSha, opts.userId, at).lastInsertRowid,
      );
      const ins = db.prepare(
        'INSERT INTO quality_check (run_id, check_key, label, ordinal, status) VALUES (?, ?, ?, ?, ?)',
      );
      CHECKS.forEach((c, i) => ins.run(runId, c.key, c.label, i + 1, 'pending'));
      const f = db.prepare('INSERT INTO quality_run_file (run_id, path, content_hash) VALUES (?, ?, ?)');
      for (const p of files) f.run(runId, p, workingHash(root, p));
      db.prepare(
        `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, new_state, actor_user_id)
         VALUES (?, 'quality.start', COALESCE((SELECT display_name FROM app_user WHERE user_id = ?), 'dashboard-user'), 'human', 'dashboard', ?, ?, 'running', ?)`,
      ).run(at, opts.userId, opts.reqId, `quality run #${runId}`, opts.userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    this.current = runId;
    this.emit('update', { runId, status: 'running', at });
    void this.execute(runId, files).finally(() => {
      this.current = null;
    });
    return runId;
  }

  private async execute(runId: number, files: string[]) {
    const { db, root, env } = this.deps;
    const exec = this.deps.exec ?? defaultExec(root, env);
    // With the real commands, say plainly when a tool is missing; tests replace the commands.
    const missing = (p: string) => !this.deps.exec && !fs.existsSync(p);
    const node = process.execPath;
    const bin = (pkg: string, rel: string) => path.join(root, 'node_modules', pkg, rel);
    let list: TestList | null = null;

    const run: Record<CheckKey, () => Promise<CheckResult>> = {
      typecheck: async () => {
        if (missing(bin('typescript', 'bin/tsc')))
          return { status: 'error', summary: 'TypeScript is not installed in the repository.' };
        const r = await exec(node, [bin('typescript', 'bin/tsc'), '--noEmit']);
        const errors = (r.output.match(/error TS\d+/g) ?? []).length;
        return {
          status: r.code === 0 ? 'passed' : 'failed',
          summary: r.code === 0 ? 'No type errors.' : `${errors || 'Some'} type error(s).`,
          output: clean(r.output, env),
        };
      },
      lint: async () => {
        if (missing(bin('oxlint', 'bin/oxlint')))
          return { status: 'error', summary: 'oxlint is not installed in the repository.' };
        const r = await exec(node, [bin('oxlint', 'bin/oxlint'), '--type-aware', '--deny-warnings']);
        const m = r.output.match(/Found (\d+) warnings? and (\d+) errors?/);
        return {
          status: r.code === 0 ? 'passed' : 'failed',
          summary: m ? `${m[1]} warning(s), ${m[2]} error(s).` : r.code === 0 ? 'No problems.' : 'Lint failed.',
          output: clean(r.output, env),
        };
      },
      discovery: async () => {
        try {
          list = await this.deps.listTests();
          return {
            status: list.tests.length ? 'passed' : 'warning',
            summary: list.tests.length
              ? `${list.tests.length} test(s) in ${list.projects.length} project(s): ${list.projects.join(', ')}.`
              : 'Playwright lists no tests.',
          };
        } catch (err) {
          return { status: 'failed', summary: clean((err as Error).message.split('\n')[0], env) };
        }
      },
      mapping: async () => {
        const script = path.join(root, 'scripts', 'check-cases.mjs');
        if (missing(script)) return { status: 'error', summary: 'scripts/check-cases.mjs is missing.' };
        const r = await exec(node, [script]);
        const warnings = /Warnings? \(\d+\)/.test(r.output);
        return {
          status: r.code !== 0 ? 'failed' : warnings ? 'warning' : 'passed',
          summary:
            r.code !== 0
              ? 'Some tests do not map to an approved case.'
              : warnings
                ? 'Every test maps to an approved case, with warnings.'
                : 'Every test maps to an approved case.',
          output: clean(r.output, env),
        };
      },
      duplicates: async () => {
        if (!list) return { status: 'skipped', summary: 'Needs test discovery, which failed.' };
        const findings = duplicateFindings(root, list);
        return {
          status: findings.length ? 'failed' : 'passed',
          summary: findings.length ? `${findings.length} duplicate(s).` : 'No duplicates.',
          findings,
        };
      },
      framework: async () => {
        const findings = frameworkFindings(root);
        return {
          status: findings.length ? 'failed' : 'passed',
          summary: findings.length ? `${findings.length} rule break(s).` : 'Every rule holds.',
          findings,
        };
      },
    };

    const set = db.prepare(
      'UPDATE quality_check SET status = ?, summary = ?, output = ?, findings = ?, duration_ms = ? WHERE run_id = ? AND check_key = ?',
    );
    let status: 'passed' | 'failed' | 'error' = 'passed';
    let note: string | null = null;
    try {
      for (const c of CHECKS) {
        db.prepare("UPDATE quality_check SET status = 'running' WHERE run_id = ? AND check_key = ?").run(runId, c.key);
        this.emit('update', { runId, status: 'running', at: new Date().toISOString() });
        const t0 = Date.now();
        let r: CheckResult;
        try {
          r = await run[c.key]();
        } catch (err) {
          r = { status: 'error', summary: clean((err as Error).message.split('\n')[0], env) };
        }
        set.run(
          r.status,
          r.summary,
          r.output ?? null,
          r.findings ? JSON.stringify(r.findings.slice(0, 500)) : null,
          Date.now() - t0,
          runId,
          c.key,
        );
        if (r.status === 'failed') status = 'failed';
        if (r.status === 'error' && status === 'passed') status = 'error';
      }
      const now = changedCodeFiles(root);
      const same =
        now.length === files.length &&
        now.every((p) => {
          const row = db
            .prepare('SELECT content_hash FROM quality_run_file WHERE run_id = ? AND path = ?')
            .get(runId, p) as { content_hash: string } | undefined;
          return row?.content_hash === workingHash(root, p);
        });
      if (!same) {
        status = 'error';
        note = 'Code files changed during the run; run the checks again.';
      }
    } catch (err) {
      status = 'error';
      note = clean((err as Error).message.split('\n')[0], env);
    }
    const at = new Date().toISOString();
    db.prepare('UPDATE quality_run SET status = ?, note = ?, ended_at = ? WHERE run_id = ?').run(
      status,
      note,
      at,
      runId,
    );
    this.emit('update', { runId, status, at });
  }
}

export function qualityRunView(db: Db, runId: number) {
  const r = db
    .prepare(
      `SELECT q.*, u.display_name FROM quality_run q LEFT JOIN app_user u ON u.user_id = q.started_by WHERE q.run_id = ?`,
    )
    .get(runId) as
    | {
        run_id: number;
        req_id: string | null;
        status: string;
        note: string | null;
        head_sha: string | null;
        started_at: string;
        ended_at: string | null;
        display_name: string | null;
      }
    | undefined;
  if (!r) return null;
  const checks = (
    db.prepare('SELECT * FROM quality_check WHERE run_id = ? ORDER BY ordinal').all(runId) as {
      check_key: string;
      label: string;
      status: CheckStatus;
      summary: string | null;
      output: string | null;
      findings: string | null;
      duration_ms: number | null;
    }[]
  ).map((c) => ({
    key: c.check_key,
    label: c.label,
    status: c.status,
    summary: c.summary,
    output: c.output,
    findings: c.findings ? (JSON.parse(c.findings) as Finding[]) : [],
    durationMs: c.duration_ms,
  }));
  const files = (
    db.prepare('SELECT path, content_hash FROM quality_run_file WHERE run_id = ? ORDER BY path').all(runId) as {
      path: string;
      content_hash: string;
    }[]
  ).map((f) => ({ path: f.path, contentHash: f.content_hash }));
  return {
    runId: r.run_id,
    reqId: r.req_id,
    status: r.status as 'running' | 'passed' | 'failed' | 'error',
    note: r.note,
    headSha: r.head_sha,
    startedBy: r.display_name,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    checks,
    files,
  };
}

export function qualityRuns(db: Db, limit = 20) {
  return (
    db.prepare('SELECT run_id FROM quality_run ORDER BY run_id DESC LIMIT ?').all(limit) as { run_id: number }[]
  ).map((r) => qualityRunView(db, r.run_id)!);
}
