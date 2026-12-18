// Snapshots the run in allure-results/ into SQLite, so run history survives the next run (which clears the folder).
// - Only a finished run is read: the result files must have been quiet for `quietMs` (or the dashboard's own run
//   has exited). A `playwright test --list` leftover (all skipped, zero duration) is never recorded as a run.
// - A run is identified by its attempts' uuids: re-reading the same files changes nothing, and a run that gained
//   results (read early, or appended to) is updated in place instead of being recorded twice.
// - Context (trigger, branch, commit) comes from evidence only: the dashboard's own launch, or an agent event for a
//   recorded `playwright test` command. Otherwise it is left empty and the note says why.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import { redact } from '../integrations.ts';
import { refreshSignatures } from '../failures/store.ts';
import {
  groupAttempts,
  isPhantom,
  looksLikeListing,
  mergeRuntime,
  readAllureDir,
  type Attempt,
  type GroupedResult,
  type RuntimeInfo,
} from './allure.ts';

export interface DashboardRunContext {
  dashboardRunId: string;
  branch: string | null;
  commitSha: string | null;
  interrupted: boolean;
}

export type IngestOutcome =
  | { state: 'empty' }
  | { state: 'in-progress'; quietForMs: number }
  | { state: 'ignored'; reason: string }
  | { state: 'unchanged'; runId: string }
  | { state: 'recorded'; runId: string; created: boolean; results: number };

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const clean = (s: string | null, max: number, env: NodeJS.ProcessEnv) =>
  s ? redact(s.replace(ANSI, ''), env).slice(0, max) : null;
const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);

function attachmentKind(type: string, name: string): string {
  if (type.startsWith('image/')) return 'screenshot';
  if (type.startsWith('video/')) return 'video';
  if (type === 'application/zip' || /trace/i.test(name)) return 'trace';
  if (/error-context/i.test(name) || type === 'text/markdown') return 'error-context';
  return 'other';
}

export interface RunWrite {
  runId: string;
  source: 'local' | 'github-actions';
  startedMs: number | null;
  endedMs: number | null;
  environment: string | null;
  baseUrl: string | null;
  branch: string | null;
  commit: string | null;
  trigger: string;
  ciRunUrl: string | null;
  interrupted: boolean;
  note: string | null;
  workflowId: string | null;
  dashboardRunId: string | null;
  hash: string;
  results: GroupedResult[];
  /** Where an attachment can be found, as a repo-relative path; null = not kept (e.g. inside a CI artifact). */
  evidence: (source: string) => string | null;
  ingestedAt: string;
  /** What each browser project ran on (v2 Phase 7); empty when the run did not record it. */
  runtime?: RuntimeInfo[];
}

/** Replaces a run's record in one transaction: the run row, its results, attempts and evidence references. */
export function writeRun(db: Db, env: NodeJS.ProcessEnv, w: RunWrite): void {
  const { runId, results } = w;
  const counts = { total: results.length, passed: 0, failed: 0, broken: 0, skipped: 0, flaky: 0 };
  for (const r of results) {
    const st = r.final.status;
    if (st === 'passed') counts.passed++;
    else if (st === 'failed') counts.failed++;
    else if (st === 'broken') counts.broken++;
    else counts.skipped++;
    if (r.flaky) counts.flaky++;
  }
  const projects = [...new Set(results.map((r) => r.project))].sort();
  db.exec('BEGIN');
  try {
    for (const t of ['report_artifact', 'test_attempt', 'test_result', 'run_runtime'])
      db.prepare(`DELETE FROM ${t} WHERE run_id = ?`).run(runId);
    db.prepare(
      `INSERT INTO test_run (run_id, source, started_at, ended_at, duration_ms, environment, base_url, branch, commit_sha, trigger,
         ci_run_url, total, passed, failed, broken, skipped, flaky, ingested_at, status, projects_json, context_note, workflow_id,
         dashboard_run_id, attempts_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (run_id) DO UPDATE SET source = excluded.source, started_at = excluded.started_at, ended_at = excluded.ended_at,
         duration_ms = excluded.duration_ms, environment = excluded.environment, base_url = excluded.base_url,
         branch = excluded.branch, commit_sha = excluded.commit_sha, trigger = excluded.trigger, ci_run_url = excluded.ci_run_url,
         total = excluded.total, passed = excluded.passed, failed = excluded.failed, broken = excluded.broken,
         skipped = excluded.skipped, flaky = excluded.flaky, ingested_at = excluded.ingested_at, status = excluded.status,
         projects_json = excluded.projects_json, context_note = excluded.context_note, workflow_id = excluded.workflow_id,
         dashboard_run_id = excluded.dashboard_run_id, attempts_hash = excluded.attempts_hash`,
    ).run(
      runId,
      w.source,
      iso(w.startedMs),
      iso(w.endedMs),
      w.startedMs !== null && w.endedMs !== null ? w.endedMs - w.startedMs : null,
      w.environment,
      w.baseUrl,
      w.branch,
      w.commit,
      w.trigger,
      w.ciRunUrl,
      counts.total,
      counts.passed,
      counts.failed,
      counts.broken,
      counts.skipped,
      counts.flaky,
      w.ingestedAt,
      w.interrupted ? 'interrupted' : 'complete',
      JSON.stringify(projects),
      w.note,
      w.workflowId,
      w.dashboardRunId,
      w.hash,
    );
    const insResult = db.prepare(
      `INSERT INTO test_result (run_id, case_id, title, spec_file, project, status, attempts, duration_ms, error_message,
         error_stack, history_key, started_at, tags_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insAttempt = db.prepare(
      `INSERT OR REPLACE INTO test_attempt (uuid, run_id, result_id, status, started_at, ended_at, duration_ms, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insArtifact = db.prepare(
      `INSERT INTO report_artifact (run_id, result_id, kind, location, available, checked_at) VALUES (?, ?, ?, ?, 1, ?)`,
    );
    const dur = (a: Attempt) => (a.start !== null && a.stop !== null ? a.stop - a.start : null);
    for (const r of results) {
      const f = r.final;
      const res = insResult.run(
        runId,
        r.caseId,
        r.title,
        r.specFile,
        r.project,
        f.status,
        r.attempts.length,
        dur(f),
        clean(f.message?.split('\n').find((l) => l.trim()) ?? null, 500, env),
        clean(f.trace ?? f.message, 8000, env),
        r.historyKey,
        iso(f.start),
        JSON.stringify(r.tags),
      );
      const resultId = Number(res.lastInsertRowid);
      for (const a of r.attempts) {
        insAttempt.run(
          a.uuid,
          runId,
          resultId,
          a.status,
          iso(a.start),
          iso(a.stop),
          dur(a),
          clean(a.message?.split('\n')[0] ?? null, 300, env),
        );
        for (const att of a.attachments) {
          const location = w.evidence(att.source);
          if (location) insArtifact.run(runId, resultId, attachmentKind(att.type, att.name), location, w.ingestedAt);
        }
      }
    }
    const insRuntime = db.prepare(
      `INSERT OR REPLACE INTO run_runtime (run_id, project, browser_name, browser_version, channel, playwright_version, node_version,
         os, viewport, is_mobile, device_scale_factor, environment, base_url, app_version, captured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of mergeRuntime(w.runtime ?? []))
      insRuntime.run(
        runId,
        r.project,
        r.browserName,
        r.browserVersion,
        r.channel,
        r.playwrightVersion,
        r.nodeVersion,
        r.os,
        r.viewport,
        r.isMobile === null ? null : r.isMobile ? 1 : 0,
        r.deviceScaleFactor,
        r.environment,
        clean(r.baseUrl, 300, env),
        r.appVersion,
        r.capturedAt,
      );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export class RunIngestor extends EventEmitter<{ update: [{ runId: string; at: string }] }> {
  readonly resultsDir: string;
  private readonly db: Db;
  private readonly env: NodeJS.ProcessEnv;
  private readonly quietMs: number;
  private timer: NodeJS.Timeout | null = null;
  private lastSignature = '';
  lastOutcome: IngestOutcome | null = null;
  lastError: string | null = null;
  signatureError: string | null = null;
  /** While the dashboard's own run is active, polling leaves the folder alone. */
  paused = false;

  constructor(db: Db, root: string, opts: { quietMs?: number; env?: NodeJS.ProcessEnv } = {}) {
    super();
    this.db = db;
    this.resultsDir = path.join(root, 'allure-results');
    this.env = opts.env ?? process.env;
    this.quietMs = opts.quietMs ?? 20_000;
  }

  start(intervalMs = 5000): void {
    this.refreshSignatures(); // classifies results recorded before signatures existed (or under older rules)
    this.poll();
    this.timer = setInterval(() => this.poll(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Ingest when the folder changed since the last look, or is still settling. */
  poll(): void {
    if (this.paused) return;
    try {
      const dir = readAllureDir(this.resultsDir);
      const signature = `${dir.attempts.length}:${dir.newestMtimeMs}`;
      if (signature === this.lastSignature && this.lastOutcome?.state !== 'in-progress') return;
      this.lastSignature = signature;
      this.ingest();
    } catch (err) {
      this.lastError = (err as Error).message.split('\n')[0].slice(0, 300);
    }
  }

  /** Failure signatures follow the recorded results; a failure here never loses the run itself. */
  refreshSignatures(): void {
    try {
      refreshSignatures(this.db);
      this.signatureError = null;
    } catch (err) {
      this.signatureError = redact((err as Error).message.split('\n')[0].slice(0, 300), this.env);
    }
  }

  /** Is a run writing results right now (files changed within the quiet period)? */
  externalRunActive(now = Date.now()): boolean {
    const dir = readAllureDir(this.resultsDir);
    return dir.attempts.length > 0 && now - dir.newestMtimeMs < this.quietMs;
  }

  ingest(opts: { force?: boolean; dashboardRun?: DashboardRunContext; now?: number } = {}): IngestOutcome {
    const outcome = this.ingestInner(opts);
    this.lastOutcome = outcome;
    this.lastError = null;
    if (outcome.state === 'recorded') this.refreshSignatures();
    if (outcome.state === 'recorded') this.emit('update', { runId: outcome.runId, at: new Date().toISOString() });
    return outcome;
  }

  private ingestInner(opts: { force?: boolean; dashboardRun?: DashboardRunContext; now?: number }): IngestOutcome {
    const now = opts.now ?? Date.now();
    const dir = readAllureDir(this.resultsDir);
    if (!dir.attempts.length) return { state: 'empty' };
    if (!opts.force && now - dir.newestMtimeMs < this.quietMs)
      return { state: 'in-progress', quietForMs: now - dir.newestMtimeMs };
    if (looksLikeListing(dir.attempts))
      return {
        state: 'ignored',
        reason: `${dir.attempts.length} result file(s), all skipped with no execution time: output of a test listing, not a run`,
      };

    const uuids = dir.attempts.map((a) => a.uuid).sort();
    const hash = crypto.createHash('sha256').update(uuids.join('\n')).digest('hex');
    const existing = this.runSharingAttempts(uuids);
    if (existing && existing.attempts_hash === hash && !opts.dashboardRun)
      return { state: 'unchanged', runId: existing.run_id };

    // The run's window comes from executed attempts: listings add zero-length skips at other times.
    const timed = dir.attempts.filter((a) => !isPhantom(a));
    const starts = timed.map((a) => a.start).filter((v): v is number => v !== null);
    const stops = timed.map((a) => a.stop).filter((v): v is number => v !== null);
    const startedMs = starts.length ? Math.min(...starts) : null;
    const endedMs = stops.length ? Math.max(...stops) : null;
    let runId = existing?.run_id ?? `local:${iso(startedMs) ?? new Date(now).toISOString()}`;
    if (!existing && this.db.prepare('SELECT 1 FROM test_run WHERE run_id = ?').get(runId))
      runId = `${runId}:${hash.slice(0, 8)}`; // same start time, different attempts: a different run

    const results = groupAttempts(dir.attempts);

    // Environment: only trusted when the file was written during this run (a listing rewrites it).
    const envFresh =
      dir.environmentMtimeMs !== null &&
      startedMs !== null &&
      endedMs !== null &&
      dir.environmentMtimeMs >= startedMs - 60_000 &&
      dir.environmentMtimeMs <= endedMs + 10 * 60_000;
    const environment = envFresh ? (dir.environment?.Environment ?? null) : null;
    // Runtime files: only those written during this run (a listing never writes them, but an old run's might remain).
    const runtime =
      startedMs !== null && endedMs !== null
        ? dir.runtime.filter((r) => {
            const t = r.capturedAt ? Date.parse(r.capturedAt) : NaN;
            return t >= startedMs - 10 * 60_000 && t <= endedMs + 60_000;
          })
        : [];
    const baseUrl = envFresh ? (dir.environment?.['Base URL'] ?? null) : null;

    // Context, from evidence only.
    const prev = existing
      ? (this.db.prepare('SELECT * FROM test_run WHERE run_id = ?').get(runId) as Record<string, unknown>)
      : null;
    let trigger = (prev?.trigger as string) ?? 'local';
    let branch = (prev?.branch as string | null) ?? null;
    let commit = (prev?.commit_sha as string | null) ?? null;
    let workflowId = (prev?.workflow_id as string | null) ?? null;
    let dashboardRunId = (prev?.dashboard_run_id as string | null) ?? null;
    let note =
      (prev?.context_note as string | null) ??
      'Started outside the dashboard: branch and commit were not recorded for this run.';
    if (opts.dashboardRun) {
      trigger = 'dashboard';
      branch = opts.dashboardRun.branch;
      commit = opts.dashboardRun.commitSha;
      dashboardRunId = opts.dashboardRun.dashboardRunId;
      note = 'Started from the dashboard: branch and commit read from git when it started.';
    } else if (!prev && startedMs !== null) {
      const ev = this.db
        .prepare(
          `SELECT e.workflow_id, e.session_id, e.ts, w.branch FROM agent_event e LEFT JOIN workflow w ON w.workflow_id = e.workflow_id
           WHERE e.event_type = 'test_execution_started' AND e.ts BETWEEN ? AND ? ORDER BY e.ts DESC LIMIT 1`,
        )
        .get(new Date(startedMs - 180_000).toISOString(), new Date(startedMs + 5_000).toISOString()) as
        { workflow_id: string | null; session_id: string; ts: string; branch: string | null } | undefined;
      if (ev) {
        trigger = 'agent';
        workflowId = ev.workflow_id;
        branch = ev.branch;
        note = `Started by a Playwright command recorded in Claude Code session ${ev.session_id.slice(0, 8)} at ${ev.ts}${
          ev.branch ? `, on branch ${ev.branch} (the session's branch)` : ''
        }; commit not recorded.`;
      }
    }
    const interrupted = opts.dashboardRun?.interrupted ?? prev?.status === 'interrupted';

    writeRun(this.db, this.env, {
      runId,
      source: 'local',
      startedMs,
      endedMs,
      environment,
      baseUrl,
      branch,
      commit,
      trigger,
      ciRunUrl: null,
      interrupted,
      note,
      workflowId,
      dashboardRunId,
      hash,
      results,
      evidence: (source) => `allure-results/${source}`,
      ingestedAt: new Date(now).toISOString(),
      runtime,
    });
    return { state: 'recorded', runId, created: !existing, results: results.length };
  }

  private runSharingAttempts(uuids: string[]): { run_id: string; attempts_hash: string | null } | null {
    for (let i = 0; i < uuids.length; i += 500) {
      const chunk = uuids.slice(i, i + 500);
      const row = this.db
        .prepare(
          `SELECT r.run_id, r.attempts_hash FROM test_attempt a JOIN test_run r ON r.run_id = a.run_id
           WHERE a.uuid IN (${chunk.map(() => '?').join(',')}) LIMIT 1`,
        )
        .get(...chunk) as { run_id: string; attempts_hash: string | null } | undefined;
      if (row) return row;
    }
    return null;
  }
}
