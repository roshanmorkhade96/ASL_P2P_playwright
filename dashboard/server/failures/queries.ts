// Failure Intelligence read model: signature groups with their occurrences, tests that failed in some runs and passed
// in others, and passes that needed a retry. Everything comes from recorded results; nothing is inferred beyond the
// rule that chose each category.
import type {
  FailureCategory,
  FailureGroup,
  FailureIntelligence,
  FailureOccurrence,
  IntermittentTest,
  RetriedPass,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { activeLinks, groupDefects } from '../defects/defects.ts';
import { classify, evidenceOf, RULE_SUMMARY } from './classify.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);
const n = (v: unknown) => Number(v ?? 0);

export const CATEGORIES: FailureCategory[] = [
  'network',
  'environment',
  'locator',
  'timeout',
  'test-data',
  'assertion',
  'automation',
  'product',
  'unknown',
];

export interface FailureFilters {
  category?: string;
  q?: string;
  lastRuns?: number;
  /** Feature of a case ID (from the case catalog), to say which features a failure touches. */
  featureOf?: (caseId: string) => string | null;
}

/**
 * A starting point per category, written for a person to check: a suggestion, never a diagnosis. Nothing changes
 * approved automation or cases because of it.
 */
export const ROOT_CAUSE_HINT: Record<FailureCategory, string> = {
  network:
    'Check that the app URL was reachable at that time; many tests failing together in one run points to an outage, not to the tests.',
  environment:
    'Check the machine the run used (browser install, environment variables, disk space) and re-run elsewhere before changing any test.',
  locator:
    'The page may have changed (renamed control, new layout). Compare with the live page and propose a locator fix in the page object (/heal-tests); it is applied only after approval.',
  timeout: 'Open the trace for the last step reached: a slow page, or a wait for something that never appears.',
  'test-data':
    'The shared demo data may have changed (records approved, removed or renamed by others). Check the data the case assumes.',
  assertion:
    'Compare expected and received values: either the app changed (possibly a defect: link it) or the expectation is out of date (change the case first).',
  automation: 'A code error in the test or page object, before any check on the app: fix the code.',
  product: 'Recorded as a product defect by a person.',
  unknown: 'No rule matched: read the error and the trace, and link a defect if it is a product problem.',
};

const testKey = (r: Row) => s(r.history_key) ?? `${String(r.title)}|${String(r.project)}`;

export function failureIntelligence(db: Db, f: FailureFilters = {}, now = new Date()): FailureIntelligence {
  const lastRuns = f.lastRuns ?? 30;
  const runs = (
    db
      .prepare(`SELECT run_id, started_at FROM test_run ORDER BY COALESCE(started_at, ingested_at) DESC LIMIT ?`)
      .all(lastRuns) as Row[]
  ).reverse();
  const runIds = runs.map((r) => String(r.run_id));

  const sigs = db.prepare('SELECT * FROM failure_signature ORDER BY last_seen DESC, occurrences DESC').all() as Row[];
  const failed = db
    .prepare(
      `SELECT t.result_id, t.run_id, t.case_id, t.title, t.project, t.status, t.error_message, t.error_stack,
              t.history_key, t.signature_id, r.started_at, r.workflow_id, b.build_no
       FROM test_result t JOIN test_run r ON r.run_id = t.run_id LEFT JOIN build b ON b.build_id = r.build_id
       WHERE t.signature_id IS NOT NULL ORDER BY COALESCE(r.started_at, r.ingested_at) DESC, t.result_id DESC`,
    )
    .all() as Row[];
  // Latest recorded status per test (history key), to say whether a failing test has passed since.
  const latestStatus = new Map<string, { status: string; at: string }>();
  for (const r of db
    .prepare(
      `SELECT t.history_key, t.title, t.project, t.status, COALESCE(r.started_at, r.ingested_at) AS at
       FROM test_result t JOIN test_run r ON r.run_id = t.run_id ORDER BY at`,
    )
    .all() as Row[])
    latestStatus.set(testKey(r), { status: String(r.status), at: String(r.at) });

  const q = f.q?.toLowerCase();
  const intermittent = intermittentTests(db, runIds);
  const flakyKeys = new Set(intermittent.map((t) => `${t.title}|${t.project}`));
  const groups: FailureGroup[] = [];
  for (const sig of sigs) {
    const id = n(sig.signature_id);
    const mine = failed.filter((r) => n(r.signature_id) === id);
    if (!mine.length) continue;
    const category = String(sig.category) as FailureCategory;
    if (f.category && category !== f.category) continue;
    const tests = new Map<string, FailureGroup['tests'][number]>();
    for (const r of mine)
      tests.set(testKey(r), {
        caseId: s(r.case_id),
        title: String(r.title),
        project: String(r.project),
        historyKey: s(r.history_key),
      });
    if (
      q &&
      !(s(sig.sample_message) ?? '').toLowerCase().includes(q) &&
      ![...tests.values()].some((t) => t.title.toLowerCase().includes(q) || t.caseId?.toLowerCase().includes(q))
    )
      continue;
    const lastFailAt = new Map<string, string>();
    for (const r of mine) {
      const k = testKey(r);
      const at = s(r.started_at) ?? '';
      if (!lastFailAt.has(k) || at > lastFailAt.get(k)!) lastFailAt.set(k, at);
    }
    const since = [...lastFailAt.entries()].map(([k, at]) => {
      const latest = latestStatus.get(k);
      return !latest || latest.at <= at ? 'not-run' : latest.status === 'passed' ? 'passed' : 'other';
    });
    const passedSince = since.filter((x) => x === 'passed').length;
    const notRunSince = since.filter((x) => x === 'not-run').length;
    const occurrence = (r: Row): FailureOccurrence => ({
      resultId: n(r.result_id),
      runId: String(r.run_id),
      runStartedAt: s(r.started_at),
      caseId: s(r.case_id),
      title: String(r.title),
      project: String(r.project),
      status: String(r.status),
      message: s(r.error_message),
    });
    groups.push({
      signatureId: id,
      category,
      rule: String(sig.rule),
      fingerprint: String(sig.fingerprint),
      sampleMessage: s(sig.sample_message),
      evidence: evidenceOf(s(mine[0].error_stack)),
      firstSeen: String(sig.first_seen),
      lastSeen: String(sig.last_seen),
      occurrences: mine.length,
      runs: new Set(mine.map((r) => r.run_id)).size,
      tests: [...tests.values()],
      projects: [...new Set(mine.map((r) => String(r.project)))].sort(),
      passedSince,
      notRunSince,
      latest: mine.slice(0, 20).map(occurrence),
      builds: [
        ...new Set(
          mine
            .map((r) => r.build_no)
            .filter((b) => b != null)
            .map(Number),
        ),
      ].sort((a, b) => a - b),
      workflows: [...new Set(mine.map((r) => s(r.workflow_id)).filter((w): w is string => !!w))],
      features: f.featureOf
        ? [
            ...new Set(
              [...tests.values()]
                .map((t) => (t.caseId ? f.featureOf!(t.caseId) : null))
                .filter((x): x is string => !!x),
            ),
          ].sort()
        : [],
      suggestion: ROOT_CAUSE_HINT[category] ?? ROOT_CAUSE_HINT.unknown,
      alsoPasses: [...tests.values()].some((t) => flakyKeys.has(`${t.title}|${t.project}`)),
      defects: [],
    });
  }

  const linked = groupDefects(groups, activeLinks(db));
  for (const g of groups) g.defects = linked.get(g.signatureId) ?? [];

  const byCategory = CATEGORIES.map((category) => {
    const g = groups.filter((x) => x.category === category);
    return { category, groups: g.length, occurrences: g.reduce((a, x) => a + x.occurrences, 0) };
  }).filter((c) => c.groups > 0);

  const perRun = runs.map((r) => {
    const counts: Partial<Record<FailureCategory, number>> = {};
    for (const x of failed.filter((y) => y.run_id === r.run_id)) {
      const cat = s(sigs.find((sg) => n(sg.signature_id) === n(x.signature_id))?.category) ?? 'unknown';
      counts[cat as FailureCategory] = (counts[cat as FailureCategory] ?? 0) + 1;
    }
    return { runId: String(r.run_id), startedAt: s(r.started_at), counts };
  });

  return {
    generatedAt: now.toISOString(),
    runsConsidered: runs.length,
    failedResults: failed.length,
    groups,
    byCategory,
    perRun,
    intermittent,
    retriedPasses: retriedPasses(db, runIds),
    rules: RULE_SUMMARY,
  };
}

function inRuns(runIds: string[]) {
  return `t.run_id IN (${runIds.map(() => '?').join(',')})`;
}

/** Tests that failed in at least one of the runs and passed in at least one other. */
export function intermittentTests(db: Db, runIds: string[]): IntermittentTest[] {
  if (!runIds.length) return [];
  const rows = db
    .prepare(
      `SELECT t.result_id, t.run_id, t.case_id, t.title, t.project, t.status, t.history_key, r.started_at, b.build_no,
         (t.status = 'passed' AND EXISTS (SELECT 1 FROM test_attempt a WHERE a.result_id = t.result_id
            AND a.status IN ('failed','broken'))) AS retried
       FROM test_result t JOIN test_run r ON r.run_id = t.run_id LEFT JOIN build b ON b.build_id = r.build_id
       WHERE ${inRuns(runIds)} AND t.status IN ('passed','failed','broken')
       ORDER BY COALESCE(r.started_at, r.ingested_at), t.result_id`,
    )
    .all(...runIds) as Row[];
  const byTest = new Map<string, Row[]>();
  for (const r of rows) byTest.set(testKey(r), [...(byTest.get(testKey(r)) ?? []), r]);
  const out: IntermittentTest[] = [];
  for (const list of byTest.values()) {
    const fails = list.filter((r) => r.status !== 'passed').length;
    const passes = list.length - fails;
    if (!fails || !passes) continue;
    let flips = 0;
    for (let i = 1; i < list.length; i++)
      if ((list[i].status === 'passed') !== (list[i - 1].status === 'passed')) flips++;
    const last = list.at(-1)!;
    out.push({
      caseId: s(last.case_id),
      title: String(last.title),
      project: String(last.project),
      sequence: list.map((r) => ({
        runId: String(r.run_id),
        startedAt: s(r.started_at),
        status: String(r.status),
        retried: Boolean(r.retried),
        buildNo: r.build_no == null ? null : Number(r.build_no),
      })),
      failures: fails,
      passes,
      flips,
      // Share of consecutive run pairs whose status changed: 1 = alternates every run.
      flakeRate: list.length > 1 ? Math.round((flips / (list.length - 1)) * 100) / 100 : 0,
      firstFailAt: s(list.find((r) => r.status !== 'passed')?.started_at),
      lastFailAt: s(list.findLast((r) => r.status !== 'passed')?.started_at),
      retriedPasses: list.filter((r) => r.retried).length,
      lastStatus: String(last.status),
      failedOnBuilds: [
        ...new Set(list.filter((r) => r.status !== 'passed' && r.build_no != null).map((r) => Number(r.build_no))),
      ].sort((a, b) => a - b),
    });
  }
  return out.sort((a, b) => b.flips - a.flips || b.failures - a.failures || a.title.localeCompare(b.title));
}

/** Results that passed only after a failed attempt (Playwright retries), with the failed attempt's category. */
export function retriedPasses(db: Db, runIds: string[]): RetriedPass[] {
  if (!runIds.length) return [];
  return (
    db
      .prepare(
        `SELECT t.result_id, t.run_id, t.case_id, t.title, t.project, t.attempts, r.started_at,
           (SELECT a.error_message FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken')
            ORDER BY a.started_at LIMIT 1) AS attempt_message
         FROM test_result t JOIN test_run r ON r.run_id = t.run_id
         WHERE ${inRuns(runIds)} AND t.status = 'passed'
           AND EXISTS (SELECT 1 FROM test_attempt a WHERE a.result_id = t.result_id AND a.status IN ('failed','broken'))
         ORDER BY COALESCE(r.started_at, r.ingested_at) DESC LIMIT 100`,
      )
      .all(...runIds) as Row[]
  ).map((r) => {
    const c = classify(s(r.attempt_message), null);
    return {
      resultId: n(r.result_id),
      runId: String(r.run_id),
      runStartedAt: s(r.started_at),
      caseId: s(r.case_id),
      title: String(r.title),
      project: String(r.project),
      attempts: n(r.attempts),
      attemptMessage: s(r.attempt_message),
      category: c.category,
      rule: c.rule,
    };
  });
}
