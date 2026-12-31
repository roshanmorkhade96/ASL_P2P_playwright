// Read side of run history: summaries, per-project counts, results, artifacts and analytics.
import fs from 'node:fs';
import path from 'node:path';
import type {
  AttemptInfo,
  ProjectCounts,
  ResultDetail,
  ResultRow,
  ResultStatus,
  RunAnalytics,
  RunArtifact,
  RunDetail,
  RunSummary,
  RunTrigger,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);
const n = (v: unknown) => (typeof v === 'number' ? v : 0);
const nn = (v: unknown) => (typeof v === 'number' ? v : null);
const parseList = (v: unknown): string[] => {
  try {
    const a = JSON.parse(typeof v === 'string' ? v : '[]') as unknown;
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};

export const passRate = (c: { passed: number; failed: number; broken: number }) => {
  const ran = c.passed + c.failed + c.broken;
  return ran ? Math.round((c.passed / ran) * 1000) / 10 : null;
};

export function runFromRow(r: Row): RunSummary {
  const c = { passed: n(r.passed), failed: n(r.failed), broken: n(r.broken) };
  return {
    runId: String(r.run_id),
    source: r.source === 'github-actions' ? 'github-actions' : 'local',
    trigger: (s(r.trigger) ?? 'local') as RunTrigger,
    ciRunUrl: s(r.ci_run_url),
    status: r.status === 'interrupted' ? 'interrupted' : 'complete',
    startedAt: s(r.started_at),
    endedAt: s(r.ended_at),
    durationMs: nn(r.duration_ms),
    projects: parseList(r.projects_json),
    environment: s(r.environment),
    baseUrl: s(r.base_url),
    branch: s(r.branch),
    commitSha: s(r.commit_sha),
    contextNote: s(r.context_note),
    workflowId: s(r.workflow_id),
    ingestedAt: String(r.ingested_at),
    total: n(r.total),
    ...c,
    skipped: n(r.skipped),
    flaky: n(r.flaky),
    passRate: passRate(c),
    buildId: s(r.build_id),
    buildNo: nn(r.build_no),
    buildCodeState:
      r.build_code_state === 'uncommitted' ? 'uncommitted' : r.build_code_state === 'committed' ? 'committed' : null,
  };
}

function resultFromRow(r: Row): ResultRow {
  return {
    resultId: n(r.result_id),
    runId: String(r.run_id),
    caseId: s(r.case_id),
    title: String(r.title),
    specFile: s(r.spec_file),
    project: String(r.project),
    status: String(r.status) as ResultStatus,
    attempts: n(r.attempts),
    flaky: r.status === 'passed' && n(r.attempts) > 1 && n(r.failed_attempts) > 0,
    durationMs: nn(r.duration_ms),
    errorMessage: s(r.error_message),
    tags: parseList(r.tags_json),
  };
}

const RESULT_SELECT = `SELECT t.*, (SELECT COUNT(*) FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken')) AS failed_attempts
  FROM test_result t`;

export interface RunFilters {
  trigger?: RunTrigger;
  from?: string;
  to?: string;
  limit?: number;
}

export function listRuns(db: Db, f: RunFilters = {}): RunSummary[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, v: string) => {
    where.push(clause);
    args.push(v);
  };
  if (f.trigger) add('trigger = ?', f.trigger);
  if (f.from) add('started_at >= ?', f.from);
  if (f.to) add('started_at <= ?', f.to);
  args.push(f.limit ?? 100);
  return (
    db
      .prepare(
        `SELECT test_run.*, b.build_no, b.code_state AS build_code_state FROM test_run LEFT JOIN build b ON b.build_id = test_run.build_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC LIMIT ?`,
      )
      .all(...args) as Row[]
  ).map(runFromRow);
}

export function byProject(db: Db, runId: string): ProjectCounts[] {
  const rows = db
    .prepare(
      `SELECT project, COUNT(*) AS total,
         SUM(status = 'passed') AS passed, SUM(status = 'failed') AS failed, SUM(status = 'broken') AS broken,
         SUM(status NOT IN ('passed','failed','broken')) AS skipped,
         SUM(status = 'passed' AND EXISTS (SELECT 1 FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken'))) AS flaky
       FROM test_result t WHERE run_id = ? GROUP BY project ORDER BY project`,
    )
    .all(runId) as Row[];
  return rows.map((r) => ({
    project: String(r.project),
    total: n(r.total),
    passed: n(r.passed),
    failed: n(r.failed),
    broken: n(r.broken),
    skipped: n(r.skipped),
    flaky: n(r.flaky),
  }));
}

/** An artifact file, re-checked on disk: the next run deletes allure-results/ and test-results/. */
export function artifactOf(root: string, r: Row, url: string | null): RunArtifact {
  const location = String(r.location);
  let size: number | null = null;
  try {
    size = fs.statSync(path.join(root, location)).size;
  } catch {
    size = null;
  }
  return {
    artifactId: n(r.report_artifact_id),
    kind: String(r.kind),
    name: path.basename(location),
    location,
    available: size !== null,
    url: size !== null ? url : null,
    sizeBytes: size,
  };
}

export interface ResultFilters {
  status?: string;
  project?: string;
  q?: string;
}

export function runDetail(db: Db, runId: string, f: ResultFilters = {}): Omit<RunDetail, 'reports'> | null {
  const row = db
    .prepare(
      'SELECT test_run.*, b.build_no, b.code_state AS build_code_state FROM test_run LEFT JOIN build b ON b.build_id = test_run.build_id WHERE run_id = ?',
    )
    .get(runId) as Row | undefined;
  if (!row) return null;
  const where = ['t.run_id = ?'];
  const args: string[] = [runId];
  if (f.status === 'flaky')
    where.push(
      `t.status = 'passed' AND EXISTS (SELECT 1 FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken'))`,
    );
  else if (f.status) {
    where.push('t.status = ?');
    args.push(f.status);
  }
  if (f.project) {
    where.push('t.project = ?');
    args.push(f.project);
  }
  if (f.q) {
    where.push(
      "(LOWER(t.title) LIKE ? OR LOWER(COALESCE(t.case_id, '')) LIKE ? OR LOWER(COALESCE(t.spec_file, '')) LIKE ?)",
    );
    const like = `%${f.q.toLowerCase()}%`;
    args.push(like, like, like);
  }
  const results = (
    db
      .prepare(
        `${RESULT_SELECT} WHERE ${where.join(' AND ')}
         ORDER BY CASE t.status WHEN 'failed' THEN 0 WHEN 'broken' THEN 1 WHEN 'passed' THEN 3 ELSE 2 END, t.title, t.project`,
      )
      .all(...args) as Row[]
  ).map(resultFromRow);
  return { run: runFromRow(row), byProject: byProject(db, runId), results };
}

export const artifactUrl = (runId: string, artifactId: number) =>
  `/api/test-runs/${encodeURIComponent(runId)}/artifacts/${artifactId}`;

export function resultDetail(db: Db, root: string, runId: string, resultId: number): ResultDetail | null {
  const row = db.prepare(`${RESULT_SELECT} WHERE t.run_id = ? AND t.result_id = ?`).get(runId, resultId) as
    Row | undefined;
  if (!row) return null;
  const base = resultFromRow(row);
  const attemptList: AttemptInfo[] = (
    db.prepare('SELECT * FROM test_attempt WHERE result_id = ? ORDER BY started_at').all(resultId) as Row[]
  ).map((a) => ({
    uuid: String(a.uuid),
    status: String(a.status) as ResultStatus,
    startedAt: s(a.started_at),
    durationMs: nn(a.duration_ms),
    errorMessage: s(a.error_message),
  }));
  const artifacts = (
    db.prepare('SELECT * FROM report_artifact WHERE result_id = ? ORDER BY report_artifact_id').all(resultId) as Row[]
  ).map((a) => artifactOf(root, a, artifactUrl(runId, n(a.report_artifact_id))));
  const history = (
    db
      .prepare(
        `SELECT t.run_id, r.started_at, t.status, t.attempts FROM test_result t JOIN test_run r ON r.run_id = t.run_id
         WHERE t.history_key = ? ORDER BY r.started_at DESC LIMIT 30`,
      )
      .all(String(row.history_key)) as Row[]
  ).map((h) => ({
    runId: String(h.run_id),
    startedAt: s(h.started_at),
    status: String(h.status) as ResultStatus,
    attempts: n(h.attempts),
  }));
  return { ...base, errorTrace: s(row.error_stack), attemptList, artifacts, history };
}

/** Latest results of one case, across runs and projects. */
export function caseHistory(db: Db, caseId: string, limit = 30) {
  return (
    db
      .prepare(
        `${RESULT_SELECT.replace('FROM test_result t', 'FROM test_result t JOIN test_run r ON r.run_id = t.run_id')}
         WHERE t.case_id = ? ORDER BY r.started_at DESC, t.project LIMIT ?`,
      )
      .all(caseId, limit) as Row[]
  ).map((r) => ({ ...resultFromRow(r), runStartedAt: s(r.started_at) }));
}

export function analytics(db: Db, lastRuns = 30): RunAnalytics {
  const runs = listRuns(db, { limit: lastRuns })
    .reverse()
    .map((r) => ({ ...r, byProject: byProject(db, r.runId) }));
  const ids = runs.map((r) => r.runId);
  if (!ids.length) return { runs: [], mostFailing: [], flaky: [], slowest: [] };
  const inRuns = `t.run_id IN (${ids.map(() => '?').join(',')})`;
  const mostFailing = (
    db
      .prepare(
        `SELECT t.case_id, t.title, t.project, SUM(t.status IN ('failed','broken')) AS failures, COUNT(*) AS runs
         FROM test_result t WHERE ${inRuns} GROUP BY t.history_key HAVING failures > 0 ORDER BY failures DESC, t.title LIMIT 15`,
      )
      .all(...ids) as Row[]
  ).map((r) => ({
    caseId: s(r.case_id),
    title: String(r.title),
    project: String(r.project),
    failures: n(r.failures),
    runs: n(r.runs),
  }));
  const flaky = (
    db
      .prepare(
        `SELECT t.case_id, t.title, t.project, COUNT(*) AS runs,
           SUM(t.status = 'passed' AND EXISTS (SELECT 1 FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken'))) AS flaky_runs
         FROM test_result t WHERE ${inRuns} GROUP BY t.history_key HAVING flaky_runs > 0 ORDER BY flaky_runs DESC, t.title LIMIT 15`,
      )
      .all(...ids) as Row[]
  ).map((r) => ({
    caseId: s(r.case_id),
    title: String(r.title),
    project: String(r.project),
    flakyRuns: n(r.flaky_runs),
    runs: n(r.runs),
  }));
  const slowest = (
    db
      .prepare(
        `SELECT t.case_id, t.title, t.project, AVG(t.duration_ms) AS avg_ms, MAX(t.duration_ms) AS max_ms, COUNT(*) AS runs
         FROM test_result t WHERE ${inRuns} AND t.status IN ('passed','failed','broken') AND t.duration_ms IS NOT NULL
         GROUP BY t.history_key ORDER BY avg_ms DESC LIMIT 10`,
      )
      .all(...ids) as Row[]
  ).map((r) => ({
    caseId: s(r.case_id),
    title: String(r.title),
    project: String(r.project),
    avgMs: Math.round(n(r.avg_ms)),
    maxMs: n(r.max_ms),
    runs: n(r.runs),
  }));
  return { runs, mostFailing, flaky, slowest };
}
