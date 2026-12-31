// Change requests: the only way to change an approved test plan or test case from the dashboard.
//   1. Anyone with change.request names the version they looked at, a reason, and optionally the full new text.
//   2. A person with change.decide approves or rejects it (a reason is required to reject). The requester may withdraw
//      an open request.
//   3. Approving writes a NEW version into the repository file. The old version stays readable (plan_version /
//      case_version). The new version is not approved: a case becomes Needs-update (or stays Draft), the plan becomes
//      Draft (or "Changes requested" when no text was proposed), and the lifecycle goes back to that approval.
// A request whose artifact changed after it was raised cannot be approved (409): it is rejected or withdrawn, and a
// new one is raised against the current version.
import type { ChangeRequestInfo, ChangeRequestsView, ChangeRequestStatus, UserRole } from '../../shared/types.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import {
  appendReview,
  caseContent,
  findCaseBlock,
  normaliseContent,
  planContent,
  planRel,
  proposalProblem,
  readIfExists,
  repoFile,
  rewriteCase,
  rewritePlan,
  sha256,
} from './files.ts';
import { CASE_ID } from '../repo/cases.ts';
import { REQ_ID } from '../requirements/store.ts';
import { activeRequirement, commit, record, stageStatus, text } from './reviews.ts';
import { reworkFrom, stagesOf } from './stages.ts';
import { ingestCases, ingestPlan } from './sync.ts';

interface CrRow {
  cr_id: number;
  req_id: string;
  artifact_kind: 'plan' | 'case';
  artifact_id: string;
  base_version: number;
  base_hash: string;
  reason: string;
  proposed_content: string | null;
  status: ChangeRequestStatus;
  requested_by: number;
  requested_at: string;
  decided_by: number | null;
  decided_at: string | null;
  decision_comment: string | null;
  result_version: number | null;
}

function audit(
  db: Db,
  user: SessionUser,
  at: string,
  action: string,
  reqId: string,
  subject: string,
  prev: string | null,
  next: string | null,
  detail: string | null,
  reason: string | null,
) {
  db.prepare(
    `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
     VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(at, action, user.displayName, reqId, subject, prev, next, detail, user.userId, reason);
}

/** The current state of the artifact a request is about. */
function current(db: Db, root: string, reqId: string, kind: 'plan' | 'case', id: string, at: string) {
  if (kind === 'plan') {
    if (id !== reqId) throw new HttpError(400, 'a plan change names the requirement ID');
    const plan = ingestPlan(db, root, reqId, at);
    if (!plan) throw new HttpError(404, `${planRel(reqId)} does not exist`);
    return {
      version: plan.version,
      hash: plan.hash,
      status: plan.parsed.status,
      content: planContent(plan.text),
      rel: planRel(reqId),
      file: repoFile(root, planRel(reqId)),
      text: plan.text,
    };
  }
  const c = ingestCases(db, root, reqId, at).find((x) => x.id === id);
  if (!c) throw new HttpError(404, `case ${id} does not name ${reqId}`);
  const file = repoFile(root, c.file);
  const t = readIfExists(file);
  const block = t === null ? null : findCaseBlock(t, id);
  if (t === null || !block) throw new HttpError(409, `case ${id} is no longer in ${c.file}`);
  return {
    version: c.version,
    hash: c.hash,
    status: c.status,
    content: caseContent(block.lines),
    rel: c.file,
    file,
    text: t,
  };
}

/** The version number of this content: the existing one, or a new version recorded now (as the sync would). */
function versionOf(db: Db, kind: 'plan' | 'case', id: string, reqId: string, content: string, rel: string, at: string) {
  const hash = sha256(content);
  const table = kind === 'plan' ? 'plan_version' : 'case_version';
  const key = kind === 'plan' ? 'req_id' : 'case_id';
  const row = db.prepare(`SELECT version FROM ${table} WHERE ${key} = ? AND content_hash = ?`).get(id, hash) as
    { version: number } | undefined;
  if (row) return row.version;
  const v =
    ((db.prepare(`SELECT MAX(version) AS v FROM ${table} WHERE ${key} = ?`).get(id) as { v: number | null }).v ?? 0) +
    1;
  if (kind === 'plan')
    db.prepare(
      'INSERT INTO plan_version (req_id, version, content_hash, content, file_path, first_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(reqId, v, hash, content, rel, at);
  else
    db.prepare(
      'INSERT INTO case_version (case_id, version, req_id, content_hash, content, file_path, first_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, v, reqId, hash, content, rel, at);
  return v;
}

export function requestChange(
  db: Db,
  root: string,
  user: SessionUser,
  reqId: string,
  body: { kind?: unknown; artifactId?: unknown; contentHash?: unknown; reason?: unknown; proposedContent?: unknown },
): number {
  activeRequirement(db, reqId);
  const kind = body.kind;
  if (kind !== 'plan' && kind !== 'case') throw new HttpError(400, 'kind must be plan or case');
  const id = typeof body.artifactId === 'string' ? body.artifactId : '';
  if (!(kind === 'plan' ? REQ_ID : CASE_ID).test(id)) throw new HttpError(400, 'invalid artifactId');
  const reason = text(body.reason, 'reason', 4000, true)!;
  const raw = text(body.proposedContent, 'proposed text', 100_000, false);
  const proposed = raw === null ? null : normaliseContent(raw);
  const at = new Date().toISOString();
  let crId = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const now = current(db, root, reqId, kind, id, at);
    if (body.contentHash !== now.hash)
      throw new HttpError(409, 'It changed after you opened it. Reload and raise the request on the current version.');
    if (kind === 'case' && now.status === 'Deprecated')
      throw new HttpError(409, `Case ${id} is retired (Deprecated); raise a new case instead.`);
    if (proposed !== null) {
      const problem = proposalProblem(kind, id, proposed);
      if (problem) throw new HttpError(400, problem);
      if (proposed === normaliseContent(now.content))
        throw new HttpError(400, 'The proposed text is the same as the current version.');
    }
    crId = Number(
      db
        .prepare(
          `INSERT INTO change_request (req_id, artifact_kind, artifact_id, base_version, base_hash, reason, proposed_content, requested_by, requested_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(reqId, kind, id, now.version, now.hash, reason, proposed, user.userId, at).lastInsertRowid,
    );
    audit(
      db,
      user,
      at,
      'change.request',
      reqId,
      `CR-${crId} ${kind} ${id}`,
      null,
      'open',
      `version ${now.version}${proposed !== null ? ', with proposed text' : ''}`,
      reason,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return crId;
}

function openRequest(db: Db, reqId: string, crId: number): CrRow {
  const cr = db.prepare('SELECT * FROM change_request WHERE cr_id = ? AND req_id = ?').get(crId, reqId) as
    CrRow | undefined;
  if (!cr) throw new HttpError(404, `CR-${crId} not found for ${reqId}`);
  if (cr.status !== 'open') throw new HttpError(409, `CR-${crId} is already ${cr.status}.`);
  return cr;
}

export function withdrawChange(db: Db, user: SessionUser, reqId: string, crId: number): void {
  const cr = openRequest(db, reqId, crId);
  if (cr.requested_by !== user.userId)
    throw new HttpError(403, 'Only the person who raised a request can withdraw it.');
  const at = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      "UPDATE change_request SET status = 'withdrawn', decided_by = ?, decided_at = ? WHERE cr_id = ? AND status = 'open'",
    ).run(user.userId, at, crId);
    audit(
      db,
      user,
      at,
      'change.withdraw',
      reqId,
      `CR-${crId} ${cr.artifact_kind} ${cr.artifact_id}`,
      'open',
      'withdrawn',
      null,
      null,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function decideChange(
  db: Db,
  root: string,
  user: SessionUser,
  reqId: string,
  crId: number,
  body: { decision?: unknown; comment?: unknown },
): void {
  activeRequirement(db, reqId);
  const decision = body.decision;
  if (decision !== 'approve' && decision !== 'reject') throw new HttpError(400, 'decision must be approve or reject');
  const comment = text(body.comment, 'comment', 4000, decision === 'reject');
  const at = new Date();
  const iso = at.toISOString();
  const day = iso.slice(0, 10);

  commit(db, () => {
    const cr = openRequest(db, reqId, crId);
    const subject = `CR-${crId} ${cr.artifact_kind} ${cr.artifact_id}`;
    const requester = (
      db.prepare('SELECT display_name FROM app_user WHERE user_id = ?').get(cr.requested_by) as { display_name: string }
    ).display_name;
    const settle = (status: 'approved' | 'rejected', resultVersion: number | null) => {
      const r = db
        .prepare(
          `UPDATE change_request SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ?, result_version = ?
           WHERE cr_id = ? AND status = 'open'`,
        )
        .run(status, user.userId, iso, comment, resultVersion, crId);
      if (!r.changes) throw new HttpError(409, `CR-${crId} was decided by someone else just now.`);
      audit(
        db,
        user,
        iso,
        `change.${status === 'approved' ? 'approve' : 'reject'}`,
        reqId,
        subject,
        'open',
        status,
        resultVersion ? `new version ${resultVersion}` : null,
        comment,
      );
    };

    if (decision === 'reject') {
      settle('rejected', null);
      return [];
    }

    const now = current(db, root, reqId, cr.artifact_kind, cr.artifact_id, iso);
    if (now.hash !== cr.base_hash)
      throw new HttpError(
        409,
        `${cr.artifact_kind === 'plan' ? 'The plan' : `Case ${cr.artifact_id}`} changed after CR-${crId} was raised (it was version ${cr.base_version}, now ${now.version}). Reject it and raise a new request on the current version.`,
      );
    const automationStarted = stagesOf(db, reqId).find((s) => s.stage_key === 'automation')!.status !== 'pending';
    // After automation started, the change also sends automation, code review and quality back (reworkFrom refuses
    // once the build has started).
    const until = automationStarted ? 'quality' : 'case_approval';

    const note = `${day} — ${user.displayName} approved change request CR-${crId} from ${requester} on ${cr.artifact_kind === 'plan' ? 'the plan' : `case ${cr.artifact_id}`} (version ${cr.base_version}): ${cr.reason}${comment ? ` — ${comment}` : ''}`;
    const content = cr.proposed_content ?? now.content;
    const writes: { file: string; text: string }[] = [];

    // The person's decision on the reviewed version, so the lifecycle knows it was sent back.
    record(db, user, {
      reqId,
      kind: cr.artifact_kind,
      id: cr.artifact_id,
      version: cr.base_version,
      hash: cr.base_hash,
      decision: 'request_changes',
      comment: `CR-${crId} approved: ${cr.reason}`,
      at: iso,
      prev: now.status,
      next: null,
    });

    let newText: string;
    if (cr.artifact_kind === 'plan') {
      const status = cr.proposed_content !== null ? 'Draft' : 'Changes requested';
      newText = appendReview(rewritePlan(now.text, content, status), note);
      writes.push({ file: now.file, text: newText });
      const casesExist = ingestCases(db, root, reqId, iso).length > 0;
      reworkFrom(
        db,
        reqId,
        'planning',
        until,
        cr.proposed_content !== null
          ? `CR-${crId} approved: the changed plan needs approval`
          : `CR-${crId} approved: run /plan-requirement ${reqId} again`,
        iso,
      );
      if (casesExist) db.prepare('UPDATE requirement SET cases_stale_since = ? WHERE req_id = ?').run(iso, reqId);
    } else {
      const status = now.status === 'Approved' || now.status === 'Automated' ? 'Needs-update' : (now.status ?? 'Draft');
      newText = rewriteCase(now.text, cr.artifact_id, content, status);
      writes.push({ file: now.file, text: newText });
      if (stageStatus(db, reqId, 'case_approval') === 'completed')
        reworkFrom(
          db,
          reqId,
          'case_approval',
          until,
          `CR-${crId} approved: case ${cr.artifact_id} needs approval again`,
          iso,
        );
      const planFile = repoFile(root, planRel(reqId));
      const planText = readIfExists(planFile);
      if (planText !== null) writes.push({ file: planFile, text: appendReview(planText, note) });
    }
    // The new version, recorded now so the request can name it (no new version when no text was proposed).
    const written =
      cr.artifact_kind === 'plan' ? planContent(newText) : caseContent(findCaseBlock(newText, cr.artifact_id)!.lines);
    const version = versionOf(db, cr.artifact_kind, cr.artifact_id, reqId, written, now.rel, iso);
    settle('approved', version !== cr.base_version ? version : null);
    return writes;
  });
}

export function changeRequestsView(db: Db, reqId: string): ChangeRequestsView {
  const rows = db
    .prepare(
      `SELECT c.*, r.display_name AS requester, r.role AS requester_role, d.display_name AS decider
       FROM change_request c JOIN app_user r ON r.user_id = c.requested_by LEFT JOIN app_user d ON d.user_id = c.decided_by
       WHERE c.req_id = ? ORDER BY c.cr_id DESC`,
    )
    .all(reqId) as unknown as (CrRow & { requester: string; requester_role: UserRole; decider: string | null })[];
  const latestHash = (kind: 'plan' | 'case', id: string) =>
    (
      (kind === 'plan'
        ? db.prepare('SELECT content_hash FROM plan_version WHERE req_id = ? ORDER BY version DESC LIMIT 1').get(id)
        : db
            .prepare('SELECT content_hash FROM case_version WHERE case_id = ? ORDER BY version DESC LIMIT 1')
            .get(id)) as { content_hash: string } | undefined
    )?.content_hash ?? null;
  const baseContent = (kind: 'plan' | 'case', id: string, hash: string) =>
    (
      (kind === 'plan'
        ? db.prepare('SELECT content FROM plan_version WHERE req_id = ? AND content_hash = ?').get(id, hash)
        : db.prepare('SELECT content FROM case_version WHERE case_id = ? AND content_hash = ?').get(id, hash)) as
        { content: string } | undefined
    )?.content ?? null;
  const requests: ChangeRequestInfo[] = rows.map((r) => ({
    crId: r.cr_id,
    reqId: r.req_id,
    kind: r.artifact_kind,
    artifactId: r.artifact_id,
    baseVersion: r.base_version,
    baseHash: r.base_hash,
    baseContent: baseContent(r.artifact_kind, r.artifact_id, r.base_hash),
    reason: r.reason,
    proposedContent: r.proposed_content,
    status: r.status,
    requestedBy: r.requester,
    requestedByUserId: r.requested_by,
    requestedByRole: r.requester_role,
    requestedAt: r.requested_at,
    decidedBy: r.decider,
    decidedAt: r.decided_at,
    decisionComment: r.decision_comment,
    resultVersion: r.result_version,
    outdated: r.status === 'open' && latestHash(r.artifact_kind, r.artifact_id) !== r.base_hash,
  }));
  const counts = { open: 0, approved: 0, rejected: 0, withdrawn: 0 };
  for (const r of requests) counts[r.status]++;
  return { reqId, requests, counts };
}
