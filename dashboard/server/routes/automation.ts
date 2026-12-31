// v2 Phase 4 API: the requirement's automation (generator and healer runs, cases → tests, failures), the code changes
// and their review, and the quality checks. Reads are open; changes need a signed-in person with the permission
// (quality checks: also open while no account exists, like the v1 actions).
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request } from 'express';
import type {
  AutomationFailure,
  AutomationView,
  CodeChangeFile,
  CodeChangesView,
  CodeFileDetail,
  QualityRunInfo,
} from '../../shared/types.ts';
import { guardAction, requirePermission } from '../auth/users.ts';
import { allCodeChanges, requirementChangeSet, type ChangeFile } from '../automation/changeset.ts';
import { qualityRuns, qualityRunView, type QualityRunner } from '../automation/quality.ts';
import { decideFiles, fileReviews } from '../automation/review.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, q } from '../http.ts';
import { syncRequirement } from '../lifecycle/sync.ts';
import { runsWithDetail } from '../lifecycle/views.ts';
import { codePath, fileCommits, fileStates, versionText } from '../repo/git-index.ts';
import type { TestList } from '../repo/test-list.ts';
import { REQ_ID } from '../requirements/store.ts';

export interface AutomationRouteDeps {
  db: Db;
  root: string;
  quality: QualityRunner;
  listTests: () => Promise<TestList>;
  headSha: () => Promise<string | null>;
  notify?: (reqId: string, kind: string) => void;
}

const MAX_TEXT = 512 * 1024;

export function automationRoutes(app: Express, deps: AutomationRouteDeps) {
  const { db, root } = deps;

  const reqParam = (v: unknown, required: boolean): string | null => {
    if (v === undefined || v === '' || v === null) {
      if (required) throw new HttpError(400, 'requirement ID is required');
      return null;
    }
    const id = typeof v === 'string' ? v.toUpperCase() : '';
    if (!REQ_ID.test(id)) throw new HttpError(400, 'invalid requirement ID');
    if (!db.prepare('SELECT 1 FROM requirement WHERE req_id = ?').get(id))
      throw new HttpError(404, 'requirement not found');
    if (syncRequirement(db, root, id)) deps.notify?.(id, 'synced');
    return id;
  };

  const reviewerOf = (reqIds: string[]) => {
    if (reqIds.length !== 1) return null;
    const r = db
      .prepare(
        'SELECT u.display_name FROM requirement r JOIN app_user u ON u.user_id = r.test_lead_user_id WHERE r.req_id = ?',
      )
      .get(reqIds[0]) as { display_name: string } | undefined;
    return r?.display_name ?? null;
  };
  const toInfo = (f: ChangeFile): CodeChangeFile => ({
    path: f.path,
    changeType: f.changeType,
    contentHash: f.contentHash,
    staged: f.staged,
    area: f.area,
    feature: f.feature,
    caseIds: f.caseIds,
    reqIds: f.reqIds,
    agent: f.agent,
    workflowId: f.workflowId,
    command: f.command,
    writtenAt: f.writtenAt,
    review: f.review,
    lastDecision: f.lastDecision,
    qualityRun: f.qualityRun,
    reviewer: reviewerOf(f.reqIds),
  });

  const latestQuality = (): QualityRunInfo | null => {
    const r = db.prepare('SELECT MAX(run_id) AS id FROM quality_run').get() as { id: number | null };
    return r.id ? (qualityRunView(db, r.id) as QualityRunInfo) : null;
  };

  // --- code changes --------------------------------------------------------------------------------------------------
  app.get('/api/code-changes', (req, res) => {
    const reqId = reqParam(q(req, 'reqId', 20), false);
    const files = (reqId ? requirementChangeSet(db, root, reqId) : allCodeChanges(db, root)).map(toInfo);
    const count = (t: CodeChangeFile['changeType']) => files.filter((f) => f.changeType === t).length;
    const body: CodeChangesView = {
      reqId,
      files,
      counts: {
        added: count('added'),
        modified: count('modified'),
        deleted: count('deleted'),
        unchanged: count('unchanged'),
        toReview: files.filter((f) => f.changeType !== 'unchanged' && f.review !== 'approved').length,
        approved: files.filter((f) => f.review === 'approved').length,
      },
      latestQuality: latestQuality(),
      qualityRunning: deps.quality.running,
    };
    res.json(body);
  });

  app.get('/api/code-changes/file', (req, res) => {
    const p = codePath(q(req, 'path', 300));
    const [state] = fileStates(root, [p]);
    const writes = (
      db
        .prepare(
          `SELECT a.workflow_id, a.observed_at, e.agent_name, w.command, w.req_id FROM artifact a
           LEFT JOIN agent_execution e ON e.execution_id = a.execution_id LEFT JOIN workflow w ON w.workflow_id = a.workflow_id
           WHERE a.path = ? ORDER BY a.observed_at DESC LIMIT 50`,
        )
        .all(p) as {
        workflow_id: string | null;
        observed_at: string;
        agent_name: string | null;
        command: string | null;
        req_id: string | null;
      }[]
    ).map((w) => ({
      workflowId: w.workflow_id,
      command: w.command,
      agent: w.agent_name ?? (w.workflow_id ? 'main session' : null),
      reqId: w.req_id,
      at: w.observed_at,
    }));
    const all = allCodeChanges(db, root).find((f) => f.path === p);
    const file: ChangeFile =
      all ??
      ({
        ...state,
        area: '',
        feature: null,
        caseIds: [],
        reqIds: [],
        agent: null,
        workflowId: null,
        command: null,
        writtenAt: null,
        review: 'committed',
        lastDecision: null,
        qualityRun: null,
      } as ChangeFile);
    const abs = path.join(root, p);
    const size = fs.existsSync(abs) ? fs.statSync(abs).size : 0;
    const tooLarge = size > MAX_TEXT;
    const cap = (s: string | null) => (s !== null && s.length > MAX_TEXT ? null : s);
    const body: CodeFileDetail = {
      file: toInfo(file),
      head: cap(versionText(root, p, 'HEAD')),
      index: cap(versionText(root, p, 'index')),
      working: fs.existsSync(abs) && !tooLarge ? fs.readFileSync(abs, 'utf8') : null,
      tooLarge,
      commits: fileCommits(root, p),
      reviews: fileReviews(db, p),
      agentWrites: writes,
    };
    res.json(body);
  });

  app.post('/api/code-changes/decision', (req: Request, res) => {
    const body = (req.body ?? {}) as { decision?: unknown; reqId?: unknown };
    const user = requirePermission(req, body.decision === 'comment' ? 'review.comment' : 'code.review', db);
    const result = decideFiles(db, root, user, req.body ?? {});
    const reqId = typeof body.reqId === 'string' ? body.reqId.toUpperCase() : null;
    if (reqId) {
      syncRequirement(db, root, reqId);
      deps.notify?.(reqId, 'code-review');
    } else deps.notify?.('', 'code-review');
    res.json(result);
  });

  // --- quality checks ------------------------------------------------------------------------------------------------
  app.get('/api/quality/runs', (_req, res) => {
    res.json({ runs: qualityRuns(db, 20), running: deps.quality.running });
  });

  app.get('/api/quality/runs/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'invalid run');
    const r = qualityRunView(db, id);
    if (!r) throw new HttpError(404, 'quality run not found');
    res.json(r);
  });

  app.post(
    '/api/quality/runs',
    guardAction(db, 'quality.run'),
    asyncRoute(async (req, res) => {
      const reqId = reqParam((req.body as { reqId?: unknown } | undefined)?.reqId, false);
      const runId = deps.quality.start({ userId: req.user?.userId ?? null, reqId, headSha: await deps.headSha() });
      res.status(202).json({ runId });
    }),
  );

  // --- the requirement's automation ---------------------------------------------------------------------------------
  app.get(
    '/api/requirements/:reqId/automation',
    asyncRoute(async (req, res) => {
      const reqId = reqParam(req.params.reqId, true)!;
      const cases = (
        db
          .prepare(`SELECT DISTINCT v.case_id FROM case_version v WHERE v.req_id = ? ORDER BY v.case_id`)
          .all(reqId) as { case_id: string }[]
      ).map((r) => r.case_id);
      let tests: TestList['tests'] = [];
      let testsError: string | null = null;
      try {
        tests = (await deps.listTests()).tests;
      } catch (err) {
        testsError = (err as Error).message.split('\n')[0].slice(0, 300);
      }
      const decided = new Map(
        (
          db
            .prepare(
              `SELECT c.case_id, c.content FROM case_version c WHERE c.req_id = ?
               AND c.version = (SELECT MAX(version) FROM case_version x WHERE x.case_id = c.case_id)`,
            )
            .all(reqId) as { case_id: string; content: string }[]
        ).map((r) => [r.case_id, r.content]),
      );
      const caseInfo = cases.map((id) => {
        const content = decided.get(id) ?? '';
        const title = content.split('\n')[0].replace(/^###\s+\S+\s+[—–-]\s+/, '');
        const fromFile = db
          .prepare('SELECT file_path FROM case_version WHERE case_id = ? ORDER BY version DESC LIMIT 1')
          .get(id) as { file_path: string } | undefined;
        let status: string | null = null;
        let criticality: string | null = null;
        let priority: string | null = null;
        if (fromFile) {
          const textOnDisk = fs.existsSync(path.join(root, fromFile.file_path))
            ? fs.readFileSync(path.join(root, fromFile.file_path), 'utf8')
            : '';
          const block = textOnDisk.split(/\r?\n/);
          const start = block.findIndex((l) => new RegExp(`^###\\s+${id}\\b`).test(l));
          if (start >= 0)
            for (let i = start + 1; i < block.length && !/^#{1,3}\s/.test(block[i]); i++) {
              const m = block[i].match(/^\s*-\s*\*\*(Status|Criticality|Priority):\*\*\s*(.*?)\s*$/);
              if (m?.[1] === 'Status') status = m[2];
              if (m?.[1] === 'Criticality') criticality = m[2];
              if (m?.[1] === 'Priority') priority = m[2];
            }
        }
        return {
          id,
          title,
          status,
          criticality,
          priority,
          tests: tests
            .filter((t) => new RegExp(`^${id}\\b`).test(t.title))
            .map((t) => ({ file: t.file, title: t.title, projects: t.projects })),
        };
      });

      // Failures of this requirement's tests in the latest recorded run that ran any of them.
      const latest = cases.length
        ? (db
            .prepare(
              `SELECT r.run_id, r.started_at, r.source FROM test_run r WHERE EXISTS
                 (SELECT 1 FROM test_result t WHERE t.run_id = r.run_id AND t.case_id IN (${cases.map(() => '?').join(',')}))
               ORDER BY r.started_at DESC LIMIT 1`,
            )
            .get(...cases) as { run_id: string; started_at: string | null; source: string } | undefined)
        : undefined;
      const failures: AutomationFailure[] = latest
        ? (
            db
              .prepare(
                `SELECT t.case_id, t.title, t.spec_file, t.project, t.status, t.error_message, s.category, s.rule
                 FROM test_result t LEFT JOIN failure_signature s ON s.signature_id = t.signature_id
                 WHERE t.run_id = ? AND t.status IN ('failed', 'broken') AND t.case_id IN (${cases.map(() => '?').join(',')})
                 ORDER BY t.case_id, t.project`,
              )
              .all(latest.run_id, ...cases) as {
              case_id: string | null;
              title: string;
              spec_file: string | null;
              project: string;
              status: string;
              error_message: string | null;
              category: AutomationFailure['category'];
              rule: string | null;
            }[]
          ).map((f) => ({
            caseId: f.case_id,
            title: f.title,
            specFile: f.spec_file,
            project: f.project,
            status: f.status,
            error: f.error_message ? f.error_message.split('\n')[0].slice(0, 300) : null,
            category: f.category,
            rule: f.rule,
            runId: latest.run_id,
            runAt: latest.started_at,
          }))
        : [];
      const body: AutomationView = {
        reqId,
        command: `/automate-requirement ${reqId}`,
        healCommand: `/heal-tests ${reqId}`,
        cases: caseInfo,
        testsError,
        runs: runsWithDetail(db, reqId, '/automate-requirement'),
        healRuns: runsWithDetail(db, reqId, '/heal-tests'),
        failures,
        failuresFromRun: latest ? { runId: latest.run_id, at: latest.started_at, source: latest.source } : null,
      };
      res.json(body);
    }),
  );
}
