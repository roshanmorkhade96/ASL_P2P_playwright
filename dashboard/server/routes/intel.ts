// v2 Phase 7 API: build comparison, build trends, the CI overview with cron tracking, and browsers and environments.
// Read-only: nothing here calls GitHub (CI data comes from the GitHub Refresh cache and the CI import).
import type { Express } from 'express';
import { buildTrends, ciOverview, compareBuilds, environmentsView } from '../builds/intel.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, q, qInt } from '../http.ts';
import type { LoadedCases } from '../repo/cases.ts';

export interface IntelRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<LoadedCases>;
}

export function intelRoutes(app: Express, deps: IntelRouteDeps) {
  const { db, root } = deps;

  // Registered before /api/builds/:buildId so "compare" and "trends" are not read as build IDs.
  app.get(
    '/api/builds/compare',
    asyncRoute(async (req, res) => {
      const a = q(req, 'a', 60);
      const b = q(req, 'b', 60);
      if (!a || !b) throw new HttpError(400, 'a and b (build IDs) are required');
      let loaded: LoadedCases | null = null;
      try {
        loaded = await deps.cases();
      } catch {
        loaded = null; // features then come from the spec folders
      }
      res.json(compareBuilds(db, root, loaded, a, b));
    }),
  );

  app.get('/api/builds/trends', (req, res) => {
    res.json(buildTrends(db, root, qInt(req, 'limit', 10, 2, 30)));
  });

  app.get('/api/ci/overview', (_req, res) => {
    res.json(ciOverview(db, root));
  });

  app.get('/api/environments', (req, res) => {
    res.json(environmentsView(db, root, qInt(req, 'limit', 30, 1, 200)));
  });
}
