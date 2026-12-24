// What changed in a recent window, for the Overview's "Since yesterday" strip. Read-only counts of dated records:
// recorded runs, tests that started or stopped failing (latest result in the window against the latest before it),
// failure groups first seen, approvals and release decisions people recorded, manual results and defect links.
// Nothing is estimated: a window with no records shows zeros.
import type { ChangedTest, FailureCategory, RecentChanges } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

const FAIL = `('failed', 'broken')`;
const MAX_TESTS = 5;

interface FlipRow {
  title: string;
  project: string;
  case_id: string | null;
  run_id: string;
  now_failed: number;
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : 0);

export function recentChanges(db: Db, hours: number, now = new Date()): RecentChanges {
  const until = now.toISOString();
  const since = new Date(now.getTime() - hours * 3_600_000).toISOString();

  const runs = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(passed), 0) AS passed, COALESCE(SUM(failed + broken), 0) AS failed
         FROM test_run WHERE COALESCE(started_at, ingested_at) >= ?`,
    )
    .get(since) as { n: number; passed: number; failed: number };
  const latest = db
    .prepare(
      `SELECT run_id FROM test_run WHERE COALESCE(started_at, ingested_at) >= ?
        ORDER BY COALESCE(started_at, ingested_at) DESC LIMIT 1`,
    )
    .get(since) as { run_id: string } | undefined;

  // Latest non-skipped result per test (title × browser) inside the window and before it; a test counts when the two
  // disagree on failing.
  const flips = db
    .prepare(
      `WITH r AS (
         SELECT tr.title, tr.project, tr.case_id, tr.run_id, tr.status, COALESCE(t.started_at, t.ingested_at) AS at
           FROM test_result tr JOIN test_run t ON t.run_id = tr.run_id
          WHERE tr.status != 'skipped'
       ),
       inside AS (
         SELECT * FROM (SELECT r.*, ROW_NUMBER() OVER (PARTITION BY title, project ORDER BY at DESC, run_id DESC) AS rn
                          FROM r WHERE at >= ?) WHERE rn = 1
       ),
       before AS (
         SELECT * FROM (SELECT r.*, ROW_NUMBER() OVER (PARTITION BY title, project ORDER BY at DESC, run_id DESC) AS rn
                          FROM r WHERE at < ?) WHERE rn = 1
       )
       SELECT i.title, i.project, i.case_id, i.run_id, (i.status IN ${FAIL}) AS now_failed
         FROM inside i JOIN before b ON b.title = i.title AND b.project = i.project
        WHERE (i.status IN ${FAIL}) != (b.status IN ${FAIL})
        ORDER BY i.at DESC, i.title`,
    )
    .all(since, since) as unknown as FlipRow[];
  const toTest = (f: FlipRow): ChangedTest => ({
    title: f.title,
    project: f.project,
    caseId: f.case_id,
    runId: f.run_id,
  });
  const failing = flips.filter((f) => num(f.now_failed) === 1);
  const fixed = flips.filter((f) => num(f.now_failed) === 0);

  const groups = db
    .prepare(
      `SELECT category, COUNT(*) AS n FROM failure_signature WHERE first_seen >= ? GROUP BY category ORDER BY n DESC`,
    )
    .all(since) as { category: FailureCategory; n: number }[];

  const review = db
    .prepare(
      `SELECT
         SUM(decision = 'approve' AND artifact_kind = 'case') AS cases,
         SUM(decision = 'approve' AND artifact_kind IN ('analysis', 'plan')) AS plans,
         SUM(decision IN ('reject', 'request_changes')) AS changes
         FROM review_decision WHERE decided_at >= ?`,
    )
    .get(since) as { cases: number | null; plans: number | null; changes: number | null };
  const code = db
    .prepare(
      `SELECT SUM(decision = 'approve') AS approved, SUM(decision IN ('reject', 'request_changes')) AS changes
         FROM code_review_decision WHERE decided_at >= ?`,
    )
    .get(since) as { approved: number | null; changes: number | null };
  const release = db
    .prepare(
      `SELECT SUM(decision = 'approved') AS approved, SUM(decision = 'rejected') AS rejected
         FROM release_decision WHERE decided_at >= ?`,
    )
    .get(since) as { approved: number | null; rejected: number | null };
  const manual = db
    .prepare(
      `SELECT SUM(outcome = 'passed') AS passed, SUM(outcome = 'failed') AS failed, SUM(outcome = 'blocked') AS blocked
         FROM manual_result WHERE submitted_at >= ?`,
    )
    .get(since) as { passed: number | null; failed: number | null; blocked: number | null };
  const defects = db.prepare(`SELECT COUNT(*) AS n FROM defect_link WHERE action = 'link' AND at >= ?`).get(since) as {
    n: number;
  };

  return {
    hours,
    since,
    until,
    runs: {
      count: num(runs.n),
      passed: num(runs.passed),
      failed: num(runs.failed),
      latestRunId: latest?.run_id ?? null,
    },
    newlyFailing: { count: failing.length, tests: failing.slice(0, MAX_TESTS).map(toTest) },
    fixed: { count: fixed.length, tests: fixed.slice(0, MAX_TESTS).map(toTest) },
    newFailureGroups: {
      count: groups.reduce((s, g) => s + num(g.n), 0),
      categories: groups.map((g) => ({ category: g.category, count: num(g.n) })),
    },
    approvals: {
      cases: num(review.cases),
      plans: num(review.plans),
      code: num(code.approved),
      changesRequested: num(review.changes) + num(code.changes),
    },
    releaseDecisions: { approved: num(release.approved), rejected: num(release.rejected) },
    manual: { passed: num(manual.passed), failed: num(manual.failed), blocked: num(manual.blocked) },
    defectsLinked: num(defects.n),
  };
}
