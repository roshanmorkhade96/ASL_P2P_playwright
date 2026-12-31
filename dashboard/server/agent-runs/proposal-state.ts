// Where a requirement's agent proposals stand, for the lifecycle rules and for what may start next. Reads only.
import type { Db } from '../db/index.ts';

export interface PlanState {
  proposalId: number;
  agentRunId: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  decidedBy: string | null;
  decidedAt: string | null;
  comment: string | null;
  /** Approved, and no build of it completed yet (a failed, stopped or interrupted build may be retried). */
  ready: boolean;
  /** Approved, but a case of the requirement changed after the approval: plan again. */
  stale: boolean;
  /** A build of this plan completed. */
  built: boolean;
}

export interface ProposalSummary {
  /** The latest automation plan proposal (invalid ones aside), or null. */
  plan: PlanState | null;
  /** Edit and case-status proposals still waiting for a decision, by the command that proposed them. */
  pending: { generator: number; healer: number };
}

export function proposalSummary(db: Db, reqId: string): ProposalSummary {
  const p = db
    .prepare(
      `SELECT p.proposal_id, p.agent_run_id, p.status, p.decided_at, p.decision_comment, u.display_name
       FROM agent_proposal p LEFT JOIN app_user u ON u.user_id = p.decided_by
       WHERE p.req_id = ? AND p.kind = 'automation_plan' AND p.status <> 'invalid'
       ORDER BY p.proposal_id DESC LIMIT 1`,
    )
    .get(reqId) as
    | {
        proposal_id: number;
        agent_run_id: string;
        status: PlanState['status'];
        decided_at: string | null;
        decision_comment: string | null;
        display_name: string | null;
      }
    | undefined;
  let plan: PlanState | null = null;
  if (p) {
    const built = !!db
      .prepare("SELECT 1 FROM agent_run WHERE plan_proposal_id = ? AND phase = 'build' AND status = 'completed'")
      .get(p.proposal_id);
    const changedAfter =
      p.status === 'approved' && p.decided_at
        ? !!db
            .prepare('SELECT 1 FROM case_version WHERE req_id = ? AND first_seen_at > ? LIMIT 1')
            .get(reqId, p.decided_at)
        : false;
    plan = {
      proposalId: p.proposal_id,
      agentRunId: p.agent_run_id,
      status: p.status,
      decidedBy: p.display_name,
      decidedAt: p.decided_at,
      comment: p.decision_comment,
      built,
      stale: p.status === 'approved' && !built && changedAfter,
      ready: p.status === 'approved' && !built && !changedAfter,
    };
  }
  const counts = db
    .prepare(
      `SELECT ar.command, COUNT(*) AS n FROM agent_proposal p JOIN agent_run ar ON ar.agent_run_id = p.agent_run_id
       WHERE p.req_id = ? AND p.kind <> 'automation_plan' AND p.status = 'pending' GROUP BY ar.command`,
    )
    .all(reqId) as { command: string; n: number }[];
  const n = (c: string) => counts.find((x) => x.command === c)?.n ?? 0;
  return { plan, pending: { generator: n('/automate-requirement'), healer: n('/heal-tests') } };
}
