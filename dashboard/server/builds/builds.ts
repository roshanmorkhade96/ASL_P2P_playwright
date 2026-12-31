// v2 Phase 5: builds. A build is the code an execution ran: its commit, plus the fingerprint of uncommitted code
// changes when a dashboard run started with some. Executions (test_run rows) are attached to builds as they are
// recorded; a run whose commit was never recorded stays without a build ("not identifiable"), never guessed.
// Build numbers are assigned by the dashboard in the order builds are first seen; they are not CI numbers.
import type { BuildExecution, BuildInfo, TriggerKind } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { changedCodeFiles, git, sha256, workingHash } from '../repo/git-index.ts';
import { passRate } from '../runs/queries.ts';

export const BUILD_ID = /^[0-9a-f]{7,40}(\+wip-[0-9a-f]{12})?$/;

/** The code state now: committed, or uncommitted code changes with a fingerprint of their content. */
export function codeState(root: string): {
  state: 'committed' | 'uncommitted';
  fingerprint: string | null;
  files: string[];
} {
  let files: string[] = [];
  try {
    files = changedCodeFiles(root).sort();
  } catch {
    files = [];
  }
  if (!files.length) return { state: 'committed', fingerprint: null, files };
  const fingerprint = sha256(Buffer.from(files.map((f) => `${f}\0${workingHash(root, f)}\n`).join(''))).slice(0, 12);
  return { state: 'uncommitted', fingerprint, files };
}

function commitInfo(root: string, sha: string) {
  try {
    const [subject, author, at] = git(root, ['log', '-1', '--format=%s%x00%an%x00%cI', sha, '--'])
      .toString()
      .trim()
      .split('\0');
    return { subject: subject || null, author: author || null, at: at || null };
  } catch {
    return { subject: null, author: null, at: null }; // the commit is not in the local clone
  }
}

/** Attach every recorded run that has a commit but no build yet. Returns how many were attached. */
export function assignBuilds(db: Db, root: string): number {
  const runs = db
    .prepare(
      `SELECT r.run_id, r.commit_sha, r.branch, r.started_at, r.ingested_at, d.code_state, d.code_fingerprint, d.changed_files_json
       FROM test_run r LEFT JOIN dashboard_run d ON d.dashboard_run_id = r.dashboard_run_id
       WHERE r.build_id IS NULL AND r.commit_sha IS NOT NULL ORDER BY r.started_at`,
    )
    .all() as {
    run_id: string;
    commit_sha: string;
    branch: string | null;
    started_at: string | null;
    ingested_at: string;
    code_state: string | null;
    code_fingerprint: string | null;
    changed_files_json: string | null;
  }[];
  if (!runs.length) return 0;
  const find = db.prepare('SELECT build_id FROM build WHERE build_id = ?');
  const insert = db.prepare(
    `INSERT INTO build (build_id, build_no, commit_sha, code_state, code_fingerprint, changed_files_json, branch,
       commit_subject, commit_author, committed_at, first_seen_at)
     VALUES (?, (SELECT COALESCE(MAX(build_no), 0) + 1 FROM build), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const attach = db.prepare('UPDATE test_run SET build_id = ? WHERE run_id = ?');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of runs) {
      const sha = r.commit_sha.toLowerCase();
      if (!/^[0-9a-f]{7,40}$/.test(sha)) continue;
      const wip = r.code_state === 'uncommitted' && r.code_fingerprint ? r.code_fingerprint : null;
      const id = wip ? `${sha}+wip-${wip}` : sha;
      if (!find.get(id)) {
        const c = commitInfo(root, sha);
        insert.run(
          id,
          sha,
          wip ? 'uncommitted' : 'committed',
          wip,
          wip ? r.changed_files_json : null,
          r.branch,
          c.subject,
          c.author,
          c.at,
          r.started_at ?? r.ingested_at,
        );
      }
      attach.run(id, r.run_id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return runs.length;
}

const EVENT_KIND: Record<string, TriggerKind> = {
  schedule: 'scheduled',
  workflow_dispatch: 'manual',
  pull_request: 'pull_request',
  pull_request_target: 'pull_request',
  push: 'push',
};

/** What started an execution: CI event (from the imported Actions run), the dashboard, or a local command. */
export function triggerOf(r: { source: string; trigger: string | null; event: string | null }): {
  kind: TriggerKind;
  label: string;
} {
  if (r.source === 'github-actions') {
    const kind = (r.event && EVENT_KIND[r.event]) || 'other';
    const label =
      kind === 'scheduled'
        ? 'Scheduled (cron)'
        : kind === 'manual'
          ? 'Manual (workflow_dispatch)'
          : kind === 'pull_request'
            ? 'Pull request'
            : kind === 'push'
              ? 'Push'
              : r.event
                ? `CI: ${r.event}`
                : 'CI (event not recorded)';
    return { kind, label };
  }
  if (r.trigger === 'dashboard') return { kind: 'dashboard', label: 'Dashboard (Run tests)' };
  return { kind: 'local', label: 'Local command line' };
}

type ExecRow = {
  run_id: string;
  source: string;
  trigger: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  branch: string | null;
  environment: string | null;
  base_url: string | null;
  ci_run_url: string | null;
  projects_json: string | null;
  total: number;
  passed: number;
  failed: number;
  broken: number;
  skipped: number;
  flaky: number;
  build_id: string | null;
  event: string | null;
  workflow_name: string | null;
  workflow_path: string | null;
  requested_by: string | null;
};

export const EXEC_SELECT = `SELECT r.run_id, r.source, r.trigger, r.started_at, r.ended_at, r.duration_ms, r.branch, r.environment, r.base_url,
    r.ci_run_url, r.projects_json, r.total, r.passed, r.failed, r.broken, r.skipped, r.flaky, r.build_id,
    c.event, c.name AS workflow_name, c.workflow_path, u.display_name AS requested_by
  FROM test_run r
  LEFT JOIN ci_run c ON r.source = 'github-actions' AND r.run_id LIKE 'gha:' || c.ci_run_id || ':%'
  LEFT JOIN dashboard_run d ON d.dashboard_run_id = r.dashboard_run_id
  LEFT JOIN app_user u ON u.user_id = d.requested_by_user_id`;

export function execFromRow(r: ExecRow): BuildExecution {
  const t = triggerOf(r);
  let projects: string[] = [];
  try {
    projects = (JSON.parse(r.projects_json ?? '[]') as unknown[]).map(String);
  } catch {
    projects = [];
  }
  return {
    runId: r.run_id,
    source: r.source === 'github-actions' ? 'github-actions' : 'local',
    triggerKind: t.kind,
    triggerLabel: t.label,
    workflowName: r.workflow_name,
    workflowPath: r.workflow_path,
    ciRunUrl: r.ci_run_url,
    requestedBy: r.requested_by,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationMs: r.duration_ms,
    branch: r.branch,
    environment: r.environment,
    baseUrl: r.base_url,
    projects,
    total: r.total,
    passed: r.passed,
    failed: r.failed,
    broken: r.broken,
    skipped: r.skipped,
    flaky: r.flaky,
    passRate: passRate(r),
    buildId: r.build_id,
  };
}

type BuildRow = {
  build_id: string;
  build_no: number;
  commit_sha: string;
  code_state: 'committed' | 'uncommitted';
  changed_files_json: string | null;
  branch: string | null;
  commit_subject: string | null;
  commit_author: string | null;
  committed_at: string | null;
  app_version: string | null;
  first_seen_at: string;
};

function buildFromRow(db: Db, b: BuildRow): BuildInfo {
  const executions = (
    db.prepare(`${EXEC_SELECT} WHERE r.build_id = ? ORDER BY r.started_at DESC`).all(b.build_id) as ExecRow[]
  ).map(execFromRow);
  let changed: string[] = [];
  try {
    changed = (JSON.parse(b.changed_files_json ?? '[]') as unknown[]).map(String);
  } catch {
    changed = [];
  }
  return {
    buildId: b.build_id,
    buildNo: b.build_no,
    commitSha: b.commit_sha,
    codeState: b.code_state,
    changedFiles: changed,
    branch: b.branch,
    commitSubject: b.commit_subject,
    commitAuthor: b.commit_author,
    committedAt: b.committed_at,
    appVersion: b.app_version,
    firstSeenAt: b.first_seen_at,
    lastExecutedAt: executions[0]?.startedAt ?? null,
    browsers: [...new Set(executions.flatMap((e) => e.projects))].sort(),
    executions,
  };
}

export function listBuilds(db: Db, root: string, limit = 50): BuildInfo[] {
  assignBuilds(db, root);
  fillAppVersions(db);
  return (
    db
      .prepare(
        `SELECT b.* FROM build b ORDER BY (SELECT MAX(r.started_at) FROM test_run r WHERE r.build_id = b.build_id) DESC, b.build_no DESC LIMIT ?`,
      )
      .all(limit) as BuildRow[]
  ).map((b) => buildFromRow(db, b));
}

export function buildDetail(db: Db, root: string, buildId: string): BuildInfo {
  if (!BUILD_ID.test(buildId)) throw new HttpError(400, 'invalid build ID');
  assignBuilds(db, root);
  fillAppVersions(db);
  const b = db.prepare('SELECT * FROM build WHERE build_id = ?').get(buildId) as BuildRow | undefined;
  if (!b) throw new HttpError(404, 'build not found');
  return buildFromRow(db, b);
}

/** Runs that recorded no commit: their build cannot be identified. */
export const unidentifiedRuns = (db: Db) =>
  (db.prepare('SELECT COUNT(*) AS n FROM test_run WHERE commit_sha IS NULL').get() as { n: number }).n;

/** Records the application release on builds whose runs recorded one (the first seen value; never overwritten). */
export function fillAppVersions(db: Db) {
  db.prepare(
    `UPDATE build SET app_version = (
       SELECT GROUP_CONCAT(v, ', ') FROM (
         SELECT DISTINCT rt.app_version AS v FROM run_runtime rt JOIN test_run r ON r.run_id = rt.run_id
         WHERE r.build_id = build.build_id AND rt.app_version IS NOT NULL ORDER BY v))
     WHERE app_version IS NULL`,
  ).run();
}
