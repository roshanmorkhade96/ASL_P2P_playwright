// v2 Phase 5 API: the Suite Control Center (suites by feature, one suite with its cases, results and executions) and
// builds (executions grouped by the code they ran). Read-only: running a suite goes through the guarded runner
// (/api/runner/plan and /api/runner/start), which checks approval, data changes and the code-review gate.
import type { Express } from 'express';
import type { BuildsView } from '../../shared/types.ts';
import { buildDetail, listBuilds, unidentifiedRuns } from '../builds/builds.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, q, qInt } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { suiteDetail, suitesView } from '../suites/suites.ts';

export interface SuiteRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<LoadedCases>;
}

export function suiteRoutes(app: Express, deps: SuiteRouteDeps) {
  const { db, root } = deps;

  app.get(
    '/api/suites',
    asyncRoute(async (_req, res) => {
      res.json(suitesView(db, root, await deps.cases()));
    }),
  );

  app.get(
    '/api/suites/detail',
    asyncRoute(async (req, res) => {
      res.json(
        suiteDetail(db, root, await deps.cases(), q(req, 'id', 200) ?? '', {
          user: req.user ?? null,
          canAssign: !!req.perms?.has('manual.assign'),
        }),
      );
    }),
  );

  app.get('/api/builds', (req, res) => {
    const body: BuildsView = {
      builds: listBuilds(db, root, qInt(req, 'limit', 30, 1, 200)),
      unidentifiedRuns: unidentifiedRuns(db),
    };
    res.json(body);
  });

  app.get('/api/builds/:buildId', (req, res) => {
    res.json(buildDetail(db, root, String(req.params.buildId)));
  });
}
