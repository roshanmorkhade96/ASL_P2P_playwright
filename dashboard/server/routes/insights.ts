// Phase 6 routes: failure intelligence, agent analytics, audit trail and approvals. All read-only: nothing here
// approves, edits or reclassifies anything; categories come from fixed rules, approvals from where they were recorded.
import type { Express } from 'express';
import type { TestCaseSummary } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { agentAnalytics } from '../agents/analytics.ts';
import { approvals, auditEvents } from '../audit/queries.ts';
import { CATEGORIES, failureIntelligence } from '../failures/queries.ts';
import { asyncRoute, HttpError, q, qDate, qEnum, qInt } from '../http.ts';
import { repoState } from '../repo/git.ts';

export interface InsightRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<TestCaseSummary[]>;
  hookInstalled: () => boolean;
}

const TOKEN = /^[a-z0-9._:-]{1,60}$/i;
const token = (v: string | undefined, name: string) => {
  if (v !== undefined && !TOKEN.test(v)) throw new HttpError(400, `invalid "${name}"`);
  return v;
};

export function insightRoutes(app: Express, deps: InsightRouteDeps) {
  const { db, root } = deps;

  app.get(
    '/api/failures',
    asyncRoute(async (req, res) => {
      const category = qEnum(req, 'category', CATEGORIES);
      const text = q(req, 'q', 200);
      const lastRuns = qInt(req, 'runs', 30, 1, 200);
      const byId = new Map((await deps.cases()).map((c) => [c.id, c.feature.split('/')[0]]));
      res.json(failureIntelligence(db, { category, q: text, lastRuns, featureOf: (id) => byId.get(id) ?? null }));
    }),
  );

  app.get('/api/analytics/agents', (req, res) => {
    res.json(agentAnalytics(db, { from: qDate(req, 'from'), to: qDate(req, 'to', true) }));
  });

  app.get('/api/audit/events', (req, res) => {
    res.json(
      auditEvents(db, {
        action: token(q(req, 'action', 60), 'action'),
        source: token(q(req, 'source', 60), 'source'),
        q: q(req, 'q', 200),
        from: qDate(req, 'from'),
        to: qDate(req, 'to', true),
        limit: qInt(req, 'limit', 200, 1, 1000),
      }),
    );
  });

  app.get(
    '/api/approvals',
    asyncRoute(async (_req, res) => {
      const [cases, repo] = await Promise.all([deps.cases(), repoState(root)]);
      res.json(approvals(db, cases, repo.available ? repo.dirty : [], deps.hookInstalled()));
    }),
  );
}
