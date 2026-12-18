// v2 Phase 5: the Suite Control Center read model. Project → Feature → Suite → Test case → Execution, from the case
// files (the source of truth), the Playwright test list, the recorded runs and their builds. A suite is one case file
// (test-cases/<feature>/<file>.md); its feature is the folder. Phase 6 adds the suite's manual validation and its release
// readiness (the final release approval is recorded separately, v2 Phase 8).
import fs from 'node:fs';
import path from 'node:path';
import type {
  ExecutionGate,
  SuiteCase,
  SuiteCaseResult,
  SuiteDetail,
  SuitesView,
  SuiteSummary,
  TestCaseSummary,
} from '../../shared/types.ts';
import { allCodeChanges } from '../automation/changeset.ts';
import { userCount } from '../auth/users.ts';
import { assignBuilds, EXEC_SELECT, execFromRow } from '../builds/builds.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { changedCodeFiles, git } from '../repo/git-index.ts';
import { DATA_TAGS } from '../runs/runner.ts';
import { combineReadiness, hiddenCasesFor, manualSide, type Blocker, type Viewer } from '../manual/manual.ts';

export const SUITE_ID = /^[\w-]+\/[\w.-]+$/;
const PROJECT = 'ASL P2P';
const AUTOMATABLE = new Set(['Approved', 'Automated']);
const PRIORITY_RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

const empty = (v: string | undefined | null) => !v || /^[—–-]?$/.test(v.trim());
const nameOf = (approved: string | null) => (approved ? approved.split(',')[0].trim() || null : null);

/** Code under tests/ and src/ that differs from the last commit and is not approved for its current content. */
export function executionGate(db: Db, root: string): ExecutionGate {
  let unreviewed: ExecutionGate['unreviewed'] = [];
  try {
    if (changedCodeFiles(root).length)
      unreviewed = allCodeChanges(db, root)
        .filter((f) => f.changeType !== 'unchanged' && f.review !== 'approved')
        .map((f) => ({ path: f.path, review: f.review }));
  } catch {
    unreviewed = []; // not a git repository: nothing to compare against
  }
  return { enforced: userCount(db) > 0, unreviewed };
}

/** Refuse a dashboard run while code is unreviewed (once accounts exist; before that, v1's single-user mode). */
export function assertExecutable(db: Db, root: string): ExecutionGate {
  const gate = executionGate(db, root);
  if (gate.enforced && gate.unreviewed.length)
    throw new HttpError(
      409,
      `Code must be reviewed before it runs: ${gate.unreviewed.length} file(s) under tests/ or src/ are not approved (${gate.unreviewed
        .slice(0, 5)
        .map((f) => f.path)
        .join(', ')}${gate.unreviewed.length > 5 ? ', …' : ''}). Review them in Code Changes & Review.`,
    );
  return gate;
}

type ResultRow = {
  case_id: string;
  project: string;
  status: string;
  result_id: number;
  run_id: string;
  started_at: string | null;
  build_id: string | null;
  build_no: number | null;
};

/** The latest result per case and project: from the latest run that ran that case in that project. */
function latestResults(db: Db, ids: string[]): Map<string, SuiteCaseResult[]> {
  const out = new Map<string, SuiteCaseResult[]>();
  if (!ids.length) return out;
  const rows = db
    .prepare(
      `SELECT t.case_id, t.project, t.status, t.result_id, t.run_id, r.started_at, r.build_id, b.build_no
       FROM test_result t JOIN test_run r ON r.run_id = t.run_id LEFT JOIN build b ON b.build_id = r.build_id
       WHERE t.case_id IN (${ids.map(() => '?').join(',')})
       ORDER BY r.started_at DESC, t.result_id`,
    )
    .all(...ids) as ResultRow[];
  const seenRun = new Map<string, string>(); // case|project → run that is latest
  for (const r of rows) {
    const key = `${r.case_id}|${r.project}`;
    const latestRun = seenRun.get(key);
    if (latestRun && latestRun !== r.run_id) continue;
    seenRun.set(key, r.run_id);
    const list = out.get(r.case_id) ?? [];
    // Several tests of one case in one project: the worst status wins.
    const existing = list.find((x) => x.project === r.project);
    const rank = (s: string) => (s === 'failed' || s === 'broken' ? 2 : s === 'passed' ? 1 : 0);
    if (existing) {
      if (rank(r.status) > rank(existing.status)) Object.assign(existing, { status: r.status, resultId: r.result_id });
      continue;
    }
    list.push({
      project: r.project,
      status: r.status,
      resultId: r.result_id,
      runId: r.run_id,
      at: r.started_at,
      buildId: r.build_id,
      buildNo: r.build_no,
    });
    out.set(r.case_id, list);
  }
  for (const l of out.values()) l.sort((a, b) => a.project.localeCompare(b.project));
  return out;
}

function owners(db: Db): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of db
    .prepare(`SELECT r.req_id, u.display_name FROM requirement r JOIN app_user u ON u.user_id = r.test_lead_user_id`)
    .all() as { req_id: string; display_name: string }[])
    m.set(r.req_id, r.display_name);
  return m;
}

function versions(db: Db): Map<string, number> {
  return new Map(
    (
      db.prepare('SELECT case_id, MAX(version) AS v FROM case_version GROUP BY case_id').all() as {
        case_id: string;
        v: number;
      }[]
    ).map((r) => [r.case_id, r.v]),
  );
}

function suiteCases(db: Db, loaded: LoadedCases, list: TestCaseSummary[]): SuiteCase[] {
  const own = owners(db);
  const ver = versions(db);
  const latest = latestResults(
    db,
    list.map((c) => c.id),
  );
  return list.map((c) => {
    const fields = loaded.details.get(c.id)?.fields ?? {};
    const automationNote = empty(fields.Automation) ? null : fields.Automation;
    const crit = empty(fields.Criticality) ? null : fields.Criticality;
    const specFiles = [...new Set([...c.linkedTests.map((t) => t.file), ...(c.automatedIn ? [c.automatedIn] : [])])];
    return {
      id: c.id,
      title: c.title,
      requirement: c.requirement,
      status: c.status,
      priority: c.priority,
      criticality: crit,
      dataImpact: c.dataImpact,
      automationNote,
      manualOnly: /^manual only/i.test(automationNote ?? ''),
      automationState: c.automationState,
      specFiles,
      approvedBy: nameOf(c.approved),
      version: ver.get(c.id) ?? null,
      owner: c.requirement ? (own.get(c.requirement) ?? null) : null,
      runnable: AUTOMATABLE.has(c.status ?? '') && c.linkedTests.length > 0,
      changesData: c.linkedTests.some((t) => t.tags.some((tag) => DATA_TAGS.includes(`@${tag.replace(/^@/, '')}`))),
      latest: latest.get(c.id) ?? [],
    };
  });
}

function description(root: string, file: string): string | null {
  try {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/);
    const h1 = lines.findIndex((l) => /^#\s/.test(l));
    const para: string[] = [];
    for (let i = h1 + 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) {
        if (para.length) break;
        continue;
      }
      if (/^#{1,6}\s/.test(l) || /^\w[\w ]*:\s/.test(l)) break;
      para.push(l);
    }
    // Plain text: drop Markdown emphasis, code ticks and link targets.
    const t = para
      .join(' ')
      .replace(/\*\*|__|`/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    return t ? (t.length > 400 ? `${t.slice(0, 397)}…` : t) : null;
  } catch {
    return null;
  }
}

type LastExec = SuiteSummary['lastExecution'];

function summarise(
  db: Db,
  root: string,
  suiteId: string,
  cases: SuiteCase[],
  file: string,
  name: string,
): SuiteSummary {
  const count = (f: (c: SuiteCase) => boolean) => cases.filter(f).length;
  const totals = {
    cases: cases.length,
    approved: count((c) => AUTOMATABLE.has(c.status ?? '')),
    automated: count((c) => c.status === 'Automated'),
    manualOnly: count((c) => c.manualOnly),
    critical: count((c) => /^critical/i.test(c.criticality ?? '')),
    draft: count((c) => c.status === 'Draft'),
    needsUpdate: count((c) => c.status === 'Needs-update'),
    deprecated: count((c) => c.status === 'Deprecated'),
    runnable: count((c) => c.runnable),
  };
  const priority =
    cases
      .map((c) => c.priority ?? '')
      .filter((p) => PRIORITY_RANK[p])
      .sort((a, b) => PRIORITY_RANK[b] - PRIORITY_RANK[a])[0] ?? null;

  // The suite's last execution: the latest run that ran any of its cases; counts are this suite's results in it.
  const ids = cases.map((c) => c.id);
  let lastExecution: LastExec = null;
  let counts: SuiteSummary['counts'] = null;
  if (ids.length) {
    const last = db
      .prepare(
        `${EXEC_SELECT} WHERE EXISTS (SELECT 1 FROM test_result t WHERE t.run_id = r.run_id AND t.case_id IN (${ids
          .map(() => '?')
          .join(',')})) ORDER BY r.started_at DESC LIMIT 1`,
      )
      .get(...ids) as Parameters<typeof execFromRow>[0] | undefined;
    if (last) {
      const e = execFromRow(last);
      const no = e.buildId
        ? (db.prepare('SELECT build_no FROM build WHERE build_id = ?').get(e.buildId) as
            { build_no: number } | undefined)
        : undefined;
      lastExecution = {
        runId: e.runId,
        at: e.startedAt,
        triggerLabel: e.triggerLabel,
        buildId: e.buildId,
        buildNo: no?.build_no ?? null,
      };
      counts = suiteCounts(db, e.runId, ids);
    }
  }
  const executionState: SuiteSummary['executionState'] = !counts
    ? 'not_run'
    : counts.failed
      ? 'failing'
      : counts.passed && counts.passed === counts.total
        ? 'passing'
        : 'partial';
  const active = cases.filter((c) => c.status !== 'Deprecated');
  return {
    suiteId,
    name,
    feature: suiteId.split('/')[0],
    file,
    description: description(root, file),
    totals,
    priority,
    approvalState: !active.length
      ? 'empty'
      : active.some((c) => !AUTOMATABLE.has(c.status ?? ''))
        ? 'awaiting_approval'
        : 'approved',
    executionState,
    owners: [...new Set(cases.map((c) => c.owner).filter((o): o is string => !!o))],
    approvers: [...new Set(cases.map((c) => c.approvedBy).filter((o): o is string => !!o))].sort(),
    requirements: [...new Set(cases.map((c) => c.requirement).filter((r): r is string => !!r && !empty(r)))].sort(),
    lastExecution,
    counts,
  };
}

function suiteCounts(db: Db, runId: string, ids: string[]) {
  const r = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(status = 'passed') AS passed, SUM(status IN ('failed', 'broken')) AS failed,
         SUM(status NOT IN ('passed', 'failed', 'broken')) AS skipped
       FROM test_result WHERE run_id = ? AND case_id IN (${ids.map(() => '?').join(',')})`,
    )
    .get(runId, ...ids) as { total: number; passed: number | null; failed: number | null; skipped: number | null };
  return { total: r.total, passed: r.passed ?? 0, failed: r.failed ?? 0, skipped: r.skipped ?? 0 };
}

function bySuite(loaded: LoadedCases) {
  const m = new Map<string, { file: string; name: string; cases: TestCaseSummary[] }>();
  for (const c of loaded.inventory.cases) {
    const s = m.get(c.feature) ?? { file: c.file, name: c.featureTitle, cases: [] };
    s.cases.push(c);
    m.set(c.feature, s);
  }
  return m;
}

export function suitesView(db: Db, root: string, loaded: LoadedCases): SuitesView {
  assignBuilds(db, root);
  const features = new Map<string, SuiteSummary[]>();
  for (const [id, s] of [...bySuite(loaded)].sort(([a], [b]) => a.localeCompare(b))) {
    const summary = summarise(db, root, id, suiteCases(db, loaded, s.cases), s.file, s.name);
    features.set(summary.feature, [...(features.get(summary.feature) ?? []), summary]);
  }
  return {
    project: PROJECT,
    features: [...features].map(([feature, suites]) => ({ feature, suites })),
    testsError: loaded.inventory.testsError,
  };
}

function fileAuthors(root: string, file: string): SuiteDetail['fileAuthors'] {
  try {
    const lines = git(root, ['log', '--follow', '--format=%an%x00%aI', '--', file])
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\0'));
    if (!lines.length) return { createdBy: null, createdAt: null, modifiedBy: null, modifiedAt: null };
    const first = lines[lines.length - 1];
    return { createdBy: first[0], createdAt: first[1], modifiedBy: lines[0][0], modifiedAt: lines[0][1] };
  } catch {
    return { createdBy: null, createdAt: null, modifiedBy: null, modifiedAt: null };
  }
}

/** What blocks the suite besides manual validation: approvals, unreviewed code, automation not run or failing. */
function suiteBlockers(cases: SuiteCase[], gate: ExecutionGate): Blocker[] {
  const out: Blocker[] = [];
  const active = cases.filter((c) => c.status !== 'Deprecated');
  const unapproved = active.filter((c) => !AUTOMATABLE.has(c.status ?? '')).map((c) => c.id);
  if (unapproved.length)
    out.push({
      status: 'blocked_approval',
      detail: `${unapproved.length} case(s) not approved: ${unapproved.slice(0, 6).join(', ')}`,
    });
  if (gate.unreviewed.length)
    out.push({
      status: 'blocked_approval',
      detail: `${gate.unreviewed.length} code file(s) under tests/ or src/ not reviewed`,
    });
  const automated = cases.filter((c) => AUTOMATABLE.has(c.status ?? '') && !c.manualOnly);
  const failed = automated
    .filter((c) => c.latest.some((l) => l.status === 'failed' || l.status === 'broken'))
    .map((c) => c.id);
  const notRun = automated.filter((c) => !c.latest.length).map((c) => c.id);
  if (failed.length)
    out.push({
      status: 'blocked_automation_failed',
      detail: `Failing in their latest run: ${failed.slice(0, 6).join(', ')}`,
    });
  if (notRun.length)
    out.push({
      status: 'blocked_automation_pending',
      detail: `Never run: ${notRun.slice(0, 6).join(', ')}${notRun.length > 6 ? ', …' : ''}`,
    });
  return out;
}

/** Technical readiness only: the final release approval is a separate, recorded decision (v2 Phase 8). */
export const TECHNICAL_NOTE =
  'This is technical readiness: the final release approval is a separate decision recorded by a Test Lead.';

/** A suite's cases, summary, manual side and technical release readiness. */
function suiteState(
  db: Db,
  root: string,
  loaded: LoadedCases,
  suiteId: string,
  s: { file: string; name: string; cases: TestCaseSummary[] },
  gate: ExecutionGate,
  viewer: Viewer,
) {
  const cases = suiteCases(db, loaded, s.cases);
  const summary = summarise(db, root, suiteId, cases, s.file, s.name);
  const manual = manualSide(db, loaded, 'suite', suiteId, viewer);
  const readiness = combineReadiness([...suiteBlockers(cases, gate), ...manual.blockers], manual.exceptions, [
    TECHNICAL_NOTE,
  ]);
  return { cases, summary, manual, readiness };
}

export type SuiteState = ReturnType<typeof suiteState>;

/** Every suite's state in one pass (one code-review gate check), for the executive overview. Aggregates only. */
export function suiteStates(db: Db, root: string, loaded: LoadedCases): SuiteState[] {
  assignBuilds(db, root);
  const gate = executionGate(db, root);
  return [...bySuite(loaded)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, s]) => suiteState(db, root, loaded, id, s, gate, { user: null, canAssign: true }));
}

/** One suite's technical readiness and the build of its last execution (for a release decision). */
export function suiteReadiness(db: Db, root: string, loaded: LoadedCases, suiteId: string) {
  if (!SUITE_ID.test(suiteId)) throw new HttpError(400, 'invalid suite ID');
  assignBuilds(db, root);
  const s = bySuite(loaded).get(suiteId);
  if (!s) throw new HttpError(404, 'suite not found');
  const st = suiteState(db, root, loaded, suiteId, s, executionGate(db, root), { user: null, canAssign: true });
  return { readiness: st.readiness, summary: st.summary };
}

export function suiteDetail(
  db: Db,
  root: string,
  loaded: LoadedCases,
  suiteId: string,
  viewer: Viewer = { user: null, canAssign: false },
): SuiteDetail {
  if (!SUITE_ID.test(suiteId)) throw new HttpError(400, 'invalid suite ID');
  assignBuilds(db, root);
  const s = bySuite(loaded).get(suiteId);
  if (!s) throw new HttpError(404, 'suite not found');
  const gate = executionGate(db, root);
  const { cases, summary, manual, readiness } = suiteState(db, root, loaded, suiteId, s, gate, viewer);
  const ids = cases.map((c) => c.id);
  const history = ids.length
    ? (
        db
          .prepare(
            `${EXEC_SELECT} WHERE EXISTS (SELECT 1 FROM test_result t WHERE t.run_id = r.run_id AND t.case_id IN (${ids
              .map(() => '?')
              .join(',')})) ORDER BY r.started_at DESC LIMIT 25`,
          )
          .all(...ids) as Parameters<typeof execFromRow>[0][]
      ).map((row) => {
        const e = execFromRow(row);
        const no = e.buildId
          ? (db.prepare('SELECT build_no FROM build WHERE build_id = ?').get(e.buildId) as
              { build_no: number } | undefined)
          : undefined;
        return { ...e, buildNo: no?.build_no ?? null, suiteCounts: suiteCounts(db, e.runId, ids) };
      })
    : [];
  // Independent validation: the person assigned to check a case by hand does not see its automation result here.
  const hidden = viewer.user && !viewer.canAssign ? hiddenCasesFor(db, viewer.user.userId) : new Set<string>();
  let uncommitted = false;
  try {
    uncommitted = git(root, ['status', '--porcelain', '--', s.file]).trim() !== '';
  } catch {
    uncommitted = false;
  }
  return {
    ...summary,
    cases: cases.map((c) => (hidden.has(c.id) ? { ...c, latest: [], latestHidden: true } : c)),
    history,
    fileAuthors: fileAuthors(root, s.file),
    uncommitted,
    testsError: loaded.inventory.testsError,
    manualValidation: manual.summary,
    releaseReadiness: readiness,
    executionGate: gate,
  };
}
