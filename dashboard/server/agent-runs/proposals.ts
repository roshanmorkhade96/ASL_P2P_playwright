// Agent proposals: the decisions a dashboard-started generator or healer run hands to people instead of asking in a
// chat nobody watches (Gate 2's automation plan, Gate 4's fixes, changed existing locators, marking cases Automated).
//
// The agent writes them to .dashboard/agent-runs/<agent_run_id>/proposals.json, the only file outside tests/ and src/
// it may write. When the run ends, the dashboard reads that file and checks every entry; anything that does not follow
// the rules is kept as "invalid", with the reason, so it can be investigated. A person then decides each one:
//   automation_plan  approve (step 2 may build it), reject, or request changes (both go into the plan's review history)
//   edit             approve = the dashboard applies exactly that replacement; the file then goes through Code Changes &
//                    Review (quality run, approve, stage) like any other change. Or reject.
//   case_status      approve = the dashboard sets the case to Automated with "Automated in". Or reject.
// Nothing is applied without a person's decision on exactly what they saw (its content hash).
import fs from 'node:fs';
import path from 'node:path';
import type { AgentProposalInfo } from '../../shared/types.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import {
  appendReview,
  findCaseBlock,
  planRel,
  readIfExists,
  repoFile,
  setCaseFields,
  sha256,
  writeAtomic,
} from '../lifecycle/files.ts';
import { text } from '../lifecycle/reviews.ts';
import { caseSettled, ingestCases } from '../lifecycle/sync.ts';
import { codePath } from '../repo/git-index.ts';
import type { Phase } from './commands.ts';

export type { Phase };
export const RUN_ID = /^ar-[0-9a-f-]{36}$/;

/** The folder of one run's exchange files, relative to the repository root. */
export function runDir(agentRunId: string): string {
  if (!RUN_ID.test(agentRunId)) throw new Error('invalid agent run ID');
  return `.dashboard/agent-runs/${agentRunId}`;
}
export const proposalsRel = (agentRunId: string) => `${runDir(agentRunId)}/proposals.json`;
export const approvedPlanRel = (agentRunId: string) => `${runDir(agentRunId)}/approved-plan.md`;

/** Create the run's proposals file (empty), and for a build the approved plan it builds. */
export function prepareRunFiles(root: string, agentRunId: string, approvedPlan: string | null): void {
  fs.mkdirSync(path.join(root, runDir(agentRunId)), { recursive: true });
  fs.writeFileSync(path.join(root, proposalsRel(agentRunId)), '{\n  "proposals": []\n}\n');
  if (approvedPlan !== null) fs.writeFileSync(path.join(root, approvedPlanRel(agentRunId)), approvedPlan);
}

const CATEGORIES = new Set(['locator', 'test-logic', 'expected-value', 'app-defect', 'fixme', 'fail', 'plan']);
const CASE_ID = /^[A-Z][A-Z0-9]{1,9}-\d{2,}$/;
const MAX_PROPOSALS = 60;
const LOCATOR_LINE = /getBy[A-Z]\w*\(|\.locator\(|\.filter\(|\.nth\(|\.first\(\)|\.last\(\)/;

/** The text as it would appear in a file with these line ends (agents write LF; a Windows checkout may be CRLF). */
const withEol = (fileText: string, s: string) =>
  fileText.includes('\r\n') && !s.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s;
const occurrences = (hay: string, needle: string) => (needle ? hay.split(needle).length - 1 : 0);

/** Why an edit cannot be applied to the file as it is now, or null. */
function editProblem(root: string, file: string, oldText: string): string | null {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) return `${file} does not exist`;
  const now = fs.readFileSync(abs, 'utf8');
  const n = occurrences(now, withEol(now, oldText));
  if (n === 0) return `the text to replace is no longer in ${file}`;
  if (n > 1) return `the text to replace occurs ${n} times in ${file}; it must occur exactly once`;
  return null;
}

/** Old locator lines an edit removes or changes (the change the locator gate asks a person about). */
const changedLocators = (file: string, oldText: string, newText: string) => {
  if (!file.startsWith('src/pages/')) return [];
  const kept = new Set(newText.split(/\r?\n/).map((l) => l.trim()));
  return oldText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => LOCATOR_LINE.test(l) && !kept.has(l));
};

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null);
const strList = (v: unknown, re?: RegExp): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string' && (!re || re.test(x)))
        .slice(0, 50)
        .map((x) => x.slice(0, 300))
    : [];

interface Checked {
  kind: 'automation_plan' | 'edit' | 'case_status';
  title: string;
  category: string | null;
  reason: string | null;
  evidence: string | null;
  body: string | null;
  file: string | null;
  oldText: string | null;
  newText: string | null;
  caseId: string | null;
  caseIds: string[];
  affects: string[];
  problem: string | null;
}

const hashOf = (c: Pick<Checked, 'kind' | 'title' | 'body' | 'file' | 'oldText' | 'newText' | 'caseId'>) =>
  sha256(JSON.stringify([c.kind, c.title, c.body, c.file, c.oldText, c.newText, c.caseId]));

/** Check one entry the agent wrote. Never throws: a problem makes it invalid. */
function check(
  db: Db,
  root: string,
  reqId: string,
  phase: Phase,
  raw: unknown,
  seen: { plan: boolean; cases: Set<string> },
): Checked {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const kind = o.kind === 'automation_plan' || o.kind === 'edit' || o.kind === 'case_status' ? o.kind : null;
  const c: Checked = {
    kind: kind ?? 'edit',
    title: str(o.title, 200) ?? (kind === 'automation_plan' ? 'Automation plan' : 'Proposal'),
    category: str(o.category, 40),
    reason: str(o.reason, 4000),
    evidence: str(o.evidence, 4000),
    body: null,
    file: null,
    oldText: null,
    newText: null,
    caseId: null,
    caseIds: strList(o.caseIds, CASE_ID),
    affects: strList(o.affects),
    problem: null,
  };
  const fail = (problem: string) => ({ ...c, problem });
  if (!kind) return fail(`unknown kind ${JSON.stringify(o.kind ?? null)}: use automation_plan, edit or case_status`);

  if (kind === 'automation_plan') {
    c.body = typeof o.body === 'string' ? o.body.slice(0, 200_000) : null;
    if (phase !== 'plan') return fail('an automation plan is proposed only in step 1 (plan) of /automate-requirement');
    if (!c.body?.trim()) return fail('the plan has no body');
    if (seen.plan) return fail('only one automation plan per run');
    seen.plan = true;
    return c;
  }

  if (kind === 'edit') {
    if (phase === 'plan') return fail('step 1 proposes the plan only: no edits');
    c.oldText = typeof o.oldText === 'string' ? o.oldText.slice(0, 50_000) : null;
    c.newText = typeof o.newText === 'string' ? o.newText.slice(0, 50_000) : null;
    try {
      c.file = codePath(o.file);
    } catch {
      c.file = str(o.file, 300);
      return fail('the file must be a code file under tests/ or src/');
    }
    if (c.category && !CATEGORIES.has(c.category))
      return fail(`unknown category ${c.category}: use ${[...CATEGORIES].join(', ')}`);
    if (!c.oldText) return fail('oldText is required: the exact text to replace');
    if (c.newText === null) return fail('newText is required');
    if (c.oldText === c.newText) return fail('oldText and newText are the same');
    const problem = editProblem(root, c.file, c.oldText);
    return problem ? fail(problem) : c;
  }

  // case_status
  c.caseId = typeof o.caseId === 'string' && CASE_ID.test(o.caseId) ? o.caseId : null;
  c.title = str(o.title, 200) ?? `Mark ${c.caseId ?? 'case'} Automated`;
  if (phase !== 'build') return fail('cases are marked Automated only by step 2 (build) of /automate-requirement');
  if (!c.caseId) return fail('caseId must be a case ID such as AUTH-01');
  c.caseIds = [c.caseId];
  try {
    c.file = codePath(o.file);
  } catch {
    c.file = str(o.file, 300);
    return fail('file must be the spec under tests/ that automates the case');
  }
  if (seen.cases.has(c.caseId)) return fail(`${c.caseId} is proposed twice`);
  seen.cases.add(c.caseId);
  const problem = caseStatusProblem(db, root, reqId, c.caseId, c.file);
  return problem ? fail(problem) : c;
}

function caseStatusProblem(db: Db, root: string, reqId: string, caseId: string, spec: string): string | null {
  const kase = ingestCases(db, root, reqId, new Date().toISOString()).find((x) => x.id === caseId);
  if (!kase) return `${caseId} is not a case of ${reqId}`;
  if (kase.status !== 'Approved' || !caseSettled(kase))
    return `${caseId} is ${kase.status ?? 'without a status'}${kase.changedAfterApproval ? ' and changed after approval' : ''}: only an approved, unchanged case becomes Automated`;
  if (!spec.startsWith('tests/') || !spec.endsWith('.spec.ts')) return 'file must be a spec under tests/';
  const abs = path.join(root, spec);
  if (!fs.existsSync(abs)) return `${spec} does not exist`;
  const id = caseId.replace(/-/g, '\\-');
  if (!new RegExp(`['"\`]${id}\\b`).test(fs.readFileSync(abs, 'utf8')))
    return `no test title in ${spec} starts with ${caseId}`;
  return null;
}

/**
 * Read and record the proposals a run wrote. Returns the counts. A missing or unreadable file is recorded as one invalid
 * proposal only when the file exists but is not valid JSON (an untouched file means "no proposals").
 */
export function ingestProposals(
  db: Db,
  root: string,
  run: { agentRunId: string; reqId: string; phase: Phase },
): { written: number; pending: number; invalid: number; plan: boolean } {
  const file = path.join(root, proposalsRel(run.agentRunId));
  const raw = readIfExists(file);
  const at = new Date().toISOString();
  let entries: unknown[] = [];
  let fileProblem: string | null = null;
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const list = Array.isArray(parsed) ? parsed : (parsed as { proposals?: unknown } | null)?.proposals;
      if (Array.isArray(list)) entries = list;
      else fileProblem = 'the file must hold {"proposals": [...]}';
    } catch (err) {
      fileProblem = `the file is not valid JSON (${(err as Error).message.slice(0, 200)})`;
    }
  }
  const ins = db.prepare(
    `INSERT INTO agent_proposal (agent_run_id, req_id, seq, kind, title, category, reason, evidence, body, file_path,
       old_text, new_text, case_id, case_ids_json, affects_json, content_hash, status, status_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const out = { written: 0, pending: 0, invalid: 0, plan: false };
  const seen = { plan: false, cases: new Set<string>() };
  const checked: Checked[] = fileProblem
    ? [
        {
          kind: 'edit',
          title: 'Unreadable proposals file',
          category: null,
          reason: null,
          evidence: null,
          body: raw ? raw.slice(0, 20_000) : null,
          file: null,
          oldText: null,
          newText: null,
          caseId: null,
          caseIds: [],
          affects: [],
          problem: fileProblem,
        },
      ]
    : entries.slice(0, MAX_PROPOSALS).map((e) => check(db, root, run.reqId, run.phase, e, seen));
  if (entries.length > MAX_PROPOSALS) {
    out.invalid += entries.length - MAX_PROPOSALS;
  }
  checked.forEach((c, i) => {
    ins.run(
      run.agentRunId,
      run.reqId,
      i + 1,
      c.kind,
      c.title,
      c.category,
      c.reason,
      c.evidence,
      c.body,
      c.file,
      c.oldText,
      c.newText,
      c.caseId,
      JSON.stringify(c.caseIds),
      JSON.stringify(c.affects),
      hashOf(c),
      c.problem ? 'invalid' : 'pending',
      c.problem,
      at,
    );
    out.written++;
    if (c.problem) out.invalid++;
    else {
      out.pending++;
      if (c.kind === 'automation_plan') out.plan = true;
    }
  });
  return out;
}

// --- reading ---------------------------------------------------------------------------------------------------------

interface Row {
  proposal_id: number;
  agent_run_id: string;
  req_id: string;
  seq: number;
  kind: AgentProposalInfo['kind'];
  title: string;
  category: string | null;
  reason: string | null;
  evidence: string | null;
  body: string | null;
  file_path: string | null;
  old_text: string | null;
  new_text: string | null;
  case_id: string | null;
  case_ids_json: string | null;
  affects_json: string | null;
  content_hash: string;
  status: AgentProposalInfo['status'];
  status_reason: string | null;
  created_at: string;
  decided_at: string | null;
  decision_comment: string | null;
  decided_by_name: string | null;
  command: string;
}

const list = (v: string | null): string[] => {
  try {
    const x = JSON.parse(v ?? '[]') as unknown;
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
};

function toInfo(root: string, r: Row): AgentProposalInfo {
  const problem =
    r.status === 'pending' && r.kind === 'edit' && r.file_path && r.old_text
      ? editProblem(root, r.file_path, r.old_text)
      : null;
  return {
    proposalId: r.proposal_id,
    agentRunId: r.agent_run_id,
    reqId: r.req_id,
    command: r.command,
    seq: r.seq,
    kind: r.kind,
    title: r.title,
    category: r.category,
    reason: r.reason,
    evidence: r.evidence,
    body: r.body,
    filePath: r.file_path,
    oldText: r.old_text,
    newText: r.new_text,
    caseId: r.case_id,
    caseIds: list(r.case_ids_json),
    affects: list(r.affects_json),
    changedLocators:
      r.kind === 'edit' && r.file_path && r.old_text && r.new_text !== null
        ? changedLocators(r.file_path, r.old_text, r.new_text)
        : [],
    contentHash: r.content_hash,
    status: r.status,
    statusReason: r.status_reason,
    createdAt: r.created_at,
    decidedBy: r.decided_by_name,
    decidedAt: r.decided_at,
    comment: r.decision_comment,
    problem,
  };
}

const SELECT = `SELECT p.*, u.display_name AS decided_by_name, ar.command FROM agent_proposal p
  JOIN agent_run ar ON ar.agent_run_id = p.agent_run_id LEFT JOIN app_user u ON u.user_id = p.decided_by`;

export function listProposals(
  db: Db,
  root: string,
  f: { reqId?: string; agentRunId?: string; status?: string; limit?: number },
): AgentProposalInfo[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, v: string | undefined) => {
    if (!v) return;
    where.push(clause);
    args.push(v);
  };
  add('p.req_id = ?', f.reqId);
  add('p.agent_run_id = ?', f.agentRunId);
  add('p.status = ?', f.status);
  const rows = db
    .prepare(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.proposal_id DESC LIMIT ?`)
    .all(...args, f.limit ?? 200) as unknown as Row[];
  return rows.map((r) => toInfo(root, r));
}

export function proposalInfo(db: Db, root: string, id: number): AgentProposalInfo | null {
  const r = db.prepare(`${SELECT} WHERE p.proposal_id = ?`).get(id) as unknown as Row | undefined;
  return r ? toInfo(root, r) : null;
}

/** The approved automation plan a build step builds (its Markdown), or null. */
export function planBody(db: Db, proposalId: number): string | null {
  const r = db
    .prepare(
      "SELECT body FROM agent_proposal WHERE proposal_id = ? AND kind = 'automation_plan' AND status = 'approved'",
    )
    .get(proposalId) as { body: string | null } | undefined;
  return r?.body ?? null;
}

// --- deciding --------------------------------------------------------------------------------------------------------

type Decision = 'approve' | 'reject' | 'request_changes';
const LABEL: Record<Decision, string> = {
  approve: 'approved',
  reject: 'rejected',
  request_changes: 'requested changes on',
};

/** Set (or add after Status) the case's "Automated in" line. */
function setAutomatedIn(text: string, caseId: string, spec: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const ref = findCaseBlock(text, caseId);
  if (!ref) throw new HttpError(409, `case ${caseId} is no longer in its file`);
  const block = lines.slice(ref.start, ref.end);
  const ai = block.findIndex((l) => /^\s*-\s*\*\*Automated in:\*\*/.test(l));
  if (ai >= 0) lines[ref.start + ai] = `- **Automated in:** ${spec}`;
  else {
    const si = block.findIndex((l) => /^\s*-\s*\*\*Status:\*\*/.test(l));
    lines.splice(ref.start + (si >= 0 ? si : 0) + 1, 0, `- **Automated in:** ${spec}`);
  }
  return lines.join(eol);
}

export function decideProposal(
  db: Db,
  root: string,
  user: SessionUser,
  id: number,
  body: { decision?: unknown; comment?: unknown; contentHash?: unknown },
): AgentProposalInfo {
  const decision = body.decision as Decision;
  if (!(decision in LABEL)) throw new HttpError(400, 'decision must be approve, reject or request_changes');
  const p = proposalInfo(db, root, id);
  if (!p) throw new HttpError(404, 'proposal not found');
  const comment = text(body.comment, 'comment', 4000, decision !== 'approve');
  if (p.status !== 'pending') throw new HttpError(409, `This proposal is already ${p.status.replace('_', ' ')}.`);
  if (body.contentHash !== p.contentHash)
    throw new HttpError(409, 'The proposal you reviewed is not the one recorded. Reload and review it again.');
  const req = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(p.reqId) as { state: string };
  if (req.state !== 'active') throw new HttpError(409, `${p.reqId} is ${req.state}`);
  if (decision === 'request_changes' && p.kind !== 'automation_plan')
    throw new HttpError(400, 'request changes applies to an automation plan; reject a fix or edit with a note instead');

  const at = new Date().toISOString();
  // Apply first (edits and case status); if recording fails, the file is put back.
  let written: { abs: string; before: string } | null = null;
  let appliedHash: string | null = null;
  if (decision === 'approve' && p.kind === 'edit') {
    const problem = editProblem(root, p.filePath!, p.oldText!);
    if (problem)
      throw new HttpError(409, `It can no longer be applied: ${problem}. Reject it, or run the agent again.`);
    const abs = path.join(root, codePath(p.filePath));
    const before = fs.readFileSync(abs, 'utf8');
    const after = before.replace(withEol(before, p.oldText!), () => withEol(before, p.newText!));
    writeAtomic(abs, after);
    written = { abs, before };
    appliedHash = sha256(after);
  }
  if (decision === 'approve' && p.kind === 'case_status') {
    const problem = caseStatusProblem(db, root, p.reqId, p.caseId!, p.filePath!);
    if (problem) throw new HttpError(409, `It can no longer be applied: ${problem}.`);
    const kase = ingestCases(db, root, p.reqId, at).find((x) => x.id === p.caseId)!;
    const abs = repoFile(root, kase.file);
    const before = fs.readFileSync(abs, 'utf8');
    const after = setAutomatedIn(setCaseFields(before, p.caseId!, 'Automated', null), p.caseId!, p.filePath!);
    writeAtomic(abs, after);
    written = { abs, before };
    appliedHash = sha256(after);
  }

  const planFile = p.kind === 'automation_plan' ? repoFile(root, planRel(p.reqId)) : null;
  const oldPlan = planFile ? readIfExists(planFile) : null;
  const status =
    decision === 'approve'
      ? p.kind === 'automation_plan'
        ? 'approved'
        : 'applied'
      : decision === 'reject'
        ? 'rejected'
        : 'changes_requested';
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE agent_proposal SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ?, applied_hash = ?
       WHERE proposal_id = ? AND status = 'pending'`,
    ).run(status, user.userId, at, comment, appliedHash, id);
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, workflow_id, subject, new_state, detail, actor_user_id, reason)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?)`,
    ).run(
      at,
      `agents.proposal.${decision}`,
      user.displayName,
      p.reqId,
      `proposal #${id}`,
      status,
      `${p.kind}: ${p.title}${p.filePath ? ` · ${p.filePath}` : ''} · from ${p.command} run ${p.agentRunId}${appliedHash ? ` · file sha256 ${appliedHash.slice(0, 12)}` : ''}`,
      user.userId,
      comment,
    );
    // The automation plan's decisions go into the test plan's review history, where the next run reads the notes.
    if (planFile && oldPlan !== null)
      writeAtomic(
        planFile,
        appendReview(
          oldPlan,
          `${at.slice(0, 10)} — ${user.displayName} ${LABEL[decision]} the automation plan (agent proposal #${id})${comment ? `: ${comment}` : ''}`,
        ),
      );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    try {
      if (written) writeAtomic(written.abs, written.before);
      if (planFile && oldPlan !== null) writeAtomic(planFile, oldPlan);
    } catch {
      // best effort
    }
    throw err;
  }
  return proposalInfo(db, root, id)!;
}
