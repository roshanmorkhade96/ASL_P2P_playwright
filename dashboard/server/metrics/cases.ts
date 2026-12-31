// Case metrics and automation coverage, computed from the live case inventory.
//
// Coverage definition (shown in the UI as well):
//   eligible  = cases with status Approved or Automated (the only statuses a spec may use)
//   automated = cases with status Automated
//   coverage  = automated / eligible × 100
// Excluded from both numerator and denominator: Draft (not reviewed), Needs-update (the requirement changed and the
// case is waiting for re-approval), Deprecated (retired) and any unrecognised status. Coverage uses the status a
// person approved, not the test list; disagreements between the two are reported separately as discrepancies.
import {
  CASE_STATUSES,
  type CaseMetrics,
  type CountBy,
  type CoverageRow,
  type TestCaseSummary,
} from '../../shared/types.ts';

const NONE = '(none)';

function countBy(cases: TestCaseSummary[], key: (c: TestCaseSummary) => string, order?: readonly string[]): CountBy[] {
  const m = new Map<string, number>();
  for (const c of cases) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
  const rows = [...m.entries()].map(([k, count]) => ({ key: k, count }));
  if (order) {
    const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
    return rows.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
  }
  return rows.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

const pct = (automated: number, eligible: number) =>
  eligible === 0 ? null : Math.round((automated / eligible) * 1000) / 10;

function coverageBy(cases: TestCaseSummary[], key: (c: TestCaseSummary) => string): CoverageRow[] {
  const m = new Map<string, { eligible: number; automated: number }>();
  for (const c of cases) {
    const k = key(c);
    const row = m.get(k) ?? { eligible: 0, automated: 0 };
    if (c.status === 'Approved' || c.status === 'Automated') row.eligible++;
    if (c.status === 'Automated') row.automated++;
    m.set(k, row);
  }
  return [...m.entries()]
    .map(([k, r]) => ({ key: k, ...r, gap: r.eligible - r.automated, percent: pct(r.automated, r.eligible) }))
    .sort((a, b) => b.eligible - a.eligible || a.key.localeCompare(b.key));
}

export function caseMetrics(cases: TestCaseSummary[], testsKnown: boolean): CaseMetrics {
  const known = new Set<string>(CASE_STATUSES);
  const status = (c: TestCaseSummary) => (c.status && known.has(c.status) ? c.status : 'Unknown');
  const eligible = cases.filter((c) => c.status === 'Approved' || c.status === 'Automated');
  const automated = cases.filter((c) => c.status === 'Automated');

  // Every lifecycle status is listed, at 0 when no case has it, so "0 Deprecated" is shown rather than omitted.
  const byStatus = countBy(cases, status, [...CASE_STATUSES, 'Unknown']);
  for (const s of CASE_STATUSES) if (!byStatus.some((r) => r.key === s)) byStatus.push({ key: s, count: 0 });
  byStatus.sort((a, b) => {
    const order = [...CASE_STATUSES, 'Unknown'] as string[];
    return order.indexOf(a.key) - order.indexOf(b.key);
  });

  return {
    total: cases.length,
    byStatus,
    byPriority: countBy(cases, (c) => c.priority ?? NONE, ['High', 'Medium', 'Low', NONE]),
    byFeature: countBy(cases, (c) => c.feature),
    byRequirement: countBy(cases, (c) => c.requirement ?? NONE),
    coverage: {
      eligible: eligible.length,
      automated: automated.length,
      approvedNotAutomated: eligible.length - automated.length,
      percent: pct(automated.length, eligible.length),
      byFeature: coverageBy(cases, (c) => c.feature),
      byRequirement: coverageBy(cases, (c) => c.requirement ?? NONE),
      excluded: {
        draft: cases.filter((c) => c.status === 'Draft').length,
        needsUpdate: cases.filter((c) => c.status === 'Needs-update').length,
        deprecated: cases.filter((c) => c.status === 'Deprecated').length,
        unknown: cases.filter((c) => status(c) === 'Unknown').length,
      },
    },
    discrepancies: testsKnown
      ? {
          automatedWithoutTest: cases.filter((c) => c.automationState === 'automated-missing-test').map((c) => c.id),
          testWithoutAutomatedStatus: cases.filter((c) => c.automationState === 'has-test-not-marked').map((c) => c.id),
        }
      : { automatedWithoutTest: [], testWithoutAutomatedStatus: [] },
  };
}
