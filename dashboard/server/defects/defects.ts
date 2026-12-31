// Defect traceability (v2 Phase 9): which defects are known, what they are linked to, and where the chain has gaps.
// A defect is only ever a reference someone wrote down: a tester's manual result or a lead's resolution (Phase 6), or a
// link a person made here from a failure or a case. Jira details come from the cached jira_issue rows (refreshed only by
// the Jira Refresh button); nothing here calls Jira, and nothing creates an issue.
import type {
  DefectInfo,
  DefectLinkTarget,
  DefectSource,
  DefectsView,
  FailureGroup,
  TestCaseSummary,
} from '../../shared/types.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { jiraIssues } from '../external/jira.ts';
import { HttpError } from '../http.ts';
import { CASE_ID } from '../repo/cases.ts';
import { REQ_ID } from '../requirements/store.ts';
import { requirementDocs } from '../trace/sources.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);

export const JIRA_REF = /^[A-Z][A-Z0-9_]{0,9}-\d{1,7}$/;

/** A defect reference: a Jira key, or an http(s) URL. Returns the normalised form, or null when it is neither. */
export function normaliseDefectRef(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (JIRA_REF.test(t.toUpperCase()) && !t.includes('/')) return t.toUpperCase();
  if (t.length > 500) return null;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

interface LinkRow {
  link_id: number;
  target_kind: 'signature' | 'case';
  target_id: string;
  defect_ref: string;
  action: 'link' | 'unlink';
  note: string | null;
  at: string;
  display_name: string;
}

export interface ActiveLink {
  targetKind: 'signature' | 'case';
  targetId: string;
  defectRef: string;
  note: string | null;
  by: string;
  at: string;
}

/** The links in force now: the latest action per (target, defect) is a link. */
export function activeLinks(db: Db): ActiveLink[] {
  const rows = db
    .prepare(
      `SELECT l.*, u.display_name FROM defect_link l JOIN app_user u ON u.user_id = l.user_id ORDER BY l.link_id`,
    )
    .all() as unknown as LinkRow[];
  const last = new Map<string, LinkRow>();
  for (const r of rows) last.set(`${r.target_kind}\u0000${r.target_id}\u0000${r.defect_ref}`, r);
  return [...last.values()]
    .filter((r) => r.action === 'link')
    .map((r) => ({
      targetKind: r.target_kind,
      targetId: r.target_id,
      defectRef: r.defect_ref,
      note: r.note,
      by: r.display_name,
      at: r.at,
    }));
}

/** Defects linked to each failure group: by its signature, or by a case among its tests. */
export function groupDefects(
  groups: FailureGroup[],
  links: ActiveLink[],
): Map<number, { ref: string; via: 'failure' | 'case' }[]> {
  const out = new Map<number, { ref: string; via: 'failure' | 'case' }[]>();
  for (const g of groups) {
    const list: { ref: string; via: 'failure' | 'case' }[] = [];
    for (const l of links) {
      if (l.targetKind === 'signature' && l.targetId === g.fingerprint) list.push({ ref: l.defectRef, via: 'failure' });
      else if (l.targetKind === 'case' && g.tests.some((t) => t.caseId === l.targetId))
        list.push({ ref: l.defectRef, via: 'case' });
    }
    out.set(
      g.signatureId,
      list.filter((x, i) => list.findIndex((y) => y.ref === x.ref) === i),
    );
  }
  return out;
}

/** Record a link (or the removal of one). The target must exist; every record names the signed-in person. */
export function recordDefectLink(
  db: Db,
  user: SessionUser,
  cases: TestCaseSummary[],
  body: Record<string, unknown>,
): { linkId: number; target: DefectLinkTarget; defectRef: string; action: 'link' | 'unlink' } {
  const action =
    body.action === 'unlink' ? 'unlink' : body.action === 'link' || body.action === undefined ? 'link' : null;
  if (!action) throw new HttpError(400, 'action must be link or unlink');
  const ref = normaliseDefectRef(body.defectRef);
  if (!ref) throw new HttpError(400, 'defectRef must be a Jira key (ABC-123) or an http(s) URL');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > 1000) throw new HttpError(400, 'The note must be at most 1000 characters.');

  let target: DefectLinkTarget;
  let targetId: string;
  if (body.targetKind === 'signature') {
    const id = Number(body.signatureId);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'signatureId must be a positive integer');
    const sig = db.prepare('SELECT fingerprint, category FROM failure_signature WHERE signature_id = ?').get(id) as
      { fingerprint: string; category: string } | undefined;
    if (!sig) throw new HttpError(404, 'That failure group no longer exists (results were re-classified); reload.');
    targetId = sig.fingerprint;
    target = { kind: 'signature', signatureId: id, caseId: null };
  } else if (body.targetKind === 'case') {
    const id = typeof body.caseId === 'string' ? body.caseId : '';
    if (!CASE_ID.test(id) || !cases.some((c) => c.id === id))
      throw new HttpError(404, `case ${id || '(none)'} not found`);
    targetId = id;
    target = { kind: 'case', signatureId: null, caseId: id };
  } else throw new HttpError(400, 'targetKind must be signature or case');

  const linked = activeLinks(db).some(
    (l) => l.targetKind === body.targetKind && l.targetId === targetId && l.defectRef === ref,
  );
  if (action === 'link' && linked) throw new HttpError(409, `${ref} is already linked there.`);
  if (action === 'unlink' && !linked) throw new HttpError(409, `${ref} is not linked there.`);

  const at = new Date().toISOString();
  const subject = target.kind === 'case' ? `case:${target.caseId}` : `failure:${target.signatureId}`;
  db.exec('BEGIN IMMEDIATE');
  try {
    const linkId = Number(
      db
        .prepare(
          `INSERT INTO defect_link (target_kind, target_id, defect_ref, action, note, user_id, at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(target.kind, targetId, ref, action, note || null, user.userId, at).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state, actor_user_id, reason, detail)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?, ?)`,
    ).run(
      at,
      action === 'link' ? 'defect.link' : 'defect.unlink',
      user.displayName,
      subject,
      action === 'link' ? 'not linked' : 'linked',
      action === 'link' ? 'linked' : 'not linked',
      user.userId,
      note || null,
      ref,
    );
    db.exec('COMMIT');
    return { linkId, target, defectRef: ref, action };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export interface DefectsDeps {
  db: Db;
  root: string;
  cases: TestCaseSummary[];
  groups: FailureGroup[];
  jiraConnected: boolean;
}

/** Every known defect with what it is linked to, and the gaps in the requirement → defect chain. */
export function defectsView(deps: DefectsDeps, now = new Date()): DefectsView {
  const { db, cases, groups } = deps;
  const byCase = new Map(cases.map((c) => [c.id, c]));
  const issues = jiraIssues(db);
  const links = activeLinks(db);
  const sources = new Map<string, DefectSource[]>();
  const add = (ref: string, src: DefectSource) => sources.set(ref, [...(sources.get(ref) ?? []), src]);

  const sigByFp = new Map(groups.map((g) => [g.fingerprint, g]));
  for (const l of links) {
    if (l.targetKind === 'case')
      add(l.defectRef, { kind: 'case', caseId: l.targetId, failure: null, by: l.by, at: l.at, note: l.note });
    else {
      const g = sigByFp.get(l.targetId);
      add(l.defectRef, {
        kind: 'failure',
        caseId: null,
        failure: g
          ? {
              signatureId: g.signatureId,
              category: g.category,
              message: g.sampleMessage,
              caseIds: [...new Set(g.tests.map((t) => t.caseId).filter((x): x is string => !!x))],
            }
          : null,
        by: l.by,
        at: l.at,
        note: l.note,
      });
    }
  }
  const manual = db
    .prepare(
      `SELECT 'manual-result' AS kind, t.case_id, r.defect_ref, r.submitted_at AS at, u.display_name, r.outcome AS note
         FROM manual_result r JOIN manual_task t ON t.task_id = r.task_id JOIN app_user u ON u.user_id = r.tester_user_id
        WHERE r.defect_ref IS NOT NULL AND TRIM(r.defect_ref) <> ''
       UNION ALL
       SELECT 'manual-resolution', t.case_id, x.defect_ref, x.decided_at, u.display_name, x.reason
         FROM manual_resolution x JOIN manual_task t ON t.task_id = x.task_id JOIN app_user u ON u.user_id = x.decided_by
        WHERE x.defect_ref IS NOT NULL AND TRIM(x.defect_ref) <> ''`,
    )
    .all() as Row[];
  for (const m of manual) {
    const ref = normaliseDefectRef(m.defect_ref) ?? String(m.defect_ref).trim();
    add(ref, {
      kind: m.kind === 'manual-result' ? 'manual-result' : 'manual-resolution',
      caseId: s(m.case_id),
      failure: null,
      by: String(m.display_name),
      at: String(m.at),
      note: m.kind === 'manual-result' ? `Manual result: ${String(m.note)}` : s(m.note),
    });
  }

  // Latest execution per (case, browser), with its build.
  const latest = new Map<string, DefectInfo['latest'][number]>();
  for (const r of db
    .prepare(
      `SELECT t.case_id, t.project, t.status, t.run_id, COALESCE(r.started_at, r.ingested_at) AS at, b.build_no
         FROM test_result t JOIN test_run r ON r.run_id = t.run_id LEFT JOIN build b ON b.build_id = r.build_id
        WHERE t.case_id IS NOT NULL ORDER BY at`,
    )
    .all() as Row[]) {
    latest.set(`${String(r.case_id)}|${String(r.project)}`, {
      caseId: String(r.case_id),
      project: String(r.project),
      status: String(r.status),
      runId: String(r.run_id),
      at: s(r.at),
      buildNo: r.build_no == null ? null : Number(r.build_no),
    });
  }

  const defects: DefectInfo[] = [...sources.entries()].map(([ref, srcs]) => {
    const caseIds = [...new Set(srcs.flatMap((x) => (x.caseId ? [x.caseId] : (x.failure?.caseIds ?? []))))].sort();
    const isJira = JIRA_REF.test(ref);
    const issue = isJira ? issues.get(ref) : undefined;
    const ats = srcs.map((x) => x.at).sort();
    return {
      ref,
      kind: isJira ? 'jira' : 'url',
      url: isJira ? (issue?.url ?? null) : ref,
      jira: issue
        ? {
            summary: issue.summary,
            status: issue.status,
            type: issue.type,
            priority: issue.priority,
            assignee: issue.assignee,
            syncedAt: issue.syncedAt,
          }
        : null,
      sources: srcs.sort((a, b) => b.at.localeCompare(a.at)),
      cases: caseIds,
      requirements: [
        ...new Set(caseIds.map((id) => byCase.get(id)?.requirement).filter((x): x is string => !!x)),
      ].sort(),
      features: [...new Set(caseIds.map((id) => byCase.get(id)?.feature).filter((x): x is string => !!x))].sort(),
      latest: [...latest.values()].filter((l) => caseIds.includes(l.caseId)),
      firstAt: ats[0] ?? null,
      lastAt: ats.at(-1) ?? null,
    };
  });
  defects.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '') || a.ref.localeCompare(b.ref));

  // Gaps.
  const linkedByGroup = groupDefects(groups, links);
  // A case that already has a recorded defect (manual or linked) counts as tracked.
  const casesWithDefect = new Set(defects.flatMap((d) => d.cases));
  const failuresWithoutDefect = groups
    .filter((g) => g.passedSince < g.tests.length)
    .filter((g) => !(linkedByGroup.get(g.signatureId) ?? []).length)
    .filter((g) => !g.tests.some((t) => t.caseId && casesWithDefect.has(t.caseId)))
    .map((g) => ({
      signatureId: g.signatureId,
      category: g.category,
      message: g.sampleMessage,
      lastSeen: g.lastSeen,
      occurrences: g.occurrences,
      tests: g.tests.length,
      caseIds: [...new Set(g.tests.map((t) => t.caseId).filter((x): x is string => !!x))],
    }));

  const active = cases.filter((c) => c.status !== 'Deprecated');
  const casesWithoutRequirement = active
    .filter((c) => !c.requirement)
    .map((c) => ({ caseId: c.id, title: c.title, status: c.status, feature: c.feature }));

  const eligible = (c: TestCaseSummary) => c.status === 'Approved' || c.status === 'Automated';
  const known = new Map<string, { title: string | null; source: 'document' | 'studio' }>();
  for (const d of requirementDocs(deps.root))
    if (!/^REQ-\d{4}-/.test(d.file.split('/').pop() ?? '')) known.set(d.id, { title: d.title, source: 'document' });
  for (const r of db.prepare(`SELECT req_id, title FROM requirement WHERE state <> 'cancelled'`).all() as Row[])
    if (REQ_ID.test(String(r.req_id))) known.set(String(r.req_id), { title: s(r.title), source: 'studio' });
  const requirementsWithoutCoverage = [...known.entries()]
    .map(([id, k]) => {
      const mine = active.filter((c) => c.requirement === id);
      return { id, title: k.title, source: k.source, cases: mine.length, eligible: mine.filter(eligible).length };
    })
    .filter((r) => r.eligible === 0)
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    generatedAt: now.toISOString(),
    jiraConnected: deps.jiraConnected,
    defects,
    gaps: { failuresWithoutDefect, casesWithoutRequirement, requirementsWithoutCoverage },
    notes: [
      'Defects come only from what people recorded: a manual result or resolution, or a link made here. Nothing is inferred from error text.',
      deps.jiraConnected
        ? 'Jira status and summary are from the last Jira Refresh; no Jira issue is created or changed here.'
        : 'Jira is not connected: Jira keys are shown without their status.',
      'Requirements are the documents in requirements/ and the Requirement Studio requirements; a requirement known only from a case field is not listed as uncovered.',
    ],
  };
}
