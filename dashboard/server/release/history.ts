// Historical release analytics (v2 Phase 9): the release decisions people recorded, over time. Read-only; it counts what
// the release_decision table holds and never infers a decision. "Lead time" is from the moment the dashboard first saw
// the build to the approval, so it is shown only where the build is known.
import type { ReleaseHistory } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export function releaseHistory(db: Db, now = new Date()): ReleaseHistory {
  const rows = db
    .prepare(
      `SELECT d.*, u.display_name, b.build_no AS known_build_no, b.first_seen_at
         FROM release_decision d JOIN app_user u ON u.user_id = d.decided_by
         LEFT JOIN build b ON b.build_id = d.build_ref
        ORDER BY d.decision_id`,
    )
    .all() as Row[];
  const lastOfScope = new Map<string, number>();
  for (const r of rows) lastOfScope.set(`${String(r.scope_kind)}:${String(r.scope_id)}`, Number(r.decision_id));

  const decisions = rows.map((r) => {
    const firstSeen = s(r.first_seen_at);
    const at = String(r.decided_at);
    const lead =
      r.decision === 'approved' && firstSeen
        ? Math.max(0, Math.round(((Date.parse(at) - Date.parse(firstSeen)) / 3_600_000) * 10) / 10)
        : null;
    return {
      id: Number(r.decision_id),
      scopeKind: String(r.scope_kind) as 'requirement' | 'suite',
      scopeId: String(r.scope_id),
      decision: String(r.decision) as 'approved' | 'rejected',
      buildRef: s(r.build_ref),
      buildNo: r.build_no == null ? (r.known_build_no == null ? null : Number(r.known_build_no)) : Number(r.build_no),
      readinessLabel: String(r.readiness_label),
      reason: s(r.reason),
      by: String(r.display_name),
      at,
      leadTimeHours: lead,
      superseded: lastOfScope.get(`${String(r.scope_kind)}:${String(r.scope_id)}`) !== Number(r.decision_id),
    };
  });

  const months = new Map<string, { month: string; approved: number; rejected: number }>();
  for (const d of decisions) {
    const m = d.at.slice(0, 7);
    const e = months.get(m) ?? { month: m, approved: 0, rejected: 0 };
    e[d.decision]++;
    months.set(m, e);
  }
  const current = decisions.filter((d) => !d.superseded);
  const leads = decisions.flatMap((d) => (d.leadTimeHours == null ? [] : [d.leadTimeHours]));
  return {
    generatedAt: now.toISOString(),
    totals: {
      decisions: decisions.length,
      approved: decisions.filter((d) => d.decision === 'approved').length,
      rejected: decisions.filter((d) => d.decision === 'rejected').length,
      superseded: decisions.filter((d) => d.superseded).length,
      scopes: current.length,
      currentlyApproved: current.filter((d) => d.decision === 'approved').length,
      currentlyRejected: current.filter((d) => d.decision === 'rejected').length,
      medianLeadTimeHours: median(leads),
    },
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    decisions: decisions.reverse().slice(0, 100),
    note: 'Counts only the decisions Test Leads recorded in the dashboard. Whether an approval still holds for the current build is shown on each suite and requirement (Final release approval).',
  };
}
