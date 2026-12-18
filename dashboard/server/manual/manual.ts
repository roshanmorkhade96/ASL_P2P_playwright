// v2 Phase 6: manual validation. The Test Lead's sampling policy, the sample of eligible critical-flow cases
// (required = ceil(eligible × percent / 100)), assignment, a tester's independent result with evidence, reconciliation
// with the latest automation results, and the release status of a requirement or a suite.
//
// Rules held here, not in the UI:
//   - only Approved / Automated cases marked Criticality: Critical (or, if the policy says so, High priority) count;
//   - every selected case records why it was chosen; a calculated sample never changes, a re-sample supersedes it with
//     a reason (audited) and keeps it and its results;
//   - only the assignee records results and evidence; the automation result stays hidden from everyone who cannot
//     assign until a result exists;
//   - a task's status is derived from its latest result, the latest automation result and any decision on it, so a
//     later automation run can turn an agreeing result into a mismatch (and back);
//   - nobody can turn a failure into a pass: a decision either confirms the failure or asks for a retest, and an
//     exception (reason, named person) only lets the release proceed past that one result, which stays failed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AutomationOutcome,
  EvidenceRule,
  ManualEligibility,
  ManualEvidenceInfo,
  ManualPolicy,
  ManualPolicyView,
  ManualProgress,
  ManualResolutionInfo,
  ManualResultInfo,
  ManualSampleInfo,
  ManualScopeKind,
  ManualScopeSummary,
  ManualSelectionPreview,
  ManualStatus,
  ManualTaskDetail,
  ManualTaskInfo,
  ReleaseExceptionInfo,
  ReleaseReadiness,
  ReleaseStatus,
  TestCaseDetail,
  TestCaseSummary,
} from '../../shared/types.ts';
import { effectivePermissions } from '../auth/permissions.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';

// --- policy ----------------------------------------------------------------------------------------------------------
export const DEFAULT_POLICY: ManualPolicy = {
  policyId: null,
  percent: 10,
  eligibility: 'critical',
  perFeature: true,
  includeFailing: true,
  includeChanged: true,
  dueDays: 3,
  evidenceRequired: 'failed',
  setBy: null,
  setAt: null,
  reason: null,
};

interface PolicyRow {
  policy_id: number;
  percent: number;
  eligibility: ManualEligibility;
  per_feature: number;
  include_failing: number;
  include_changed: number;
  due_days: number;
  evidence_required: EvidenceRule;
  set_at: string;
  reason: string;
  display_name: string;
}

const policyFromRow = (r: PolicyRow): ManualPolicy => ({
  policyId: r.policy_id,
  percent: r.percent,
  eligibility: r.eligibility,
  perFeature: !!r.per_feature,
  includeFailing: !!r.include_failing,
  includeChanged: !!r.include_changed,
  dueDays: r.due_days,
  evidenceRequired: r.evidence_required,
  setBy: r.display_name,
  setAt: r.set_at,
  reason: r.reason,
});

const POLICY_SELECT = `SELECT p.*, u.display_name FROM manual_policy p JOIN app_user u ON u.user_id = p.set_by`;

export function currentPolicy(db: Db): ManualPolicy {
  const r = db.prepare(`${POLICY_SELECT} ORDER BY p.policy_id DESC LIMIT 1`).get() as PolicyRow | undefined;
  return r ? policyFromRow(r) : DEFAULT_POLICY;
}

export function policyView(db: Db): ManualPolicyView {
  return {
    current: currentPolicy(db),
    history: (db.prepare(`${POLICY_SELECT} ORDER BY p.policy_id DESC LIMIT 50`).all() as unknown as PolicyRow[]).map(
      policyFromRow,
    ),
  };
}

const text = (v: unknown, name: string, max: number, required: boolean): string | null => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (required) throw new HttpError(400, `${name} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new HttpError(400, `${name} must be text`);
  const t = v.trim();
  if (t.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return t;
};

function audit(
  db: Db,
  user: SessionUser,
  action: string,
  subject: string,
  states: { prev?: string | null; next?: string | null; reason?: string | null; detail?: string | null },
  at: string,
) {
  db.prepare(
    `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state, actor_user_id, reason, detail)
     VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?)`,
  ).run(
    at,
    action,
    user.displayName,
    subject,
    states.prev ?? null,
    states.next ?? null,
    user.userId,
    states.reason ?? null,
    states.detail ?? null,
  );
}

const tx = <T>(db: Db, fn: () => T): T => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
};

export function setPolicy(db: Db, user: SessionUser, body: Record<string, unknown>): ManualPolicy {
  const percent = body.percent;
  if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 1 || percent > 100)
    throw new HttpError(400, 'percent must be a whole number from 1 to 100');
  if (body.eligibility !== 'critical' && body.eligibility !== 'critical_or_high')
    throw new HttpError(400, 'eligibility must be critical or critical_or_high');
  for (const k of ['perFeature', 'includeFailing', 'includeChanged'])
    if (typeof body[k] !== 'boolean') throw new HttpError(400, `${k} must be true or false`);
  const due = body.dueDays;
  if (typeof due !== 'number' || !Number.isInteger(due) || due < 1 || due > 60)
    throw new HttpError(400, 'dueDays must be a whole number from 1 to 60');
  if (!['never', 'failed', 'always'].includes(body.evidenceRequired as string))
    throw new HttpError(400, 'evidenceRequired must be never, failed or always');
  const reason = text(body.reason, 'reason', 1000, true)!;
  const before = currentPolicy(db);
  const at = new Date().toISOString();
  return tx(db, () => {
    db.prepare(
      `INSERT INTO manual_policy (percent, eligibility, per_feature, include_failing, include_changed, due_days,
         evidence_required, set_by, set_at, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      percent,
      body.eligibility as string,
      body.perFeature ? 1 : 0,
      body.includeFailing ? 1 : 0,
      body.includeChanged ? 1 : 0,
      due,
      body.evidenceRequired as string,
      user.userId,
      at,
      reason,
    );
    const now = currentPolicy(db);
    audit(
      db,
      user,
      'manual.policy',
      'manual-validation policy',
      { prev: describePolicy(before), next: describePolicy(now), reason },
      at,
    );
    return now;
  });
}

export const describePolicy = (
  p: Pick<
    ManualPolicy,
    'percent' | 'eligibility' | 'perFeature' | 'includeFailing' | 'includeChanged' | 'dueDays' | 'evidenceRequired'
  >,
) =>
  `${p.percent}% of ${p.eligibility === 'critical' ? 'critical' : 'critical or High-priority'} cases; ` +
  [p.perFeature && 'one per feature', p.includeFailing && 'previously failing', p.includeChanged && 'changed files']
    .filter(Boolean)
    .join(', ') +
  `; due in ${p.dueDays} day(s); evidence ${p.evidenceRequired === 'never' ? 'optional' : `required ${p.evidenceRequired === 'always' ? 'always' : 'for failures'}`}`;

// --- automation results ----------------------------------------------------------------------------------------------
/** The latest automation result per case and browser project (from the latest run that ran it there). */
export function automationOutcomes(db: Db, ids: string[]): Map<string, AutomationOutcome> {
  const out = new Map<string, AutomationOutcome>();
  if (!ids.length) return out;
  const rows = db
    .prepare(
      `SELECT t.case_id, t.project, t.status, t.run_id, r.started_at, b.build_no
       FROM test_result t JOIN test_run r ON r.run_id = t.run_id LEFT JOIN build b ON b.build_id = r.build_id
       WHERE t.case_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.started_at DESC, t.result_id`,
    )
    .all(...ids) as {
    case_id: string;
    project: string;
    status: string;
    run_id: string;
    started_at: string | null;
    build_no: number | null;
  }[];
  const runOf = new Map<string, string>();
  const bad = (s: string) => s === 'failed' || s === 'broken';
  for (const r of rows) {
    const key = `${r.case_id}|${r.project}`;
    if (runOf.has(key) && runOf.get(key) !== r.run_id) continue;
    runOf.set(key, r.run_id);
    const o = out.get(r.case_id) ?? { status: null, projects: [] };
    const p = o.projects.find((x) => x.project === r.project);
    if (p) {
      if (bad(r.status)) p.status = r.status; // several tests of one case: the worst wins
    } else
      o.projects.push({ project: r.project, status: r.status, runId: r.run_id, at: r.started_at, buildNo: r.build_no });
    out.set(r.case_id, o);
  }
  for (const o of out.values()) {
    o.projects.sort((a, b) => a.project.localeCompare(b.project));
    o.status = o.projects.some((p) => bad(p.status))
      ? 'failed'
      : o.projects.some((p) => p.status === 'passed')
        ? 'passed'
        : null;
  }
  return out;
}

// --- eligibility and selection ---------------------------------------------------------------------------------------
export interface Candidate {
  id: string;
  title: string;
  feature: string; // the folder under test-cases/
  priority: string | null;
  criticality: string | null;
  hash: string;
}

const isCritical = (c: string | null) => /^critical/i.test(c ?? '');
const RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

export const caseHash = (d: Pick<TestCaseDetail, 'title' | 'startingPoint' | 'steps' | 'expected'> | undefined) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(d ? [d.title, d.startingPoint, d.steps, d.expected] : null))
    .digest('hex');

export function inScope(c: TestCaseSummary, kind: ManualScopeKind, id: string) {
  return kind === 'suite' ? c.feature === id : c.requirement?.trim() === id;
}

/** The eligible critical-flow population of a scope, now. */
export function eligibleCases(
  loaded: LoadedCases,
  kind: ManualScopeKind,
  id: string,
  policy: ManualPolicy,
): Candidate[] {
  return loaded.inventory.cases
    .filter((c) => inScope(c, kind, id) && (c.status === 'Approved' || c.status === 'Automated'))
    .map((c) => {
      const d = loaded.details.get(c.id);
      const crit = d?.fields.Criticality?.trim() || null;
      return {
        id: c.id,
        title: c.title,
        feature: c.feature.split('/')[0],
        priority: c.priority,
        criticality: crit,
        hash: caseHash(d),
      };
    })
    .filter((c) => isCritical(c.criticality) || (policy.eligibility === 'critical_or_high' && c.priority === 'High'))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export const requiredOf = (eligible: number, percent: number) => Math.ceil((eligible * percent) / 100);

/**
 * Choose the sample: previously failing cases first (if the policy says so), then at least one per feature, then fill
 * up to the required count, preferring cases affected by changed files, then High priority. Each case says why.
 */
export function selectSample(
  cands: Candidate[],
  policy: Pick<ManualPolicy, 'percent' | 'perFeature' | 'includeFailing' | 'includeChanged'>,
  failing: Map<string, string>,
  changed: Set<string> | null,
): { id: string; reasons: string[] }[] {
  const required = requiredOf(cands.length, policy.percent);
  const base = new Map<string, string[]>();
  const score = (c: Candidate) =>
    (policy.includeFailing && failing.has(c.id) ? 8 : 0) +
    (policy.includeChanged && changed?.has(c.id) ? 4 : 0) +
    (c.priority === 'High' ? 2 : 0) +
    (isCritical(c.criticality) ? 1 : 0);
  for (const c of cands) {
    const r: string[] = [];
    if (policy.includeFailing && failing.has(c.id))
      r.push(`Failing in the latest automation run (${failing.get(c.id)})`);
    if (policy.includeChanged && changed?.has(c.id)) r.push('Affected by changed files');
    if (c.priority === 'High') r.push(isCritical(c.criticality) ? 'High-priority critical flow' : 'High priority');
    else if (isCritical(c.criticality)) r.push(`Critical flow (${c.priority ?? 'no'} priority)`);
    base.set(c.id, r);
  }
  const order = [...cands].sort(
    (a, b) =>
      score(b) - score(a) || (RANK[b.priority ?? ''] ?? 0) - (RANK[a.priority ?? ''] ?? 0) || a.id.localeCompare(b.id),
  );
  const picked = new Map<string, string[]>();
  const pick = (c: Candidate, extra: string | null) => {
    const r = picked.get(c.id) ?? [...base.get(c.id)!];
    if (extra && !r.includes(extra)) r.push(extra);
    picked.set(c.id, r);
  };
  if (policy.includeFailing) for (const c of order) if (failing.has(c.id)) pick(c, null);
  if (policy.perFeature)
    for (const feature of [...new Set(order.map((c) => c.feature))].sort()) {
      const inFeature = order.filter((c) => c.feature === feature);
      const already = inFeature.find((c) => picked.has(c.id));
      pick(already ?? inFeature[0], `Covers feature ${feature}`);
    }
  for (const c of order) {
    if (picked.size >= required) break;
    if (!picked.has(c.id)) pick(c, `Fills the ${policy.percent}% sample`);
  }
  return order.filter((c) => picked.has(c.id)).map((c) => ({ id: c.id, reasons: picked.get(c.id)! }));
}

// --- task status -----------------------------------------------------------------------------------------------------
interface TaskRow {
  task_id: number;
  sample_id: number;
  case_id: string;
  case_title: string;
  case_hash: string;
  feature: string;
  priority: string | null;
  reasons_json: string;
  assignee_user_id: number | null;
  assigned_by: number | null;
  assigned_at: string | null;
  due_at: string | null;
  started_at: string | null;
  scope_kind: ManualScopeKind;
  scope_id: string;
  sample_status: 'open' | 'superseded';
  assignee_name: string | null;
  assigned_by_name: string | null;
}

interface ResultRow {
  result_id: number;
  task_id: number;
  tester_user_id: number;
  outcome: 'passed' | 'failed' | 'blocked';
  actual_result: string;
  notes: string | null;
  environment: string | null;
  defect_ref: string | null;
  case_hash: string;
  automation_json: string | null;
  submitted_at: string;
  tester: string;
}

interface ResolutionRow {
  resolution_id: number;
  task_id: number;
  result_id: number;
  kind: 'confirm_failure' | 'retest';
  reason: string;
  defect_ref: string | null;
  decided_at: string;
  by_name: string;
}

interface ExceptionRow {
  exception_id: number;
  task_id: number;
  result_id: number;
  blocker: 'failed' | 'mismatch' | 'blocked';
  reason: string;
  authorized_at: string;
  by_name: string;
  case_id: string;
}

const TASK_SELECT = `SELECT t.*, s.scope_kind, s.scope_id, s.status AS sample_status, a.display_name AS assignee_name,
    b.display_name AS assigned_by_name
  FROM manual_task t JOIN manual_sample s ON s.sample_id = t.sample_id
  LEFT JOIN app_user a ON a.user_id = t.assignee_user_id LEFT JOIN app_user b ON b.user_id = t.assigned_by`;

const inList = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** Everything needed to derive the status of these tasks, read in a few queries. */
function taskContext(db: Db, rows: TaskRow[]) {
  const ids = rows.map((r) => r.task_id);
  const results = new Map<number, ResultRow[]>();
  const resolutions = new Map<number, ResolutionRow[]>();
  const exceptions = new Map<number, ExceptionRow[]>();
  const evidence = new Map<number, number>();
  if (ids.length) {
    for (const r of db
      .prepare(
        `SELECT m.*, u.display_name AS tester FROM manual_result m JOIN app_user u ON u.user_id = m.tester_user_id
         WHERE m.task_id IN (${inList(ids.length)}) ORDER BY m.result_id DESC`,
      )
      .all(...ids) as unknown as ResultRow[])
      results.set(r.task_id, [...(results.get(r.task_id) ?? []), r]);
    for (const r of db
      .prepare(
        `SELECT m.*, u.display_name AS by_name FROM manual_resolution m JOIN app_user u ON u.user_id = m.decided_by
         WHERE m.task_id IN (${inList(ids.length)}) ORDER BY m.resolution_id DESC`,
      )
      .all(...ids) as unknown as ResolutionRow[])
      resolutions.set(r.task_id, [...(resolutions.get(r.task_id) ?? []), r]);
    for (const r of db
      .prepare(
        `SELECT e.*, u.display_name AS by_name, t.case_id FROM release_exception e
         JOIN app_user u ON u.user_id = e.authorized_by JOIN manual_task t ON t.task_id = e.task_id
         WHERE e.task_id IN (${inList(ids.length)}) ORDER BY e.exception_id DESC`,
      )
      .all(...ids) as unknown as ExceptionRow[])
      exceptions.set(r.task_id, [...(exceptions.get(r.task_id) ?? []), r]);
    for (const r of db
      .prepare(
        `SELECT task_id, COUNT(*) AS n FROM manual_evidence WHERE task_id IN (${inList(ids.length)}) GROUP BY task_id`,
      )
      .all(...ids) as { task_id: number; n: number }[])
      evidence.set(r.task_id, r.n);
  }
  const automation = automationOutcomes(db, [...new Set(rows.map((r) => r.case_id))]);
  return { results, resolutions, exceptions, evidence, automation };
}

const resultInfo = (r: ResultRow, sampledHash: string): ManualResultInfo => ({
  resultId: r.result_id,
  outcome: r.outcome,
  actualResult: r.actual_result,
  notes: r.notes,
  environment: r.environment,
  defectRef: r.defect_ref,
  tester: r.tester,
  submittedAt: r.submitted_at,
  caseChanged: r.case_hash !== sampledHash,
  automationAtSubmit: r.automation_json ? (JSON.parse(r.automation_json) as AutomationOutcome) : null,
});

const resolutionInfo = (r: ResolutionRow): ManualResolutionInfo => ({
  resolutionId: r.resolution_id,
  resultId: r.result_id,
  kind: r.kind,
  reason: r.reason,
  defectRef: r.defect_ref,
  by: r.by_name,
  at: r.decided_at,
});

const exceptionInfo = (r: ExceptionRow): ReleaseExceptionInfo => ({
  exceptionId: r.exception_id,
  taskId: r.task_id,
  caseId: r.case_id,
  resultId: r.result_id,
  blocker: r.blocker,
  reason: r.reason,
  by: r.by_name,
  at: r.authorized_at,
});

/** A task's status from its latest result, the automation result now and any decision on that result. */
export function deriveStatus(
  task: Pick<TaskRow, 'assignee_user_id' | 'started_at'>,
  latest: Pick<ResultRow, 'result_id' | 'outcome'> | undefined,
  decision: Pick<ResolutionRow, 'kind'> | undefined,
  automation: AutomationOutcome['status'],
): ManualStatus {
  if (!latest) return task.started_at ? 'in_progress' : task.assignee_user_id ? 'assigned' : 'pending';
  if (decision?.kind === 'retest') return task.assignee_user_id ? 'in_progress' : 'pending';
  if (latest.outcome === 'blocked') return 'blocked';
  if (decision?.kind === 'confirm_failure') return 'failed';
  if (latest.outcome === 'passed') return automation === 'failed' ? 'mismatch' : 'passed';
  return automation === 'passed' ? 'mismatch' : 'failed';
}

export interface Viewer {
  user: SessionUser | null;
  /** Holds manual.assign: sees automation results before a manual result exists. */
  canAssign: boolean;
}

function toTaskInfo(
  row: TaskRow,
  ctx: ReturnType<typeof taskContext>,
  viewer: Viewer,
  now: number,
  currentHash?: string,
) {
  const results = ctx.results.get(row.task_id) ?? [];
  const latest = results[0];
  const decision = latest
    ? (ctx.resolutions.get(row.task_id) ?? []).find((d) => d.result_id === latest.result_id)
    : undefined;
  const auto = ctx.automation.get(row.case_id) ?? { status: null, projects: [] };
  const status = deriveStatus(row, latest, decision, auto.status);
  const exception = latest
    ? (ctx.exceptions.get(row.task_id) ?? []).find((e) => e.result_id === latest.result_id)
    : undefined;
  const hidden = !latest && !viewer.canAssign;
  const info: ManualTaskInfo = {
    taskId: row.task_id,
    sampleId: row.sample_id,
    scopeKind: row.scope_kind,
    scopeId: row.scope_id,
    caseId: row.case_id,
    caseTitle: row.case_title,
    feature: row.feature,
    priority: row.priority,
    reasons: JSON.parse(row.reasons_json) as string[],
    assignee: row.assignee_user_id ? { userId: row.assignee_user_id, name: row.assignee_name ?? '' } : null,
    assignedBy: row.assigned_by_name,
    assignedAt: row.assigned_at,
    dueAt: row.due_at,
    overdue:
      !!row.due_at &&
      ['pending', 'assigned', 'in_progress'].includes(status) &&
      row.sample_status === 'open' &&
      Date.parse(row.due_at) < now,
    startedAt: row.started_at,
    status,
    latestResult: latest ? resultInfo(latest, row.case_hash) : null,
    resultCount: results.length,
    automation: hidden ? null : auto,
    automationHidden: hidden,
    resolution: decision ? resolutionInfo(decision) : null,
    exception: exception && ['failed', 'mismatch', 'blocked'].includes(status) ? exceptionInfo(exception) : null,
    evidenceCount: ctx.evidence.get(row.task_id) ?? 0,
    caseChanged: currentHash !== undefined && currentHash !== row.case_hash,
  };
  return info;
}

export function tasksOf(
  db: Db,
  where: string,
  params: (string | number)[],
  viewer: Viewer,
  hashes?: Map<string, string>,
) {
  const rows = db.prepare(`${TASK_SELECT} WHERE ${where} ORDER BY t.task_id`).all(...params) as unknown as TaskRow[];
  const ctx = taskContext(db, rows);
  const now = Date.now();
  return rows.map((r) => toTaskInfo(r, ctx, viewer, now, hashes?.get(r.case_id)));
}

export function progressOf(tasks: ManualTaskInfo[]): ManualProgress {
  const n = (s: ManualStatus[]) => tasks.filter((t) => s.includes(t.status)).length;
  return {
    selected: tasks.length,
    withResult: tasks.filter((t) => t.latestResult && t.status !== 'in_progress' && t.status !== 'pending').length,
    passed: n(['passed']),
    failed: n(['failed']),
    blocked: n(['blocked']),
    mismatch: n(['mismatch']),
    open: n(['pending', 'assigned', 'in_progress']),
    overdue: tasks.filter((t) => t.overdue).length,
  };
}

// --- samples ---------------------------------------------------------------------------------------------------------
interface SampleRow {
  sample_id: number;
  scope_kind: ManualScopeKind;
  scope_id: string;
  status: 'open' | 'superseded';
  policy_json: string;
  eligible_count: number;
  required_count: number;
  population_json: string;
  build_id: string | null;
  created_by: number | null;
  created_at: string;
  locked_at: string | null;
  superseded_at: string | null;
  supersede_reason: string | null;
  created_name: string | null;
  superseded_name: string | null;
  build_no: number | null;
}

const SAMPLE_SELECT = `SELECT s.*, c.display_name AS created_name, x.display_name AS superseded_name, b.build_no
  FROM manual_sample s LEFT JOIN app_user c ON c.user_id = s.created_by LEFT JOIN app_user x ON x.user_id = s.superseded_by
  LEFT JOIN build b ON b.build_id = s.build_id`;

function sampleHead(r: SampleRow, tasks: ManualTaskInfo[]): Omit<ManualSampleInfo, 'tasks' | 'population'> {
  return {
    sampleId: r.sample_id,
    scopeKind: r.scope_kind,
    scopeId: r.scope_id,
    status: r.status,
    policy: JSON.parse(r.policy_json) as ManualSampleInfo['policy'],
    eligibleCount: r.eligible_count,
    requiredCount: r.required_count,
    buildId: r.build_id,
    buildNo: r.build_no,
    createdBy: r.created_name ?? 'unknown',
    createdAt: r.created_at,
    lockedAt: r.locked_at,
    supersededAt: r.superseded_at,
    supersededBy: r.superseded_name,
    supersedeReason: r.supersede_reason,
    progress: progressOf(tasks),
  };
}

export function openSampleRow(db: Db, kind: ManualScopeKind, id: string) {
  return db
    .prepare(`${SAMPLE_SELECT} WHERE s.scope_kind = ? AND s.scope_id = ? AND s.status = 'open'`)
    .get(kind, id) as SampleRow | undefined;
}

export function sampleInfo(db: Db, r: SampleRow, viewer: Viewer, hashes?: Map<string, string>): ManualSampleInfo {
  const tasks = tasksOf(db, 't.sample_id = ?', [r.sample_id], viewer, hashes);
  return {
    ...sampleHead(r, tasks),
    population: JSON.parse(r.population_json) as ManualSampleInfo['population'],
    tasks,
  };
}

export function previousSamples(db: Db, kind: ManualScopeKind, id: string, viewer: Viewer) {
  return (
    db
      .prepare(
        `${SAMPLE_SELECT} WHERE s.scope_kind = ? AND s.scope_id = ? AND s.status = 'superseded' ORDER BY s.sample_id DESC`,
      )
      .all(kind, id) as unknown as SampleRow[]
  ).map((r) => sampleHead(r, tasksOf(db, 't.sample_id = ?', [r.sample_id], viewer)));
}

/** Latest automation status per case, for "previously failing". */
export function failingNow(db: Db, ids: string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const [id, o] of automationOutcomes(db, ids))
    if (o.status === 'failed')
      m.set(
        id,
        o.projects
          .filter((p) => p.status === 'failed' || p.status === 'broken')
          .map((p) => p.project)
          .join(', '),
      );
  return m;
}

export function preview(
  db: Db,
  loaded: LoadedCases,
  kind: ManualScopeKind,
  id: string,
  policy: ManualPolicy,
  changed: { cases: Set<string> | null; note: string | null },
): ManualSelectionPreview {
  const cands = eligibleCases(loaded, kind, id, policy);
  const notes: string[] = [];
  if (changed.note && policy.includeChanged) notes.push(changed.note);
  if (!cands.length)
    notes.push(
      policy.eligibility === 'critical'
        ? 'No approved or automated case here is marked "Criticality: Critical", so no manual check is required.'
        : 'No approved or automated case here is marked Critical or has High priority, so no manual check is required.',
    );
  return {
    eligible: cands.map((c) => ({
      id: c.id,
      title: c.title,
      feature: c.feature,
      priority: c.priority,
      criticality: c.criticality,
    })),
    requiredCount: requiredOf(cands.length, policy.percent),
    selected: selectSample(
      cands,
      policy,
      failingNow(
        db,
        cands.map((c) => c.id),
      ),
      changed.cases,
    ),
    notes,
  };
}

/** Why a sample cannot be calculated for this scope now, or null. */
export function cannotSample(db: Db, loaded: LoadedCases, kind: ManualScopeKind, id: string): string | null {
  if (kind === 'requirement') {
    const r = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(id) as { state: string } | undefined;
    if (!r) return 'Requirement not found.';
    if (r.state !== 'active') return `The requirement is ${r.state}.`;
    const ci = db
      .prepare(`SELECT status FROM lifecycle_stage WHERE req_id = ? AND stage_key = 'ci_execution'`)
      .get(id) as { status: string } | undefined;
    if (ci?.status !== 'completed') return 'CI execution has not completed for this requirement yet.';
    return null;
  }
  if (!loaded.inventory.cases.some((c) => c.feature === id)) return 'Suite not found.';
  return null;
}

export function createSample(
  db: Db,
  loaded: LoadedCases,
  user: SessionUser,
  kind: ManualScopeKind,
  id: string,
  body: { reason?: unknown },
  changed: { cases: Set<string> | null; note: string | null },
): ManualSampleInfo {
  const blocked = cannotSample(db, loaded, kind, id);
  if (blocked) throw new HttpError(409, blocked);
  const policy = currentPolicy(db);
  const cands = eligibleCases(loaded, kind, id, policy);
  const selected = selectSample(
    cands,
    policy,
    failingNow(
      db,
      cands.map((c) => c.id),
    ),
    changed.cases,
  );
  const reason = text(body.reason, 'reason', 1000, false);
  const at = new Date().toISOString();
  const byId = new Map(cands.map((c) => [c.id, c]));
  const build = db.prepare('SELECT build_id FROM build ORDER BY build_no DESC LIMIT 1').get() as
    { build_id: string } | undefined;
  const sampleId = tx(db, () => {
    const open = openSampleRow(db, kind, id);
    if (open) {
      if (!reason) throw new HttpError(409, 'A sample already exists: give a reason to calculate a new one.');
      db.prepare(
        `UPDATE manual_sample SET status = 'superseded', superseded_at = ?, superseded_by = ?, supersede_reason = ? WHERE sample_id = ?`,
      ).run(at, user.userId, reason, open.sample_id);
    }
    const applied = {
      policyId: policy.policyId,
      percent: policy.percent,
      eligibility: policy.eligibility,
      perFeature: policy.perFeature,
      includeFailing: policy.includeFailing,
      includeChanged: policy.includeChanged,
      dueDays: policy.dueDays,
      evidenceRequired: policy.evidenceRequired,
    };
    const r = db
      .prepare(
        `INSERT INTO manual_sample (scope_kind, scope_id, policy_json, eligible_count, required_count, population_json,
           build_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        kind,
        id,
        JSON.stringify(applied),
        cands.length,
        requiredOf(cands.length, policy.percent),
        JSON.stringify(cands.map((c) => ({ id: c.id, priority: c.priority, criticality: c.criticality }))),
        build?.build_id ?? null,
        user.userId,
        at,
      );
    const sid = Number(r.lastInsertRowid);
    const ins = db.prepare(
      `INSERT INTO manual_task (sample_id, case_id, case_title, case_hash, feature, priority, reasons_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of selected) {
      const c = byId.get(s.id)!;
      ins.run(sid, c.id, c.title, c.hash, c.feature, c.priority, JSON.stringify(s.reasons));
    }
    audit(
      db,
      user,
      open ? 'manual.resample' : 'manual.sample',
      `${kind}:${id}`,
      {
        prev: open ? `sample ${open.sample_id}${open.locked_at ? ' (validation had started)' : ''}` : null,
        next: `sample ${sid}: ${selected.length} of ${cands.length} eligible (required ${requiredOf(cands.length, policy.percent)})`,
        reason,
        detail: selected.map((s) => s.id).join(', ') || 'no eligible case',
      },
      at,
    );
    return sid;
  });
  return sampleInfo(db, db.prepare(`${SAMPLE_SELECT} WHERE s.sample_id = ?`).get(sampleId) as unknown as SampleRow, {
    user,
    canAssign: true,
  });
}

// --- task actions ----------------------------------------------------------------------------------------------------
function taskRow(db: Db, taskId: number): TaskRow {
  const r = db.prepare(`${TASK_SELECT} WHERE t.task_id = ?`).get(taskId) as TaskRow | undefined;
  if (!r) throw new HttpError(404, 'task not found');
  return r;
}

function liveTask(db: Db, taskId: number, viewer: Viewer) {
  const row = taskRow(db, taskId);
  const info = tasksOf(db, 't.task_id = ?', [taskId], viewer)[0];
  return { row, info };
}

const openOnly = (row: TaskRow) => {
  if (row.sample_status !== 'open') throw new HttpError(409, 'This sample was superseded; its tasks are closed.');
};

const lock = (db: Db, sampleId: number, at: string) =>
  db.prepare('UPDATE manual_sample SET locked_at = ? WHERE sample_id = ? AND locked_at IS NULL').run(at, sampleId);

export function assignTask(db: Db, user: SessionUser, taskId: number, body: Record<string, unknown>) {
  const { row, info } = liveTask(db, taskId, { user, canAssign: true });
  openOnly(row);
  if (!['pending', 'assigned', 'in_progress'].includes(info.status))
    throw new HttpError(409, `This task has a ${info.status} result; ask for a retest before reassigning it.`);
  const userId = body.userId;
  if (typeof userId !== 'number' || !Number.isInteger(userId)) throw new HttpError(400, 'userId is required');
  const target = db
    .prepare('SELECT user_id, display_name, role, disabled_at FROM app_user WHERE user_id = ?')
    .get(userId) as
    { user_id: number; display_name: string; role: SessionUser['role']; disabled_at: string | null } | undefined;
  if (!target || target.disabled_at) throw new HttpError(400, 'assign an active account');
  if (!effectivePermissions(db, target.role).has('manual.execute'))
    throw new HttpError(409, `${target.display_name} may not perform manual validation (manual.execute).`);
  let due: string;
  if (body.dueAt === undefined || body.dueAt === null || body.dueAt === '') {
    due = new Date(Date.now() + currentPolicy(db).dueDays * 86_400_000).toISOString();
  } else {
    if (typeof body.dueAt !== 'string' || Number.isNaN(Date.parse(body.dueAt)))
      throw new HttpError(400, 'dueAt must be a date');
    due = new Date(body.dueAt).toISOString();
    if (Date.parse(due) < Date.now() - 86_400_000) throw new HttpError(400, 'dueAt is in the past');
  }
  const at = new Date().toISOString();
  tx(db, () => {
    // A reassignment restarts the work: the new person starts it themselves.
    db.prepare(
      `UPDATE manual_task SET assignee_user_id = ?, assigned_by = ?, assigned_at = ?, due_at = ?,
         started_at = CASE WHEN assignee_user_id = ? THEN started_at ELSE NULL END WHERE task_id = ?`,
    ).run(userId, user.userId, at, due, userId, taskId);
    audit(
      db,
      user,
      'manual.assign',
      `${row.case_id} (sample ${row.sample_id})`,
      { prev: row.assignee_name ?? 'unassigned', next: `${target.display_name}, due ${due.slice(0, 10)}` },
      at,
    );
  });
  return tasksOf(db, 't.task_id = ?', [taskId], { user, canAssign: true })[0];
}

const assigneeOnly = (row: TaskRow, user: SessionUser) => {
  if (row.assignee_user_id !== user.userId)
    throw new HttpError(403, 'Only the person this task is assigned to may do this.');
};

export function startTask(db: Db, user: SessionUser, taskId: number, viewer: Viewer) {
  const { row, info } = liveTask(db, taskId, viewer);
  openOnly(row);
  assigneeOnly(row, user);
  if (info.status !== 'assigned') return info;
  const at = new Date().toISOString();
  tx(db, () => {
    db.prepare('UPDATE manual_task SET started_at = ? WHERE task_id = ?').run(at, taskId);
    lock(db, row.sample_id, at);
    audit(
      db,
      user,
      'manual.start',
      `${row.case_id} (sample ${row.sample_id})`,
      { prev: 'assigned', next: 'in progress' },
      at,
    );
  });
  return tasksOf(db, 't.task_id = ?', [taskId], viewer)[0];
}

export function submitResult(
  db: Db,
  loaded: LoadedCases,
  user: SessionUser,
  taskId: number,
  body: Record<string, unknown>,
  viewer: Viewer,
) {
  const { row, info } = liveTask(db, taskId, { user, canAssign: true });
  openOnly(row);
  assigneeOnly(row, user);
  if (!['assigned', 'in_progress', 'blocked'].includes(info.status))
    throw new HttpError(409, `A ${info.status} result is recorded; a new one needs a retest decision first.`);
  const outcome = body.outcome;
  if (outcome !== 'passed' && outcome !== 'failed' && outcome !== 'blocked')
    throw new HttpError(400, 'outcome must be passed, failed or blocked');
  const actual = text(body.actualResult, 'actualResult', 5000, true)!;
  const notes = text(body.notes, 'notes', 5000, false);
  const environment = text(body.environment, 'environment', 300, false);
  const defect = text(body.defectRef, 'defectRef', 300, false);
  const policy = (
    JSON.parse(
      (
        db.prepare('SELECT policy_json FROM manual_sample WHERE sample_id = ?').get(row.sample_id) as {
          policy_json: string;
        }
      ).policy_json,
    ) as { evidenceRequired: EvidenceRule }
  ).evidenceRequired;
  if (policy === 'always' || (policy === 'failed' && outcome === 'failed')) {
    const since = info.latestResult?.submittedAt ?? '';
    const n = (
      db
        .prepare('SELECT COUNT(*) AS n FROM manual_evidence WHERE task_id = ? AND uploaded_at > ?')
        .get(taskId, since) as {
        n: number;
      }
    ).n;
    if (!n)
      throw new HttpError(
        409,
        `Attach evidence first: the policy requires it ${policy === 'always' ? 'for every result' : 'for a failed result'}.`,
      );
  }
  const current = loaded.details.get(row.case_id);
  const hash = current ? caseHash(current) : row.case_hash;
  const auto = automationOutcomes(db, [row.case_id]).get(row.case_id) ?? { status: null, projects: [] };
  const at = new Date().toISOString();
  tx(db, () => {
    db.prepare(
      `INSERT INTO manual_result (task_id, tester_user_id, outcome, actual_result, notes, environment, defect_ref, case_hash,
         automation_json, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(taskId, user.userId, outcome, actual, notes, environment, defect, hash, JSON.stringify(auto), at);
    db.prepare('UPDATE manual_task SET started_at = COALESCE(started_at, ?) WHERE task_id = ?').run(at, taskId);
    lock(db, row.sample_id, at);
    audit(
      db,
      user,
      'manual.result',
      `${row.case_id} (sample ${row.sample_id})`,
      { prev: info.status, next: outcome, detail: defect ? `defect ${defect}` : null },
      at,
    );
  });
  return tasksOf(db, 't.task_id = ?', [taskId], viewer)[0];
}

export function resolveTask(db: Db, user: SessionUser, taskId: number, body: Record<string, unknown>) {
  const viewer = { user, canAssign: true };
  const { row, info } = liveTask(db, taskId, viewer);
  openOnly(row);
  const kind = body.kind;
  if (kind !== 'confirm_failure' && kind !== 'retest')
    throw new HttpError(400, 'kind must be confirm_failure or retest');
  const allowed = kind === 'retest' ? ['failed', 'mismatch', 'blocked'] : ['failed', 'mismatch'];
  if (!allowed.includes(info.status) || !info.latestResult)
    throw new HttpError(
      409,
      `A ${info.status} task cannot be ${kind === 'retest' ? 'sent for retest' : 'confirmed as failed'}.`,
    );
  if (kind === 'confirm_failure' && info.status === 'failed' && info.resolution?.kind === 'confirm_failure')
    throw new HttpError(409, 'This failure is already confirmed.');
  const reason = text(body.reason, 'reason', 2000, true)!;
  const defect = text(body.defectRef, 'defectRef', 300, false);
  const at = new Date().toISOString();
  tx(db, () => {
    db.prepare(
      `INSERT INTO manual_resolution (task_id, result_id, kind, reason, defect_ref, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(taskId, info.latestResult!.resultId, kind, reason, defect, user.userId, at);
    audit(
      db,
      user,
      kind === 'retest' ? 'manual.retest' : 'manual.confirm-failure',
      `${row.case_id} (sample ${row.sample_id})`,
      {
        prev: info.status,
        next: kind === 'retest' ? 'retest requested' : 'failed (confirmed)',
        reason,
        detail: defect,
      },
      at,
    );
  });
  return tasksOf(db, 't.task_id = ?', [taskId], viewer)[0];
}

export function authorizeException(db: Db, user: SessionUser, taskId: number, body: Record<string, unknown>) {
  const viewer = { user, canAssign: true };
  const { row, info } = liveTask(db, taskId, viewer);
  openOnly(row);
  if (body.authorize !== true) throw new HttpError(400, 'Confirm the exception explicitly (authorize: true).');
  if (!['failed', 'mismatch', 'blocked'].includes(info.status) || !info.latestResult)
    throw new HttpError(
      409,
      `Only a failed, mismatched or blocked result can have a release exception (this one is ${info.status}).`,
    );
  if (info.exception) throw new HttpError(409, 'This result already has an authorized exception.');
  const reason = text(body.reason, 'reason', 2000, true)!;
  if (reason.length < 20) throw new HttpError(400, 'Explain the exception (at least 20 characters).');
  const at = new Date().toISOString();
  tx(db, () => {
    db.prepare(
      `INSERT INTO release_exception (task_id, result_id, blocker, reason, authorized_by, authorized_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(taskId, info.latestResult!.resultId, info.status, reason, user.userId, at);
    audit(
      db,
      user,
      'release.exception',
      `${row.case_id} (sample ${row.sample_id})`,
      { prev: `${info.status} (blocking)`, next: `${info.status} (exception authorized; result unchanged)`, reason },
      at,
    );
  });
  return tasksOf(db, 't.task_id = ?', [taskId], viewer)[0];
}

// --- evidence --------------------------------------------------------------------------------------------------------
export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
const EVIDENCE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  log: 'text/plain',
  json: 'application/json',
  webm: 'video/webm',
  mp4: 'video/mp4',
};
const MAGIC: Record<string, (b: Uint8Array) => boolean> = {
  png: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8,
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  gif: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46,
  webp: (b) => Buffer.from(b.slice(0, 4)).toString() === 'RIFF' && Buffer.from(b.slice(8, 12)).toString() === 'WEBP',
  pdf: (b) => Buffer.from(b.slice(0, 5)).toString() === '%PDF-',
  webm: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  mp4: (b) => Buffer.from(b.slice(4, 8)).toString() === 'ftyp',
};

export const evidenceDir = (root: string) => path.join(root, '.dashboard', 'evidence');

export function addEvidence(db: Db, root: string, user: SessionUser, taskId: number, body: Record<string, unknown>) {
  const row = taskRow(db, taskId);
  openOnly(row);
  assigneeOnly(row, user);
  const rawName = typeof body.name === 'string' ? body.name : '';
  const name = path.basename(rawName.replace(/\\/g, '/')).trim();
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 200 || /[\u0000-\u001f<>:"|?*]/.test(name)) throw new HttpError(400, 'invalid file name');
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const mediaType = EVIDENCE_TYPES[ext];
  if (!mediaType) throw new HttpError(415, `Evidence must be one of: ${Object.keys(EVIDENCE_TYPES).join(', ')}`);
  const b64 = body.contentBase64;
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64))
    throw new HttpError(400, 'contentBase64 must be base64');
  if (b64.length > Math.ceil(MAX_EVIDENCE_BYTES / 3) * 4) throw new HttpError(413, 'Evidence must be at most 10 MB.');
  const bytes = new Uint8Array(Buffer.from(b64, 'base64'));
  if (!bytes.length) throw new HttpError(400, 'The file is empty.');
  if (bytes.length > MAX_EVIDENCE_BYTES) throw new HttpError(413, 'Evidence must be at most 10 MB.');
  if (MAGIC[ext] && !MAGIC[ext](bytes)) throw new HttpError(415, `The file is not a real .${ext} file.`);
  if (mediaType.startsWith('text/') || mediaType === 'application/json') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new HttpError(415, 'A text file must be UTF-8.');
    }
  }
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const at = new Date().toISOString();
  // The stored name is chosen here, never from the upload's name; the row cannot change once written.
  const rel = `${taskId}/${crypto.randomUUID()}.${ext}`;
  return tx(db, () => {
    const r = db
      .prepare(
        `INSERT INTO manual_evidence (task_id, file_name, media_type, byte_size, sha256, stored_path, uploaded_by, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(taskId, name, mediaType, bytes.length, sha, rel, user.userId, at);
    const id = Number(r.lastInsertRowid);
    fs.mkdirSync(path.join(evidenceDir(root), String(taskId)), { recursive: true });
    fs.writeFileSync(path.join(evidenceDir(root), rel), bytes, { flag: 'wx' });
    audit(
      db,
      user,
      'manual.evidence',
      `${row.case_id} (sample ${row.sample_id})`,
      { next: `${name} (${bytes.length} bytes)`, detail: `sha256 ${sha}` },
      at,
    );
    return { evidenceId: id, rel };
  });
}

export function evidenceList(db: Db, taskId: number): ManualEvidenceInfo[] {
  return (
    db
      .prepare(
        `SELECT e.*, u.display_name FROM manual_evidence e JOIN app_user u ON u.user_id = e.uploaded_by
         WHERE e.task_id = ? ORDER BY e.evidence_id`,
      )
      .all(taskId) as {
      evidence_id: number;
      file_name: string;
      media_type: string;
      byte_size: number;
      sha256: string;
      uploaded_at: string;
      display_name: string;
    }[]
  ).map((e) => ({
    evidenceId: e.evidence_id,
    fileName: e.file_name,
    mediaType: e.media_type,
    byteSize: e.byte_size,
    sha256: e.sha256,
    uploadedBy: e.display_name,
    uploadedAt: e.uploaded_at,
  }));
}

/** An evidence file for download: its path is checked to stay inside the evidence folder. */
export function evidenceFile(db: Db, root: string, evidenceId: number) {
  const e = db.prepare('SELECT * FROM manual_evidence WHERE evidence_id = ?').get(evidenceId) as
    { file_name: string; media_type: string; stored_path: string } | undefined;
  if (!e) return null;
  const base = path.resolve(evidenceDir(root));
  const file = path.resolve(base, e.stored_path);
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return null;
  return { file, name: e.file_name, mediaType: e.media_type };
}

// --- readiness -------------------------------------------------------------------------------------------------------
export const RELEASE_LABEL: Record<ReleaseStatus, string> = {
  ready: 'READY FOR RELEASE',
  blocked_approval: 'BLOCKED – APPROVAL PENDING',
  blocked_automation_pending: 'BLOCKED – AUTOMATION PENDING',
  blocked_automation_failed: 'BLOCKED – AUTOMATION FAILED',
  blocked_manual_pending: 'BLOCKED – MANUAL VALIDATION PENDING',
  blocked_manual_failed: 'BLOCKED – MANUAL VALIDATION FAILED',
  blocked_mismatch: 'BLOCKED – RESULT MISMATCH',
};
/** Which blocker names the release status when several hold: failures first, then waiting. */
export const PRECEDENCE: ReleaseStatus[] = [
  'blocked_manual_failed',
  'blocked_mismatch',
  'blocked_automation_failed',
  'blocked_approval',
  'blocked_automation_pending',
  'blocked_manual_pending',
];

export type Blocker = { status: ReleaseStatus; detail: string };

const list = (ids: string[]) => `${ids.slice(0, 6).join(', ')}${ids.length > 6 ? `, … (${ids.length})` : ''}`;

/** The manual side of a scope: what is required now, the open sample, and what blocks a release. */
export function manualSide(
  db: Db,
  loaded: LoadedCases,
  kind: ManualScopeKind,
  id: string,
  viewer: Viewer,
): {
  summary: ManualScopeSummary;
  sample: ManualSampleInfo | null;
  blockers: Blocker[];
  exceptions: ReleaseExceptionInfo[];
} {
  const policy = currentPolicy(db);
  const eligible = eligibleCases(loaded, kind, id, policy);
  const hashes = new Map(eligible.map((c) => [c.id, c.hash]));
  for (const c of loaded.inventory.cases)
    if (inScope(c, kind, id) && !hashes.has(c.id)) hashes.set(c.id, caseHash(loaded.details.get(c.id)));
  const row = openSampleRow(db, kind, id);
  const sample = row ? sampleInfo(db, row, viewer, hashes) : null;
  const required = requiredOf(eligible.length, policy.percent);
  const populationChanged =
    !!sample &&
    JSON.stringify(sample.population.map((p) => p.id).sort()) !== JSON.stringify(eligible.map((c) => c.id).sort());
  const blockers: Blocker[] = [];
  const exceptions: ReleaseExceptionInfo[] = [];
  if (!sample) {
    if (required > 0)
      blockers.push({
        status: 'blocked_manual_pending',
        detail: `No manual sample yet: ${required} of ${eligible.length} eligible critical-flow case(s) must be validated by hand.`,
      });
  } else {
    const open = sample.tasks.filter((t) => ['pending', 'assigned', 'in_progress'].includes(t.status));
    const by = (s: ManualStatus) => sample.tasks.filter((t) => t.status === s && !t.exception);
    for (const t of sample.tasks) if (t.exception) exceptions.push(t.exception);
    if (sample.tasks.length < sample.requiredCount)
      blockers.push({
        status: 'blocked_manual_pending',
        detail: `The sample holds ${sample.tasks.length} case(s) but ${sample.requiredCount} are required.`,
      });
    if (populationChanged && required > sample.tasks.length)
      blockers.push({
        status: 'blocked_manual_pending',
        detail: `The eligible cases changed since the sample was calculated: ${required} are required now. Calculate a new sample.`,
      });
    if (open.length)
      blockers.push({
        status: 'blocked_manual_pending',
        detail: `${open.length} of ${sample.tasks.length} manual check(s) have no result: ${list(open.map((t) => t.caseId))}`,
      });
    const blocked = by('blocked');
    if (blocked.length)
      blockers.push({
        status: 'blocked_manual_pending',
        detail: `Blocked, not executed: ${list(blocked.map((t) => t.caseId))}`,
      });
    const failed = by('failed');
    if (failed.length)
      blockers.push({
        status: 'blocked_manual_failed',
        detail: `Failed by hand: ${list(failed.map((t) => t.caseId))}`,
      });
    const mismatch = by('mismatch');
    if (mismatch.length)
      blockers.push({
        status: 'blocked_mismatch',
        detail: `Manual and automation results disagree: ${list(mismatch.map((t) => t.caseId))}`,
      });
  }
  const { tasks: _t, population: _p, ...head } = sample ?? { tasks: [], population: [] };
  return {
    summary: {
      scopeKind: kind,
      scopeId: id,
      eligibleNow: eligible.length,
      requiredNow: required,
      sample: sample ? (head as ManualScopeSummary['sample']) : null,
      populationChanged,
    },
    sample,
    blockers,
    exceptions,
  };
}

export function combineReadiness(
  blockers: Blocker[],
  exceptions: ReleaseExceptionInfo[],
  notes: string[],
): ReleaseReadiness {
  const status = PRECEDENCE.find((s) => blockers.some((b) => b.status === s)) ?? 'ready';
  return {
    status,
    label: RELEASE_LABEL[status],
    blockers: [...blockers]
      .sort((a, b) => PRECEDENCE.indexOf(a.status) - PRECEDENCE.indexOf(b.status))
      .map((b) => ({ ...b, label: RELEASE_LABEL[b.status] })),
    exceptions,
    notes: [
      ...notes,
      ...(status === 'ready' && exceptions.length
        ? [`Ready only because of ${exceptions.length} authorized exception(s); the results themselves are unchanged.`]
        : []),
    ],
  };
}

const APPROVAL_STAGES = ['analysis', 'plan_approval', 'case_approval', 'code_review'];
const AUTOMATION_STAGES = ['planning', 'case_generation', 'automation', 'quality', 'build', 'ci_execution'];

/** The non-manual blockers of a requirement: its lifecycle stages up to CI execution. */
export function requirementBlockers(db: Db, reqId: string): Blocker[] {
  const stages = db
    .prepare('SELECT stage_key, status FROM lifecycle_stage WHERE req_id = ? ORDER BY ordinal')
    .all(reqId) as { stage_key: string; status: string }[];
  const notDone = (k: string) => {
    const s = stages.find((x) => x.stage_key === k);
    return s && s.status !== 'completed' && s.status !== 'skipped' ? s : null;
  };
  const out: Blocker[] = [];
  const approvals = APPROVAL_STAGES.filter(notDone);
  if (approvals.length)
    out.push({
      status: 'blocked_approval',
      detail: `Not approved yet: ${approvals.map((k) => k.replace(/_/g, ' ')).join(', ')}`,
    });
  const ci = notDone('ci_execution');
  if (ci?.status === 'failed')
    out.push({ status: 'blocked_automation_failed', detail: 'Cases failed in CI on the build.' });
  const pending = AUTOMATION_STAGES.filter((k) => notDone(k) && !(k === 'ci_execution' && ci?.status === 'failed'));
  if (pending.length)
    out.push({
      status: 'blocked_automation_pending',
      detail: `Not finished: ${pending.map((k) => k.replace(/_/g, ' ')).join(', ')}`,
    });
  return out;
}

/** The task's case, steps and history, for the person doing it (automation hidden as the rules say). */
export function taskDetail(
  db: Db,
  loaded: LoadedCases,
  taskId: number,
  viewer: Viewer & { perms: Set<string> },
): ManualTaskDetail {
  const row = taskRow(db, taskId);
  const d = loaded.details.get(row.case_id);
  const info = tasksOf(db, 't.task_id = ?', [taskId], viewer, new Map([[row.case_id, caseHash(d)]]))[0];
  const ctx = taskContext(db, [row]);
  const isAssignee = !!viewer.user && viewer.user.userId === row.assignee_user_id;
  const open = row.sample_status === 'open';
  const policy = JSON.parse(
    (
      db.prepare('SELECT policy_json FROM manual_sample WHERE sample_id = ?').get(row.sample_id) as {
        policy_json: string;
      }
    ).policy_json,
  ) as { evidenceRequired: EvidenceRule };
  return {
    ...info,
    case: {
      file: d?.file ?? null,
      status: d?.status ?? null,
      dataImpact: d?.dataImpact ?? null,
      startingPoint: d?.startingPoint ?? null,
      steps: d?.steps ?? [],
      expected: d?.expected ?? [],
      notes: d?.notes ?? null,
      missing: !d,
    },
    results: (ctx.results.get(taskId) ?? []).map((r) => resultInfo(r, row.case_hash)),
    resolutions: (ctx.resolutions.get(taskId) ?? []).map(resolutionInfo),
    evidence: evidenceList(db, taskId),
    exceptions: (ctx.exceptions.get(taskId) ?? []).map(exceptionInfo),
    can: {
      start: open && isAssignee && viewer.perms.has('manual.execute') && info.status === 'assigned',
      submit:
        open &&
        isAssignee &&
        viewer.perms.has('manual.execute') &&
        ['assigned', 'in_progress', 'blocked'].includes(info.status),
      attach: open && isAssignee && viewer.perms.has('manual.execute'),
      resolve: open && viewer.perms.has('manual.resolve') && ['failed', 'mismatch', 'blocked'].includes(info.status),
      except:
        open &&
        viewer.perms.has('release.exception') &&
        ['failed', 'mismatch', 'blocked'].includes(info.status) &&
        !info.exception,
      assign: open && viewer.perms.has('manual.assign') && ['pending', 'assigned', 'in_progress'].includes(info.status),
    },
    evidenceRule: policy.evidenceRequired,
  };
}

/** Accounts that may be given manual validation. */
export function assignees(db: Db) {
  return (
    db
      .prepare('SELECT user_id, display_name, role FROM app_user WHERE disabled_at IS NULL ORDER BY display_name')
      .all() as {
      user_id: number;
      display_name: string;
      role: SessionUser['role'];
    }[]
  )
    .filter((u) => effectivePermissions(db, u.role).has('manual.execute'))
    .map((u) => ({ userId: u.user_id, name: u.display_name, role: u.role }));
}

/** Case IDs this person has an open task for without a result: their automation results stay hidden from them. */
export function hiddenCasesFor(db: Db, userId: number): Set<string> {
  return new Set(
    (
      db
        .prepare(
          `SELECT t.case_id FROM manual_task t JOIN manual_sample s ON s.sample_id = t.sample_id
           WHERE s.status = 'open' AND t.assignee_user_id = ?
             AND NOT EXISTS (SELECT 1 FROM manual_result r WHERE r.task_id = t.task_id)`,
        )
        .all(userId) as { case_id: string }[]
    ).map((r) => r.case_id),
  );
}

// --- lifecycle (requirement stages) ----------------------------------------------------------------------------------
/** What the manual_validation and reconciliation stages of a requirement should show; DB only (no case files). */
export function requirementManualState(db: Db, reqId: string) {
  const row = openSampleRow(db, 'requirement', reqId);
  if (!row) return null;
  const tasks = tasksOf(db, 't.sample_id = ?', [row.sample_id], { user: null, canAssign: true });
  return { sample: row, tasks, progress: progressOf(tasks) };
}
