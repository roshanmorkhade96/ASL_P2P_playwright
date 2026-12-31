// v2 Phase 8 API: the final release decision and the executive overview. Reads are open like the rest of the
// dashboard; a decision needs a signed-in person with `release.approve` (Test Lead) even while no account exists,
// because every decision names the person who took it.
import type { Express } from 'express';
import type { ManualScopeKind } from '../../shared/types.ts';
import { requirePermission } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { executiveOverview } from '../executive/executive.ts';
import { asyncRoute, HttpError, q } from '../http.ts';
import { syncAll, syncRequirement } from '../lifecycle/sync.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { decide, releaseInfo } from '../release/release.ts';
import { REQ_ID } from '../requirements/store.ts';
import { SUITE_ID } from '../suites/suites.ts';

export interface ReleaseRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<LoadedCases>;
  notify?: (kind: string, reqId?: string) => void;
}

function scopeOf(kindV: unknown, idV: unknown): { kind: ManualScopeKind; id: string } {
  if (kindV !== 'requirement' && kindV !== 'suite') throw new HttpError(400, 'kind must be requirement or suite');
  const id = typeof idV === 'string' ? (kindV === 'requirement' ? idV.toUpperCase() : idV) : '';
  if (kindV === 'requirement' && !REQ_ID.test(id)) throw new HttpError(400, 'invalid requirement ID');
  if (kindV === 'suite' && !SUITE_ID.test(id)) throw new HttpError(400, 'invalid suite ID');
  return { kind: kindV, id };
}

export function releaseRoutes(app: Express, deps: ReleaseRouteDeps): void {
  const { db, root } = deps;

  app.get(
    '/api/release',
    asyncRoute(async (req, res) => {
      const { kind, id } = scopeOf(q(req, 'kind', 20), q(req, 'id', 200));
      if (kind === 'requirement' && syncRequirement(db, root, id)) deps.notify?.('synced', id);
      const loaded = await deps.cases();
      res.json(releaseInfo(db, root, loaded, kind, id, req.user ?? null, !!req.perms?.has('release.approve')));
    }),
  );

  app.post(
    '/api/release/decisions',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'release.approve', db);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const { kind, id } = scopeOf(b.scopeKind, b.scopeId);
      if (kind === 'requirement') syncRequirement(db, root, id);
      const out = decide(db, root, await deps.cases(), user, kind, id, b);
      if (kind === 'requirement') syncRequirement(db, root, id);
      deps.notify?.('release-decision', kind === 'requirement' ? id : undefined);
      res.json(out);
    }),
  );

  app.get(
    '/api/executive',
    asyncRoute(async (_req, res) => {
      for (const id of syncAll(db, root)) deps.notify?.('synced', id);
      res.json(executiveOverview(db, root, await deps.cases()));
    }),
  );
}
