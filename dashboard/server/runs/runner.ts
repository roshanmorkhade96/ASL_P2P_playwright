// The guarded "run tests" control. Nothing here runs unless a person asks for it on the Test Execution Center:
// - only cases that are Approved or Automated, and only their tests in one chosen project;
// - a fixed argument list built here (no shell, no free text from the request reaches the command line);
// - tests that change shared demo data (@creates-data, @isolated) are excluded unless the request allows them and
//   confirms the exact list the preview showed;
// - one run at a time, and none while another run is writing allure-results/;
// - only when the dashboard listens on this machine.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DashboardRunInfo,
  LinkedTest,
  RunnerCase,
  RunnerState,
  RunPlan,
  TestCaseSummary,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { redact } from '../integrations.ts';
import { CASE_ID, leadingCaseId } from '../repo/cases.ts';
import type { RunIngestor } from './ingest.ts';

export const DATA_TAGS = ['@creates-data', '@isolated'];
const AUTOMATABLE = new Set(['Approved', 'Automated']);
const MAX_CASES = 300;
const OUTPUT_LINES = 300;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

export interface RunRequest {
  project: string;
  caseIds: string[];
  allowDataChanges: boolean;
}

export interface StartRequest extends RunRequest {
  confirm: boolean;
  /** Titles of the data-changing tests, exactly as the preview listed them (required when allowDataChanges). */
  confirmDataTests: string[];
}

export interface RunnerDeps {
  db: Db;
  root: string;
  ingestor: RunIngestor;
  env: NodeJS.ProcessEnv;
  enabled: boolean;
  disabledReason: string | null;
  git: () => Promise<{ branch: string | null; headSha: string | null }>;
  audit: (action: string, subject: string | null, newState: string | null, detail: string | null) => void;
  /** Tests replace the Playwright CLI with a script; the default is the repository's own @playwright/test. */
  command?: { executable: string; prefixArgs: string[] };
  spawnImpl?: typeof spawn;
}

// The test list reports tags without the '@' ("creates-data"); --grep-invert matches them with it.
const changesData = (t: LinkedTest) => t.tags.some((tag) => DATA_TAGS.includes(`@${tag.replace(/^@/, '')}`));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Cases that may be run, with their tests (from the Playwright list). */
export function runnableCases(cases: TestCaseSummary[]): RunnerCase[] {
  return cases
    .filter((c) => AUTOMATABLE.has(c.status ?? '') && c.linkedTests.length > 0)
    .map((c) => ({
      caseId: c.id,
      title: c.title,
      feature: c.feature,
      priority: c.priority,
      status: c.status!,
      tests: c.linkedTests.map((t) => ({
        title: t.title,
        file: t.file,
        projects: t.projects,
        changesData: changesData(t),
      })),
    }));
}

/** A Requirement Studio ID in a case's "Requirement:" field (e.g. "REQ-2026-001"), or null. */
const studioReqId = (requirement: string | null | undefined) =>
  requirement?.match(/\bREQ-\d{4}-\d{3,6}\b/)?.[0] ?? null;

/**
 * The URL the selected cases run against: their requirement's Application URL, or null for .env's BASE_URL.
 * One run has one BASE_URL, so cases whose requirements point at different builds are refused together.
 */
export function runBaseUrl(
  caseIds: string[],
  cases: TestCaseSummary[],
  appUrlOf: ((reqId: string) => string | null) | undefined,
): string | null {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const groups = new Map<string, string[]>(); // URL ('' = .env) -> case IDs
  for (const id of caseIds) {
    const reqId = studioReqId(byId.get(id)?.requirement);
    const url = (reqId && appUrlOf?.(reqId)) || '';
    groups.set(url, [...(groups.get(url) ?? []), id]);
  }
  if (groups.size > 1)
    throw new HttpError(
      400,
      `these cases are tested against different Application URLs; run them separately: ${[...groups]
        .map(
          ([url, ids]) =>
            `${url || 'BASE_URL from .env'} (${ids.slice(0, 5).join(', ')}${ids.length > 5 ? ', …' : ''})`,
        )
        .join('; ')}`,
    );
  return [...groups.keys()][0] || null;
}

/** Validate a request and say exactly what would run. Throws 400 with the reason when the request is not allowed. */
export function planRun(
  req: unknown,
  cases: TestCaseSummary[],
  projects: string[],
  tests: LinkedTest[],
  appUrlOf?: (reqId: string) => string | null,
): RunPlan {
  if (!req || typeof req !== 'object') throw new HttpError(400, 'expected a JSON object');
  const r = req as Record<string, unknown>;
  const project = r.project;
  if (typeof project !== 'string' || !projects.includes(project))
    throw new HttpError(400, `project must be one of: ${projects.join(', ')}`);
  if (!Array.isArray(r.caseIds) || r.caseIds.length === 0) throw new HttpError(400, 'choose at least one case');
  if (r.caseIds.length > MAX_CASES) throw new HttpError(400, `at most ${MAX_CASES} cases per run`);
  const caseIds = [...new Set(r.caseIds.map(String))].sort();
  const bad = caseIds.filter((id) => !CASE_ID.test(id));
  if (bad.length) throw new HttpError(400, `not a case ID: ${bad.slice(0, 5).join(', ')}`);
  const allowData = r.allowDataChanges === true;

  const byId = new Map(cases.map((c) => [c.id, c]));
  const notRunnable = caseIds.filter((id) => !AUTOMATABLE.has(byId.get(id)?.status ?? ''));
  if (notRunnable.length)
    throw new HttpError(
      400,
      `only Approved or Automated cases can be run: ${notRunnable
        .slice(0, 8)
        .map((id) => `${id} (${byId.get(id)?.status ?? 'not found'})`)
        .join(', ')}`,
    );

  const selected = new Set(caseIds);
  const inProject = tests.filter((t) => t.projects.includes(project) && selected.has(leadingCaseId(t.title) ?? ''));
  const dataTests = inProject.filter(changesData);
  const toRun = allowData ? inProject : inProject.filter((t) => !changesData(t));
  const withoutTests = caseIds.filter((id) => !inProject.some((t) => leadingCaseId(t.title) === id));

  const warnings: string[] = [];
  if (withoutTests.length) warnings.push(`No test in project ${project} for: ${withoutTests.join(', ')}.`);
  if (!allowData && dataTests.length)
    warnings.push(
      `${dataTests.length} test(s) change shared demo data and are left out. Allow data changes to include them.`,
    );
  if (allowData && dataTests.length)
    warnings.push(
      `${dataTests.length} test(s) create or change records on the shared demo environment that other people use. They cannot be undone from here.`,
    );
  warnings.push(
    'A run clears allure-results/ and rewrites playwright-report/ and reports/ (the previous run is kept in the dashboard).',
  );
  if (!toRun.length) throw new HttpError(400, `nothing to run: ${warnings[0]}`);
  const baseUrl = runBaseUrl(caseIds, cases, appUrlOf);
  if (baseUrl)
    warnings.unshift(`Runs against ${baseUrl} (the requirement's Application URL), not the BASE_URL in .env.`);

  return {
    baseUrl,
    project,
    caseIds,
    command: commandLine(argsFor({ project, caseIds, allowDataChanges: allowData })),
    tests: toRun.map((t) => ({ title: t.title, file: t.file, changesData: changesData(t) })),
    excludedDataTests: allowData ? [] : dataTests.map((t) => ({ title: t.title, file: t.file })),
    dataTests: allowData ? dataTests.map((t) => ({ title: t.title, file: t.file })) : [],
    warnings,
  };
}

/** The Playwright arguments. Case IDs are validated before they get here; they are escaped all the same. */
export function argsFor(r: RunRequest): string[] {
  const ids = r.caseIds.map(escapeRe).join('|');
  const args = ['test', `--project=${r.project}`, '--no-deps', `--grep=(?:^|\\s)(?:${ids})(?![\\w-])`];
  if (!r.allowDataChanges) args.push(`--grep-invert=${DATA_TAGS.join('|')}`);
  return args;
}

export const commandLine = (args: string[]) =>
  `npx playwright ${args.map((a) => (/[\s|()?]/.test(a) ? `"${a}"` : a)).join(' ')}`;

export class TestRunner extends EventEmitter<{ update: [{ dashboardRunId: string; status: string; at: string }] }> {
  private readonly deps: RunnerDeps;
  private child: ChildProcess | null = null;
  private active: DashboardRunInfo | null = null;
  private output: string[] = [];
  private cancelled = false;

  constructor(deps: RunnerDeps) {
    super();
    this.deps = deps;
    // A run that was active when the dashboard last stopped: its outcome was never observed.
    deps.db
      .prepare(
        `UPDATE dashboard_run SET status = 'cancelled', ended_at = COALESCE(ended_at, ?),
           error = 'the dashboard stopped while this run was active; its outcome was not observed' WHERE status = 'running'`,
      )
      .run(new Date().toISOString());
  }

  state(): RunnerState {
    const last = this.deps.db.prepare('SELECT * FROM dashboard_run ORDER BY requested_at DESC LIMIT 1').get() as
      Record<string, unknown> | undefined;
    return {
      enabled: this.deps.enabled,
      reason: this.deps.disabledReason,
      projects: [],
      active: this.active ? { ...this.active, output: [...this.output] } : null,
      last: last && !this.active ? fromRow(last) : null,
      externalRunActive: !this.active && this.deps.ingestor.externalRunActive(),
    };
  }

  async start(req: StartRequest, plan: RunPlan): Promise<DashboardRunInfo> {
    if (!this.deps.enabled) throw new HttpError(403, this.deps.disabledReason ?? 'running tests is disabled');
    if (req.confirm !== true) throw new HttpError(400, 'confirm must be true');
    if (this.active) throw new HttpError(409, 'a run started from the dashboard is still active');
    if (this.deps.ingestor.externalRunActive())
      throw new HttpError(409, 'another test run is writing allure-results/ right now; wait for it to finish');
    if (plan.dataTests.length) {
      const confirmed = new Set(Array.isArray(req.confirmDataTests) ? req.confirmDataTests.map(String) : []);
      const missing = plan.dataTests.filter((t) => !confirmed.has(t.title));
      if (missing.length || confirmed.size !== plan.dataTests.length)
        throw new HttpError(400, 'confirm the exact list of data-changing tests shown in the preview');
    }

    const args = argsFor({ project: plan.project, caseIds: plan.caseIds, allowDataChanges: plan.dataTests.length > 0 });
    const cmd = this.deps.command ?? {
      executable: process.execPath,
      prefixArgs: [path.join(this.deps.root, 'node_modules', '@playwright', 'test', 'cli.js')],
    };
    if (!this.deps.command && !fs.existsSync(cmd.prefixArgs[0]))
      throw new HttpError(503, 'Playwright is not installed at the repository root (npm ci)');

    const git = await this.deps.git().catch(() => ({ branch: null, headSha: null }));
    const id = `dr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const info: DashboardRunInfo = {
      dashboardRunId: id,
      status: 'running',
      requestedAt: now,
      startedAt: now,
      endedAt: null,
      exitCode: null,
      project: plan.project,
      caseIds: plan.caseIds,
      allowData: plan.dataTests.length > 0,
      command: commandLine(args),
      output: [],
      runId: null,
      error: null,
    };
    this.deps.db
      .prepare(
        `INSERT INTO dashboard_run (dashboard_run_id, requested_at, started_at, status, project, case_ids_json, allow_data, args_json, branch, commit_sha)
         VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        now,
        now,
        plan.project,
        JSON.stringify(plan.caseIds),
        info.allowData ? 1 : 0,
        JSON.stringify(args),
        git.branch,
        git.headSha,
      );
    this.deps.audit(
      'tests.run.start',
      id,
      'running',
      `${info.command} · ${plan.tests.length} test(s) · data changes ${info.allowData ? `ALLOWED (${plan.dataTests.length})` : 'excluded'}${plan.baseUrl ? ` · against ${plan.baseUrl}` : ''}`,
    );

    const env: NodeJS.ProcessEnv = { ...this.deps.env, FORCE_COLOR: '0', NO_COLOR: '1' };
    delete env.DASHBOARD_TOKEN;
    // Wins over .env (src/config/env.ts never overrides a set variable); the run then records this URL as its base URL.
    if (plan.baseUrl) env.BASE_URL = plan.baseUrl;
    this.output = [];
    this.cancelled = false;
    this.active = info;
    this.deps.ingestor.paused = true;
    const child = (this.deps.spawnImpl ?? spawn)(cmd.executable, [...cmd.prefixArgs, ...args], {
      cwd: this.deps.root,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    let partial = '';
    const onData = (chunk: Buffer) => {
      const text = partial + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const l of lines) this.pushLine(l);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (err) => this.finish('failed-to-start', null, err.message, git));
    child.on('close', (code) => {
      if (partial) this.pushLine(partial);
      this.finish(this.cancelled ? 'cancelled' : 'finished', code, null, git);
    });
    this.emit('update', { dashboardRunId: id, status: 'running', at: now });
    return { ...info };
  }

  cancel(): DashboardRunInfo {
    if (!this.active || !this.child?.pid) throw new HttpError(409, 'no run started from the dashboard is active');
    this.cancelled = true;
    const pid = this.child.pid;
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => undefined);
    else this.child.kill('SIGTERM');
    this.deps.audit('tests.run.cancel', this.active.dashboardRunId, 'cancelling', null);
    return { ...this.active, output: [...this.output] };
  }

  private pushLine(line: string) {
    const clean = redact(line.replace(ANSI, ''), this.deps.env).slice(0, 500);
    if (!clean.trim()) return;
    this.output.push(clean);
    if (this.output.length > OUTPUT_LINES) this.output.splice(0, this.output.length - OUTPUT_LINES);
  }

  private finish(
    status: DashboardRunInfo['status'],
    exitCode: number | null,
    error: string | null,
    git: { branch: string | null; headSha: string | null },
  ) {
    const info = this.active;
    if (!info) return; // 'error' and 'close' can both fire
    this.active = null;
    this.child = null;
    this.deps.ingestor.paused = false;
    let runId: string | null = null;
    let note = error ? redact(error, this.deps.env).slice(0, 300) : null;
    if (status !== 'failed-to-start') {
      try {
        const outcome = this.deps.ingestor.ingest({
          force: true,
          dashboardRun: {
            dashboardRunId: info.dashboardRunId,
            branch: git.branch,
            commitSha: git.headSha,
            interrupted: status === 'cancelled',
          },
        });
        if (outcome.state === 'recorded' || outcome.state === 'unchanged') runId = outcome.runId;
        else note = `no results recorded: ${outcome.state === 'ignored' ? outcome.reason : outcome.state}`;
      } catch (err) {
        note = `results could not be read: ${(err as Error).message.split('\n')[0]}`;
      }
    }
    const ended = new Date().toISOString();
    this.deps.db
      .prepare(
        `UPDATE dashboard_run SET status = ?, ended_at = ?, exit_code = ?, run_id = ?, output_tail = ?, error = ? WHERE dashboard_run_id = ?`,
      )
      .run(status, ended, exitCode, runId, JSON.stringify(this.output), note, info.dashboardRunId);
    this.deps.audit(
      'tests.run.end',
      info.dashboardRunId,
      status,
      `exit ${exitCode ?? '—'}${runId ? ` · ${runId}` : ''}${note ? ` · ${note}` : ''}`,
    );
    this.emit('update', { dashboardRunId: info.dashboardRunId, status, at: ended });
  }
}

function fromRow(r: Record<string, unknown>): DashboardRunInfo {
  const list = (v: unknown) => {
    try {
      return JSON.parse(typeof v === 'string' ? v : '[]') as string[];
    } catch {
      return [];
    }
  };
  return {
    dashboardRunId: String(r.dashboard_run_id),
    status: r.status as DashboardRunInfo['status'],
    requestedAt: String(r.requested_at),
    startedAt: (r.started_at as string) ?? null,
    endedAt: (r.ended_at as string) ?? null,
    exitCode: (r.exit_code as number) ?? null,
    project: String(r.project),
    caseIds: list(r.case_ids_json),
    allowData: r.allow_data === 1,
    command: commandLine(list(r.args_json)),
    output: list(r.output_tail),
    runId: (r.run_id as string) ?? null,
    error: (r.error as string) ?? null,
  };
}
