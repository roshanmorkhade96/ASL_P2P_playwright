// v2 Phase 9 API: defect traceability, notifications and release history. Reads are open like the rest of the
// dashboard. Linking a defect needs a signed-in person with `defect.link`; changing a notification rule needs
// `notifications.manage` (Test Lead). Both name the person, so both need sign-in even while no account exists.
import type { Express } from 'express';
import type { SessionUser } from '../auth/users.ts';
import { requirePermission } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { defectsView, recordDefectLink } from '../defects/defects.ts';
import { recentChanges } from '../executive/changes.ts';
import { failureIntelligence } from '../failures/queries.ts';
import { asyncRoute, qInt } from '../http.ts';
import { notificationsView, setRule, type NotificationSenders } from '../notifications/notifications.ts';
import type { LoadedCases } from '../repo/cases.ts';
import { releaseHistory } from '../release/history.ts';

export interface IntelligenceRouteDeps {
  db: Db;
  root: string;
  cases: () => Promise<LoadedCases>;
  jiraConnected: () => boolean;
  senders: NotificationSenders;
  /** A defect link or a rule changed: refresh what shows it, and scan for notifications. */
  notify?: (kind: string) => void;
}

export const featureArea = (loaded: LoadedCases) => {
  const byId = new Map(loaded.inventory.cases.map((c) => [c.id, c.feature.split('/')[0]]));
  return (id: string) => byId.get(id) ?? null;
};

export function intelligenceRoutes(app: Express, deps: IntelligenceRouteDeps): void {
  const { db, root } = deps;

  app.get(
    '/api/defects',
    asyncRoute(async (req, res) => {
      const loaded = await deps.cases();
      const fi = failureIntelligence(db, { lastRuns: qInt(req, 'runs', 30, 1, 200), featureOf: featureArea(loaded) });
      res.json(
        defectsView({
          db,
          root,
          cases: loaded.inventory.cases,
          groups: fi.groups,
          jiraConnected: deps.jiraConnected(),
        }),
      );
    }),
  );

  app.post(
    '/api/defects/links',
    asyncRoute(async (req, res) => {
      const user: SessionUser = requirePermission(req, 'defect.link', db);
      const loaded = await deps.cases();
      const out = recordDefectLink(db, user, loaded.inventory.cases, (req.body ?? {}) as Record<string, unknown>);
      deps.notify?.('defect-link');
      res.json(out);
    }),
  );

  app.get('/api/notifications', (req, res) => {
    res.json(notificationsView(db, deps.senders, qInt(req, 'limit', 100, 1, 500)));
  });

  app.post('/api/notifications/rules', (req, res) => {
    const user = requirePermission(req, 'notifications.manage', db);
    setRule(db, user, (req.body ?? {}) as Record<string, unknown>);
    deps.notify?.('notification-rule');
    res.json(notificationsView(db, deps.senders, 1).rules);
  });

  app.get('/api/release/history', (_req, res) => {
    res.json(releaseHistory(db));
  });

  // What changed in the last `hours` (default 24, the Overview's "Since yesterday" strip). Read-only counts.
  app.get('/api/changes/recent', (req, res) => {
    res.json(recentChanges(db, qInt(req, 'hours', 24, 1, 168)));
  });
}
