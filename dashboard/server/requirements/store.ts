// Requirement Studio storage. A requirement is created by a signed-in Test Lead from a file, pasted text or a Jira
// issue; its ID (REQ-<year>-<nnn>) is the workflow ID that later artifacts link to. Each upload is a version; earlier
// versions and their original files are kept. Every change writes an audit record in the same transaction.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PersonRef,
  RequirementAuditEntry,
  RequirementDetail,
  RequirementState,
  RequirementSummary,
  RequirementVersionInfo,
  RequirementVersionText,
  UserRole,
} from '../../shared/types.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { JIRA_KEY } from '../external/jira.ts';
import { HttpError } from '../http.ts';
import { createStages, currentStage, labelOf, STAGES, stagesOf, type StageRow } from '../lifecycle/stages.ts';
import { checkFileName, DOC_TYPES, extractText, MAX_UPLOAD_BYTES, type DocExt } from './extract.ts';

export const REQ_ID = /^REQ-\d{4}-\d{3,6}$/;

/** Where original documents are kept: <repo>/.dashboard/requirements/<REQ-ID>/. Not served except by download. */
export const docsDir = (root: string) => path.join(root, '.dashboard', 'requirements');

export type Source =
  | { kind: 'file'; name: string; contentBase64: string }
  | { kind: 'text'; text: string }
  | { kind: 'jira'; key: string };

export interface RequirementInput {
  title?: unknown;
  project?: unknown;
  feature?: unknown;
  jiraKey?: unknown;
  appUrl?: unknown;
  testLeadUserId?: unknown;
}

export interface StoreDeps {
  db: Db;
  root: string;
  /** Reads one Jira issue's text; absent or throwing = Jira source refused with that message. */
  jiraText?: (key: string) => Promise<{ key: string; text: string }>;
  /** Called after every committed change (live updates). */
  notify?: (reqId: string, kind: string) => void;
}

// --- validation ------------------------------------------------------------------------------------------------------
function str(v: unknown, what: string, max: number, required: boolean): string | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `${what} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new HttpError(400, `${what} must be text`);
  const s = v.trim().replace(/\s+/g, ' ');
  if (!s && required) throw new HttpError(400, `${what} is required`);
  if (s.length > max) throw new HttpError(400, `${what} must be at most ${max} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(s)) throw new HttpError(400, `${what} contains control characters`);
  return s || null;
}

const reason = (v: unknown, required = true) => str(v, 'reason', 500, required);

function jiraKeyOf(v: unknown): string | null {
  const s = str(v, 'Jira key', 20, false)?.toUpperCase() ?? null;
  if (s && !JIRA_KEY.test(s)) throw new HttpError(400, 'the Jira key must look like ABC-123');
  return s;
}

/**
 * The build a requirement is tested against: an http(s) URL without user name or password (it is passed to agent and
 * test processes as BASE_URL and shown in the UI, so it must never carry credentials). Empty = .env's BASE_URL.
 */
export function appUrlOf(v: unknown): string | null {
  const s = str(v, 'Application URL', 300, false);
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new HttpError(400, 'the Application URL must be a full address such as https://p2p.example.com');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'the Application URL must start with http:// or https://');
  if (u.username || u.password) throw new HttpError(400, 'the Application URL must not contain a user name or password');
  if (/\s/.test(s)) throw new HttpError(400, 'the Application URL must not contain spaces');
  return s.replace(/\/+$/, '');
}

/** The requirement's Application URL, or null (unknown requirement or none set: the process keeps .env's BASE_URL). */
export function appUrlFor(db: Db, reqId: string | null | undefined): string | null {
  if (!reqId) return null;
  const r = db.prepare('SELECT app_url FROM requirement WHERE req_id = ?').get(reqId) as { app_url: string | null } | undefined;
  return r?.app_url ?? null;
}

function testLeadOf(db: Db, v: unknown, fallback: SessionUser): number | null {
  if (v === undefined || v === null || v === '') return fallback.role === 'test_lead' ? fallback.userId : null;
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new HttpError(400, 'testLeadUserId must be a user ID');
  const row = db.prepare('SELECT role, disabled_at FROM app_user WHERE user_id = ?').get(v) as
    | { role: string; disabled_at: string | null }
    | undefined;
  if (!row || row.disabled_at || row.role !== 'test_lead')
    throw new HttpError(400, 'the assigned Test Lead must be an active account with the Test Lead role');
  return v;
}

interface Doc {
  sourceKind: Source['kind'];
  docName: string;
  ext: DocExt;
  bytes: Uint8Array;
  text: string;
  note: string | null;
  jiraKey: string | null;
}

async function readSource(deps: StoreDeps, source: unknown): Promise<Doc> {
  const s = source as Partial<Record<string, unknown>> | null;
  if (!s || typeof s !== 'object') throw new HttpError(400, 'source is required');
  if (s.kind === 'file') {
    const { name, ext } = checkFileName(s.name);
    if (typeof s.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s.contentBase64))
      throw new HttpError(400, 'contentBase64 must be base64');
    if (s.contentBase64.length > Math.ceil(MAX_UPLOAD_BYTES / 3) * 4) throw new HttpError(413, 'the file is larger than 10 MB');
    const bytes = new Uint8Array(Buffer.from(s.contentBase64, 'base64'));
    const { text, note } = await extractText(bytes, ext);
    return { sourceKind: 'file', docName: name, ext, bytes, text, note, jiraKey: null };
  }
  if (s.kind === 'text') {
    if (typeof s.text !== 'string') throw new HttpError(400, 'text is required');
    const bytes = new Uint8Array(Buffer.from(s.text, 'utf8'));
    const { text, note } = await extractText(bytes, 'txt');
    return { sourceKind: 'text', docName: 'pasted-text.txt', ext: 'txt', bytes, text, note, jiraKey: null };
  }
  if (s.kind === 'jira') {
    const key = jiraKeyOf(s.key);
    if (!key) throw new HttpError(400, 'a Jira key is required');
    if (!deps.jiraText) throw new HttpError(409, 'Jira is not available');
    let issue: { key: string; text: string };
    try {
      issue = await deps.jiraText(key);
    } catch (err) {
      throw new HttpError(502, (err as Error).message.slice(0, 300));
    }
    const bytes = new Uint8Array(Buffer.from(issue.text, 'utf8'));
    return { sourceKind: 'jira', docName: `${issue.key}.txt`, ext: 'txt', bytes, text: issue.text.trim(), note: null, jiraKey: issue.key };
  }
  throw new HttpError(400, 'source.kind must be file, text or jira');
}

// --- writes ----------------------------------------------------------------------------------------------------------
function audit(
  db: Db,
  user: SessionUser,
  e: { action: string; reqId: string; prev?: string | null; next?: string | null; detail?: string | null; reason?: string | null },
) {
  db.prepare(
    `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, prev_state, new_state, detail, actor_user_id, reason)
     VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    new Date().toISOString(),
    e.action,
    user.displayName,
    e.reqId,
    e.reqId,
    e.prev ?? null,
    e.next ?? null,
    e.detail ?? null,
    user.userId,
    e.reason ?? null,
  );
}

function nextReqId(db: Db, year: number): string {
  const prefix = `REQ-${year}-`;
  const rows = db.prepare('SELECT req_id FROM requirement WHERE req_id LIKE ?').all(`${prefix}%`) as { req_id: string }[];
  const max = rows.reduce((m, r) => Math.max(m, Number(r.req_id.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

function refuseDuplicate(db: Db, sha: string) {
  const dup = db.prepare('SELECT req_id, version FROM requirement_version WHERE sha256 = ?').get(sha) as
    | { req_id: string; version: number }
    | undefined;
  if (dup) throw new HttpError(409, `This document is already ${dup.req_id} version ${dup.version}.`);
}

/** Run `fn` in a transaction; files it wrote are removed if the transaction fails. */
function inTransaction<T>(db: Db, written: string[], fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    for (const f of written) fs.rmSync(f, { force: true });
    throw err;
  }
}

function storeOriginal(root: string, reqId: string, version: number, doc: Doc, sha: string, written: string[]): string {
  const rel = `${reqId}/v${version}-${sha.slice(0, 12)}.${doc.ext}`;
  const full = path.join(docsDir(root), rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, doc.bytes, { flag: 'wx' });
  written.push(full);
  return rel;
}

function insertVersion(db: Db, reqId: string, version: number, doc: Doc, sha: string, rel: string, user: SessionUser, at: string, changeNote: string | null) {
  db.prepare(
    `INSERT INTO requirement_version (req_id, version, source_kind, doc_name, media_type, byte_size, sha256, stored_path, text, text_note, change_note, uploaded_by, uploaded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(reqId, version, doc.sourceKind, doc.docName, DOC_TYPES[doc.ext], doc.bytes.length, sha, rel, doc.text, doc.note, changeNote, user.userId, at);
}

const sha256 = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

export async function createRequirement(
  deps: StoreDeps,
  user: SessionUser,
  body: RequirementInput & { source?: unknown },
): Promise<RequirementDetail> {
  const { db } = deps;
  const title = str(body.title, 'title', 200, true)!;
  const project = str(body.project, 'project', 80, false) ?? 'ASL P2P';
  const feature = str(body.feature, 'feature', 80, false);
  let jiraKey = jiraKeyOf(body.jiraKey);
  const appUrl = appUrlOf(body.appUrl);
  const testLead = testLeadOf(db, body.testLeadUserId, user);
  const doc = await readSource(deps, body.source);
  if (!doc.text) throw new HttpError(422, doc.note ?? 'No text found in the document.');
  jiraKey ??= doc.jiraKey;
  const sha = sha256(doc.bytes);
  const written: string[] = [];
  const reqId = inTransaction(db, written, () => {
    refuseDuplicate(db, sha);
    const at = new Date().toISOString();
    const id = nextReqId(db, new Date(at).getUTCFullYear());
    db.prepare(
      `INSERT INTO requirement (req_id, title, project, feature, jira_key, app_url, test_lead_user_id, created_by, created_at, updated_at, current_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(id, title, project, feature, jiraKey, appUrl, testLead, user.userId, at, at);
    insertVersion(db, id, 1, doc, sha, storeOriginal(deps.root, id, 1, doc, sha, written), user, at, null);
    createStages(db, id, user.displayName, at);
    audit(db, user, {
      action: 'requirement.create',
      reqId: id,
      next: 'v1',
      detail: `${doc.docName} (${doc.sourceKind}, ${doc.bytes.length} bytes, sha256 ${sha.slice(0, 12)})${appUrl ? ` · Application URL ${appUrl}` : ''}`,
    });
    return id;
  });
  deps.notify?.(reqId, 'created');
  return requirementDetail(db, reqId)!;
}

/** Once a stage after analysis has started, the requirement can no longer be replaced by a plain new upload. */
const LOCKED_AFTER = STAGES.findIndex((s) => s.key === 'analysis') + 1;

export async function addVersion(
  deps: StoreDeps,
  user: SessionUser,
  reqId: string,
  body: { source?: unknown; changeNote?: unknown },
): Promise<RequirementDetail> {
  const { db } = deps;
  const note = str(body.changeNote, 'change note', 500, true);
  const req = db.prepare('SELECT state, current_version FROM requirement WHERE req_id = ?').get(reqId) as
    | { state: RequirementState; current_version: number }
    | undefined;
  if (!req) throw new HttpError(404, `requirement ${reqId} not found`);
  if (req.state !== 'active') throw new HttpError(409, `${reqId} is ${req.state}`);
  const started = stagesOf(db, reqId).find(
    (s) => s.ordinal > LOCKED_AFTER && s.status !== 'pending',
  );
  if (started)
    throw new HttpError(409, `"${labelOf(started.stage_key)}" has started; a changed requirement now needs a change request.`);
  const doc = await readSource(deps, body.source);
  if (!doc.text) throw new HttpError(422, doc.note ?? 'No text found in the document.');
  const sha = sha256(doc.bytes);
  const written: string[] = [];
  const version = inTransaction(db, written, () => {
    refuseDuplicate(db, sha);
    const cur = (db.prepare('SELECT current_version AS v FROM requirement WHERE req_id = ?').get(reqId) as { v: number }).v;
    const v = cur + 1;
    const at = new Date().toISOString();
    insertVersion(db, reqId, v, doc, sha, storeOriginal(deps.root, reqId, v, doc, sha, written), user, at, note);
    db.prepare('UPDATE requirement SET current_version = ?, updated_at = ? WHERE req_id = ?').run(v, at, reqId);
    db.prepare(
      `UPDATE lifecycle_stage SET owner = ?, note = ?, completed_at = ?, updated_at = ? WHERE req_id = ? AND stage_key = 'upload'`,
    ).run(user.displayName, `Version ${v} uploaded`, at, at, reqId);
    // A new version must be analysed again.
    db.prepare(
      `UPDATE lifecycle_stage SET status = 'pending', started_at = NULL, completed_at = NULL, note = ?, updated_at = ?
       WHERE req_id = ? AND stage_key = 'analysis'`,
    ).run(`Version ${v} needs analysis`, at, reqId);
    audit(db, user, {
      action: 'requirement.version',
      reqId,
      prev: `v${cur}`,
      next: `v${v}`,
      detail: `${doc.docName} (${doc.sourceKind}, ${doc.bytes.length} bytes, sha256 ${sha.slice(0, 12)})`,
      reason: note,
    });
    return v;
  });
  deps.notify?.(reqId, `version-${version}`);
  return requirementDetail(db, reqId)!;
}

export function editRequirement(deps: StoreDeps, user: SessionUser, reqId: string, body: RequirementInput & { reason?: unknown }) {
  const { db } = deps;
  const why = reason(body.reason);
  const row = db.prepare('SELECT * FROM requirement WHERE req_id = ?').get(reqId) as Record<string, unknown> | undefined;
  if (!row) throw new HttpError(404, `requirement ${reqId} not found`);
  if (row.state === 'cancelled') throw new HttpError(409, `${reqId} is cancelled`);
  const next: Record<string, unknown> = {};
  if (body.title !== undefined) next.title = str(body.title, 'title', 200, true);
  if (body.project !== undefined) next.project = str(body.project, 'project', 80, true);
  if (body.feature !== undefined) next.feature = str(body.feature, 'feature', 80, false);
  if (body.jiraKey !== undefined) next.jira_key = jiraKeyOf(body.jiraKey);
  if (body.appUrl !== undefined) next.app_url = appUrlOf(body.appUrl);
  if (body.testLeadUserId !== undefined)
    next.test_lead_user_id = body.testLeadUserId === null ? null : testLeadOf(db, body.testLeadUserId, user);
  const changed = Object.keys(next).filter((k) => next[k] !== row[k]);
  if (!changed.length) throw new HttpError(400, 'nothing changed');
  inTransaction(db, [], () => {
    const at = new Date().toISOString();
    db.prepare(`UPDATE requirement SET ${changed.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE req_id = ?`).run(
      ...changed.map((k) => next[k] as string | number | null),
      at,
      reqId,
    );
    audit(db, user, {
      action: 'requirement.edit',
      reqId,
      prev: JSON.stringify(Object.fromEntries(changed.map((k) => [k, row[k]]))),
      next: JSON.stringify(Object.fromEntries(changed.map((k) => [k, next[k]]))),
      reason: why,
    });
  });
  deps.notify?.(reqId, 'edited');
  return requirementDetail(db, reqId)!;
}

const STATE_MOVES: Record<string, { from: RequirementState[]; to: RequirementState }> = {
  pause: { from: ['active'], to: 'paused' },
  resume: { from: ['paused'], to: 'active' },
  cancel: { from: ['active', 'paused'], to: 'cancelled' },
};

/** Pause, resume or cancel. Cancelling keeps every version, file and record; it only stops further work. */
export function changeState(deps: StoreDeps, user: SessionUser, reqId: string, body: { action?: unknown; reason?: unknown }) {
  const { db } = deps;
  const move = typeof body.action === 'string' ? STATE_MOVES[body.action] : undefined;
  if (!move) throw new HttpError(400, 'action must be pause, resume or cancel');
  const why = reason(body.reason);
  inTransaction(db, [], () => {
    const row = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(reqId) as { state: RequirementState } | undefined;
    if (!row) throw new HttpError(404, `requirement ${reqId} not found`);
    if (!move.from.includes(row.state)) throw new HttpError(409, `${reqId} is ${row.state}; it cannot ${String(body.action)}`);
    db.prepare('UPDATE requirement SET state = ?, updated_at = ? WHERE req_id = ?').run(move.to, new Date().toISOString(), reqId);
    audit(db, user, { action: `requirement.${String(body.action)}`, reqId, prev: row.state, next: move.to, reason: why });
  });
  deps.notify?.(reqId, String(body.action));
  return requirementDetail(db, reqId)!;
}

// --- reads -----------------------------------------------------------------------------------------------------------
interface ReqRow {
  req_id: string;
  title: string;
  project: string;
  feature: string | null;
  jira_key: string | null;
  app_url: string | null;
  state: RequirementState;
  current_version: number;
  test_lead_user_id: number | null;
  created_by: number;
  created_at: string;
  updated_at: string;
}

function people(db: Db): Map<number, PersonRef> {
  const rows = db.prepare('SELECT user_id, display_name, role FROM app_user').all() as {
    user_id: number;
    display_name: string;
    role: UserRole;
  }[];
  return new Map(rows.map((r) => [r.user_id, { userId: r.user_id, displayName: r.display_name, role: r.role }]));
}

const unknownPerson = (id: number): PersonRef => ({ userId: id, displayName: `user #${id}`, role: 'tester' });

function summarize(db: Db, r: ReqRow, who: Map<number, PersonRef>, stages: StageRow[]): RequirementSummary {
  const cur = currentStage(stages);
  return {
    reqId: r.req_id,
    title: r.title,
    project: r.project,
    feature: r.feature,
    jiraKey: r.jira_key,
    appUrl: r.app_url,
    state: r.state,
    currentVersion: r.current_version,
    testLead: r.test_lead_user_id ? (who.get(r.test_lead_user_id) ?? unknownPerson(r.test_lead_user_id)) : null,
    createdBy: who.get(r.created_by) ?? unknownPerson(r.created_by),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    currentStage: cur ? { key: cur.stage_key, label: labelOf(cur.stage_key), status: cur.status } : null,
    stagesDone: stages.filter((s) => s.status === 'completed' || s.status === 'skipped').length,
    stagesTotal: stages.length,
  };
}

export function listRequirements(db: Db, filters: { q?: string; state?: string } = {}): RequirementSummary[] {
  const rows = db.prepare('SELECT * FROM requirement ORDER BY updated_at DESC').all() as unknown as ReqRow[];
  const who = people(db);
  const q = filters.q?.toLowerCase();
  return rows
    .filter(
      (r) =>
        (!filters.state || r.state === filters.state) &&
        (!q || [r.req_id, r.title, r.feature ?? '', r.jira_key ?? ''].some((v) => v.toLowerCase().includes(q))),
    )
    .map((r) => summarize(db, r, who, stagesOf(db, r.req_id)));
}

export function requirementDetail(db: Db, reqId: string): RequirementDetail | null {
  const r = db.prepare('SELECT * FROM requirement WHERE req_id = ?').get(reqId) as ReqRow | undefined;
  if (!r) return null;
  const who = people(db);
  const stages = stagesOf(db, reqId);
  const versions = (
    db.prepare('SELECT * FROM requirement_version WHERE req_id = ? ORDER BY version DESC').all(reqId) as {
      version: number;
      source_kind: RequirementVersionInfo['sourceKind'];
      doc_name: string;
      media_type: string;
      byte_size: number;
      sha256: string;
      stored_path: string | null;
      text: string;
      text_note: string | null;
      change_note: string | null;
      uploaded_by: number;
      uploaded_at: string;
    }[]
  ).map(
    (v): RequirementVersionInfo => ({
      version: v.version,
      sourceKind: v.source_kind,
      docName: v.doc_name,
      mediaType: v.media_type,
      byteSize: v.byte_size,
      sha256: v.sha256,
      hasOriginal: !!v.stored_path,
      textChars: v.text.length,
      textNote: v.text_note,
      changeNote: v.change_note,
      uploadedBy: who.get(v.uploaded_by) ?? unknownPerson(v.uploaded_by),
      uploadedAt: v.uploaded_at,
    }),
  );
  const activity = (
    db
      .prepare(
        `SELECT audit_id, ts, action, actor, actor_kind, prev_state, new_state, detail, reason
         FROM audit_event WHERE workflow_id = ? ORDER BY audit_id DESC LIMIT 200`,
      )
      .all(reqId) as {
      audit_id: number;
      ts: string;
      action: string;
      actor: string;
      actor_kind: string;
      prev_state: string | null;
      new_state: string | null;
      detail: string | null;
      reason: string | null;
    }[]
  ).map(
    (a): RequirementAuditEntry => ({
      auditId: a.audit_id,
      ts: a.ts,
      action: a.action,
      actor: a.actor,
      actorKind: a.actor_kind,
      prevState: a.prev_state,
      newState: a.new_state,
      detail: a.detail,
      reason: a.reason,
    }),
  );
  const mcpByCommand = (
    db
      .prepare(
        `SELECT w.command, COUNT(ae.event_id) AS n
         FROM agent_event ae JOIN workflow w ON w.workflow_id = ae.workflow_id
         WHERE w.req_id = ? AND ae.tool_name LIKE 'mcp__playwright-test%'
         GROUP BY w.command`,
      )
      .all(reqId) as { command: string; n: number }[]
  ).reduce<Record<string, number>>((acc, r) => {
    acc[r.command] = r.n;
    return acc;
  }, {});
  const mcpCalls = {
    planner: mcpByCommand['/plan-requirement'] ?? 0,
    caseWriter: mcpByCommand['/write-cases'] ?? 0,
    generator: mcpByCommand['/automate-requirement'] ?? 0,
    healer: mcpByCommand['/heal-tests'] ?? 0,
  };
  return {
    ...summarize(db, r, who, stages),
    versions,
    stages: stages.map((s) => ({
      key: s.stage_key,
      ordinal: s.ordinal,
      label: labelOf(s.stage_key),
      status: s.status,
      ownerKind: s.owner_kind as 'human' | 'agent' | 'system',
      owner: s.owner,
      startedAt: s.started_at,
      completedAt: s.completed_at,
      note: s.note,
    })),
    activity,
    mcpCalls,
  };
}

export function versionText(db: Db, reqId: string, version: number): RequirementVersionText | null {
  const v = db
    .prepare('SELECT doc_name, text, text_note FROM requirement_version WHERE req_id = ? AND version = ?')
    .get(reqId, version) as { doc_name: string; text: string; text_note: string | null } | undefined;
  return v ? { reqId, version, docName: v.doc_name, text: v.text, textNote: v.text_note } : null;
}

/** The stored original, checked to be inside the documents folder. */
export function originalFile(db: Db, root: string, reqId: string, version: number) {
  const v = db
    .prepare('SELECT doc_name, media_type, stored_path FROM requirement_version WHERE req_id = ? AND version = ?')
    .get(reqId, version) as { doc_name: string; media_type: string; stored_path: string | null } | undefined;
  if (!v?.stored_path) return null;
  const base = path.resolve(docsDir(root));
  const full = path.resolve(base, v.stored_path);
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full)) return null;
  return { file: full, name: v.doc_name, mediaType: v.media_type };
}
