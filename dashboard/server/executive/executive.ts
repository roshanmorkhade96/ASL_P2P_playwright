// v2 Phase 8: the executive overview. KPI cards, the overall release status (technical readiness and recorded release
// approvals side by side, never merged), feature health, the latest CI runs, build trends and quality analytics.
// Every figure comes from the case files, the recorded runs, manual validation and release decisions: the same
// sources as the Suite Control Center, Build & CI Intelligence and Failure Intelligence, aggregated here.
import type { ExecutiveOverview, FeatureHealth, ReleaseApprovalState, ReleaseStatus } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { buildTrends, ciOverview } from '../builds/intel.ts';
import { EXEC_SELECT, execFromRow } from '../builds/builds.ts';
import { failureIntelligence } from '../failures/queries.ts';
import { PRECEDENCE, RELEASE_LABEL } from '../manual/manual.ts';
import { APPROVAL_LABEL, approvalState, latestDecisions, scopeReadiness } from '../release/release.ts';
import { suiteStates, type SuiteState } from '../suites/suites.ts';

const APPROVED = new Set(['Approved', 'Automated']);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

/** The most serious status of several (READY only when all are). */
function worst(statuses: ReleaseStatus[]): ReleaseStatus {
  return PRECEDENCE.find((p) => statuses.includes(p)) ?? 'ready';
}

const DONE = new Set(['passed', 'failed', 'mismatch']);

function manualOf(states: SuiteState[]) {
  const m = { required: 0, selected: 0, done: 0, failed: 0, mismatch: 0, blocked: 0 };
  let any = false;
  for (const s of states) {
    m.required += s.manual.summary.requiredNow;
    if (s.manual.summary.requiredNow || s.manual.sample) any = true;
    for (const t of s.manual.sample?.tasks ?? []) {
      m.selected++;
      if (DONE.has(t.status)) m.done++;
      if (t.status === 'failed') m.failed++;
      if (t.status === 'mismatch') m.mismatch++;
      if (t.status === 'blocked') m.blocked++;
    }
  }
  return any ? m : null;
}

/** The latest CI run (GitHub Actions) that ran any of these cases, and their results in it. */
function lastCiFor(db: Db, ids: string[]): FeatureHealth['lastCi'] {
  if (!ids.length) return null;
  const marks = ids.map(() => '?').join(',');
  const row = db
    .prepare(
      `${EXEC_SELECT} WHERE r.source = 'github-actions' AND EXISTS (SELECT 1 FROM test_result t WHERE t.run_id = r.run_id AND t.case_id IN (${marks}))
       ORDER BY r.started_at DESC LIMIT 1`,
    )
    .get(...ids) as Parameters<typeof execFromRow>[0] | undefined;
  if (!row) return null;
  const e = execFromRow(row);
  const c = db
    .prepare(
      `SELECT SUM(status = 'passed') AS p, SUM(status IN ('failed', 'broken')) AS f, SUM(status NOT IN ('passed', 'failed', 'broken')) AS s
       FROM test_result WHERE run_id = ? AND case_id IN (${marks})`,
    )
    .get(e.runId, ...ids) as { p: number | null; f: number | null; s: number | null };
  return {
    runId: e.runId,
    at: e.startedAt,
    triggerLabel: e.triggerLabel,
    passed: c.p ?? 0,
    failed: c.f ?? 0,
    skipped: c.s ?? 0,
  };
}

export function executiveOverview(db: Db, root: string, loaded: LoadedCases, now = new Date()): ExecutiveOverview {
  const states = suiteStates(db, root, loaded);
  const decisions = latestDecisions(db);
  const fi = failureIntelligence(db, { lastRuns: 30 }, now);
  const flakyCases = new Set(fi.intermittent.map((t) => t.caseId).filter((c): c is string => !!c));

  const suiteApproval = (s: SuiteState): ReleaseApprovalState => {
    const e = s.summary.lastExecution;
    return approvalState(
      decisions.get(`suite:${s.summary.suiteId}`) ?? null,
      s.readiness,
      e?.buildId ? { ref: e.buildId, no: e.buildNo } : null,
    ).state;
  };

  const byFeature = new Map<string, SuiteState[]>();
  for (const s of states) byFeature.set(s.summary.feature, [...(byFeature.get(s.summary.feature) ?? []), s]);

  const features: FeatureHealth[] = [...byFeature].map(([feature, list]) => {
    const cases = list.flatMap((s) => s.cases).filter((c) => c.status !== 'Deprecated');
    const approved = cases.filter((c) => APPROVED.has(c.status ?? ''));
    const automated = approved.filter((c) => c.status === 'Automated' || c.runnable);
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    for (const c of cases)
      for (const l of c.latest) {
        if (l.status === 'passed') passed++;
        else if (l.status === 'failed' || l.status === 'broken') failed++;
        else skipped++;
      }
    const results = passed + failed + skipped;
    const withSuites = list.filter((s) => s.cases.some((c) => c.status !== 'Deprecated'));
    const last = list
      .map((s) => s.summary.lastExecution)
      .filter((e): e is NonNullable<typeof e> => !!e)
      .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0];
    const notRun = automated.some((c) => !c.latest.length);
    return {
      feature,
      suiteIds: list.map((s) => s.summary.suiteId),
      total: cases.length,
      approved: approved.length,
      automated: automated.length,
      passed,
      failed,
      skipped,
      passPct: pct(passed, results),
      automationCoverage: pct(automated.length, approved.length),
      flaky: cases.filter((c) => flakyCases.has(c.id)).length,
      lastCi: lastCiFor(
        db,
        cases.map((c) => c.id),
      ),
      lastExecution: last ? { runId: last.runId, at: last.at, triggerLabel: last.triggerLabel } : null,
      manual: manualOf(list),
      readiness: (() => {
        const st = worst(withSuites.map((s) => s.readiness.status));
        return {
          status: st,
          label: RELEASE_LABEL[st],
          readySuites: withSuites.filter((s) => s.readiness.status === 'ready').length,
          suites: withSuites.length,
        };
      })(),
      approvedSuites: withSuites.filter((s) => suiteApproval(s) === 'approved').length,
      status: !results ? 'not_run' : failed ? 'fail' : skipped || notRun ? 'partial' : 'pass',
    };
  });

  const active = states.filter((s) => s.cases.some((c) => c.status !== 'Deprecated'));
  const overall = worst(active.map((s) => s.readiness.status));
  const blockerMap = new Map<ReleaseStatus, Set<string>>();
  for (const s of active)
    for (const b of s.readiness.blockers) {
      const set = blockerMap.get(b.status) ?? new Set<string>();
      set.add(s.summary.suiteId);
      blockerMap.set(b.status, set);
    }

  // Approvals: every scope with a recorded decision, with its state now.
  const approvals: ExecutiveOverview['release']['approvals'] = [];
  for (const d of decisions.values()) {
    let state: ReleaseApprovalState;
    if (d.scopeKind === 'suite') {
      const s = states.find((x) => x.summary.suiteId === d.scopeId);
      if (!s) continue;
      state = suiteApproval(s);
    } else {
      try {
        const r = scopeReadiness(db, root, loaded, 'requirement', d.scopeId);
        state = approvalState(d, r.readiness, r.build).state;
      } catch {
        continue;
      }
    }
    approvals.push({
      scopeKind: d.scopeKind,
      scopeId: d.scopeId,
      state,
      label: APPROVAL_LABEL[state],
      decidedBy: d.decidedBy,
      decidedAt: d.decidedAt,
    });
  }
  approvals.sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''));

  const sum = (f: (x: FeatureHealth) => number) => features.reduce((a, x) => a + f(x), 0);
  const manual = { required: 0, selected: 0, done: 0, failed: 0, mismatch: 0, blocked: 0 };
  for (const f of features)
    if (f.manual) for (const k of Object.keys(manual) as (keyof typeof manual)[]) manual[k] += f.manual[k];
  const readySuites = active.filter((s) => s.readiness.status === 'ready').length;
  const approvedSuites = active.filter((s) => suiteApproval(s) === 'approved').length;
  const ci = ciOverview(db, root, now);
  const approvedCases = sum((f) => f.approved);
  const automatedCases = sum((f) => f.automated);

  return {
    generatedAt: now.toISOString(),
    kpis: {
      features: features.length,
      suites: states.length,
      cases: sum((f) => f.total),
      approved: approvedCases,
      automated: automatedCases,
      passed: sum((f) => f.passed),
      failed: sum((f) => f.failed),
      blocked: sum((f) => f.skipped) + manual.blocked,
      manual,
      readySuites,
      approvedSuites,
    },
    release: {
      status: overall,
      label: RELEASE_LABEL[overall],
      readySuites,
      approvedSuites,
      suites: active.length,
      blockers: PRECEDENCE.filter((p) => blockerMap.has(p)).map((p) => ({
        status: p,
        label: RELEASE_LABEL[p],
        suites: [...blockerMap.get(p)!].sort(),
      })),
      approvals,
      note: 'Technical readiness and release approval are separate: passing tests, even in CI, never approve a release. Only a decision recorded by a Test Lead does.',
    },
    features,
    latestCi: ci.latest,
    latestScheduled: ci.latestScheduled,
    ciSyncedAt: ci.syncedAt,
    trends: buildTrends(db, root, 10).builds,
    quality: {
      automationCoverage: pct(automatedCases, approvedCases),
      flakyTests: fi.intermittent.length,
      failureCategories: fi.byCategory.filter((c) => c.occurrences > 0),
      runsConsidered: fi.runsConsidered,
      unautomated: approvedCases - automatedCases,
    },
  };
}
