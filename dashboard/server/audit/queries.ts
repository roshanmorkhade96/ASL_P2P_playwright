// Audit & Approvals read model. Three sources, each shown as recorded and never completed by guesswork:
// - dashboard actions (audit_event), written by the dashboard itself;
// - gate questions and answers (approval, source 'hook'), projected from the agent event hook;
// - case approvals, the "Approved:" field of each case file, verbatim. A name or date is shown only when the field
//   has the documented "<name>, <YYYY-MM-DD>" shape.
import type {
  Approvals,
  AuditEventRow,
  AuditEvents,
  CaseApproval,
  GateApproval,
  TestCaseSummary,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);

export interface AuditFilters {
  action?: string;
  source?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export function auditEvents(db: Db, f: AuditFilters = {}): AuditEvents {
  const where: string[] = [];
  const args: string[] = [];
  const add = (sql: string, v: string | undefined) => {
    if (v === undefined) return;
    where.push(sql);
    args.push(v);
  };
  add('action = ?', f.action);
  add('source = ?', f.source);
  add('ts >= ?', f.from);
  add('ts <= ?', f.to);
  if (f.q) {
    where.push(`(LOWER(COALESCE(subject,'')) LIKE ? OR LOWER(COALESCE(detail,'')) LIKE ? OR LOWER(action) LIKE ?)`);
    const like = `%${f.q.toLowerCase().replace(/[%_]/g, '')}%`;
    args.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM audit_event ${clause}`).get(...args) as { n: number }).n;
  const events: AuditEventRow[] = (
    db
      .prepare(`SELECT * FROM audit_event ${clause} ORDER BY ts DESC, audit_id DESC LIMIT ?`)
      .all(...args, f.limit ?? 200) as Row[]
  ).map((r) => ({
    auditId: Number(r.audit_id),
    ts: String(r.ts),
    action: String(r.action),
    actor: String(r.actor),
    actorKind: String(r.actor_kind),
    source: String(r.source),
    workflowId: s(r.workflow_id),
    subject: s(r.subject),
    prevState: s(r.prev_state),
    newState: s(r.new_state),
    detail: s(r.detail),
  }));
  const distinct = (col: string) =>
    (db.prepare(`SELECT DISTINCT ${col} AS v FROM audit_event ORDER BY v`).all() as Row[]).map((r) => String(r.v));
  return { events, total, actions: distinct('action'), sources: distinct('source') };
}

export function gateApprovals(db: Db): GateApproval[] {
  return (
    db
      .prepare(
        `SELECT a.*, w.command FROM approval a LEFT JOIN workflow w ON w.workflow_id = a.workflow_id
         WHERE a.source = 'hook' ORDER BY a.requested_at DESC, a.approval_id DESC LIMIT 500`,
      )
      .all() as Row[]
  ).map((a) => {
    let options: string[] = [];
    try {
      options = JSON.parse(s(a.options_json) ?? '[]') as string[];
    } catch {
      options = [];
    }
    const decision = s(a.decision);
    return {
      approvalId: Number(a.approval_id),
      workflowId: s(a.workflow_id),
      sessionId: s(a.session_id),
      command: s(a.command),
      gate: s(a.gate),
      header: s(a.header),
      question: s(a.question),
      options,
      decision,
      actor: s(a.actor),
      requestedAt: s(a.requested_at),
      decidedAt: s(a.decided_at),
      state: a.decided_at === null ? 'pending' : decision?.startsWith('(no answer') ? 'no-answer' : 'answered',
    };
  });
}

const EMPTY = /^\s*(?:—|-|–|n\/a|none)?\s*$/i;
const SHAPE = /^\s*(.+?),\s*(\d{4}-\d{2}-\d{2})\s*$/;
const APPROVED_STATUSES = new Set(['Approved', 'Automated']);

export function caseApproval(c: TestCaseSummary, dirty: Set<string>, today: string): CaseApproval {
  const field = c.approved;
  const recorded = field !== null && !EMPTY.test(field);
  const m = recorded ? SHAPE.exec(field) : null;
  const issues: string[] = [];
  const status = c.status ?? '(no status)';
  if (APPROVED_STATUSES.has(status) && !recorded)
    issues.push(`Status is ${status}, but the Approved field records no approver or date`);
  if (recorded && !m) issues.push('The Approved field is not in the "<name>, <YYYY-MM-DD>" form');
  if (m && m[2] > today) issues.push(`The approval date ${m[2]} is in the future`);
  if (m && (status === 'Draft' || status === '(no status)'))
    issues.push(`An approval is recorded, but the status is ${status}`);
  return {
    caseId: c.id,
    title: c.title,
    status: c.status,
    file: c.file,
    line: c.line,
    approvedField: field,
    approver: m ? m[1].trim() : null,
    approvedOn: m ? m[2] : null,
    issues,
    fileUncommitted: dirty.has(c.file),
  };
}

export function approvals(
  db: Db,
  cases: TestCaseSummary[],
  dirtyFiles: string[],
  hookInstalled: boolean,
  now = new Date(),
): Approvals {
  const gates = gateApprovals(db);
  const dirty = new Set(dirtyFiles);
  const today = now.toISOString().slice(0, 10);
  const list = cases.map((c) => caseApproval(c, dirty, today));
  return {
    generatedAt: now.toISOString(),
    gates,
    gateCounts: {
      pending: gates.filter((g) => g.state === 'pending').length,
      answered: gates.filter((g) => g.state === 'answered').length,
      noAnswer: gates.filter((g) => g.state === 'no-answer').length,
    },
    hookInstalled,
    cases: list,
    caseCounts: {
      recorded: list.filter((c) => c.approver !== null).length,
      approvedStatus: list.filter((c) => APPROVED_STATUSES.has(c.status ?? '')).length,
      missingApproval: list.filter((c) => c.issues.some((i) => i.includes('records no approver'))).length,
      otherIssues: list.filter((c) => c.issues.some((i) => !i.includes('records no approver'))).length,
    },
  };
}
