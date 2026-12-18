// v2 Phase 3 API: role permissions, change requests and the approval audit. Reads are open like the rest of the
// dashboard (people's usernames only to signed-in users); every change needs a signed-in person with the permission.
import type { Express } from 'express';
import type { GovernanceDecision, PermissionMatrix, UserRole } from '../../shared/types.ts';
import { permissionMatrix, setRolePermission } from '../auth/permissions.ts';
import { requirePermission } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError, q, qInt } from '../http.ts';
import { changeRequestsView, decideChange, requestChange, withdrawChange } from '../lifecycle/changes.ts';
import { syncRequirement } from '../lifecycle/sync.ts';
import { REQ_ID } from '../requirements/store.ts';

export interface GovernanceRouteDeps {
  db: Db;
  root: string;
  notify?: (reqId: string, kind: string) => void;
}

export function governanceRoutes(app: Express, deps: GovernanceRouteDeps) {
  const { db, root } = deps;

  const known = (v: unknown) => {
    const reqId = typeof v === 'string' ? v.toUpperCase() : '';
    if (!REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
    if (!db.prepare('SELECT 1 FROM requirement WHERE req_id = ?').get(reqId))
      throw new HttpError(404, 'requirement not found');
    if (syncRequirement(db, root, reqId)) deps.notify?.(reqId, 'synced');
    return reqId;
  };
  const crParam = (v: unknown) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'invalid change request');
    return n;
  };
  const after = (reqId: string, kind: string) => {
    syncRequirement(db, root, reqId);
    deps.notify?.(reqId, kind);
  };

  // --- permissions ---------------------------------------------------------------------------------------------------
  app.get('/api/governance/permissions', (req, res) => {
    const people = req.user
      ? (
          db
            .prepare(
              'SELECT user_id, username, display_name, role FROM app_user WHERE disabled_at IS NULL ORDER BY role, display_name',
            )
            .all() as { user_id: number; username: string; display_name: string; role: UserRole }[]
        ).map((p) => ({ userId: p.user_id, username: p.username, displayName: p.display_name, role: p.role }))
      : null;
    const body: PermissionMatrix = { ...permissionMatrix(db), people };
    res.json(body);
  });

  app.post('/api/governance/permissions', (req, res) => {
    const user = requirePermission(req, 'permissions.manage', db);
    const changed = setRolePermission(db, user, req.body ?? {});
    res.json({ changed, matrix: { ...permissionMatrix(db), people: null } });
  });

  // --- change requests -------------------------------------------------------------------------------------------------
  app.get('/api/requirements/:reqId/change-requests', (req, res) => {
    res.json(changeRequestsView(db, known(req.params.reqId)));
  });

  app.post('/api/requirements/:reqId/change-requests', (req, res) => {
    const user = requirePermission(req, 'change.request', db);
    const reqId = known(req.params.reqId);
    const crId = requestChange(db, root, user, reqId, req.body ?? {});
    after(reqId, 'change-requested');
    res.status(201).json({ crId, view: changeRequestsView(db, reqId) });
  });

  app.post('/api/requirements/:reqId/change-requests/:crId/decision', (req, res) => {
    const user = requirePermission(req, 'change.decide', db);
    const reqId = known(req.params.reqId);
    decideChange(db, root, user, reqId, crParam(req.params.crId), req.body ?? {});
    after(reqId, 'change-decided');
    res.json(changeRequestsView(db, reqId));
  });

  app.post('/api/requirements/:reqId/change-requests/:crId/withdraw', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in first.');
    const reqId = known(req.params.reqId);
    withdrawChange(db, req.user, reqId, crParam(req.params.crId));
    after(reqId, 'change-withdrawn');
    res.json(changeRequestsView(db, reqId));
  });

  // --- approval audit ------------------------------------------------------------------------------------------------
  /** Every decision people made in v2: reviews, change requests and permission changes, newest first. */
  app.get('/api/governance/approvals', (req, res) => {
    const limit = qInt(req, 'limit', 200, 1, 1000);
    const reqId = q(req, 'reqId', 20)?.toUpperCase();
    if (reqId && !REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
    const where = reqId ? 'WHERE req_id = ?' : '';
    const args = reqId ? [reqId] : [];
    const reviews = (
      db
        .prepare(
          `SELECT d.*, u.display_name, u.role FROM review_decision d JOIN app_user u ON u.user_id = d.user_id
           ${reqId ? 'WHERE d.req_id = ?' : ''} ORDER BY d.decision_id DESC LIMIT ?`,
        )
        .all(...args, limit) as {
        req_id: string;
        artifact_kind: string;
        artifact_id: string;
        artifact_version: number;
        decision: string;
        comment: string | null;
        decided_at: string;
        display_name: string;
        role: UserRole;
      }[]
    ).map((d): GovernanceDecision => ({
      kind: 'review',
      at: d.decided_at,
      by: d.display_name,
      byRole: d.role,
      action: `${d.artifact_kind} ${d.decision.replace('_', ' ')}`,
      subject: d.artifact_id,
      reqId: d.req_id,
      version: d.artifact_version,
      comment: d.comment,
    }));
    const changes = (
      db
        .prepare(
          `SELECT c.*, u.display_name, u.role FROM change_request c JOIN app_user u ON u.user_id = c.decided_by
           ${where ? `${where.replace('req_id', 'c.req_id')} AND` : 'WHERE'} c.status IN ('approved', 'rejected', 'withdrawn')
           ORDER BY c.decided_at DESC LIMIT ?`,
        )
        .all(...args, limit) as {
        cr_id: number;
        req_id: string;
        artifact_kind: string;
        artifact_id: string;
        base_version: number;
        status: string;
        reason: string;
        decision_comment: string | null;
        decided_at: string;
        display_name: string;
        role: UserRole;
      }[]
    ).map((c): GovernanceDecision => ({
      kind: 'change_request',
      at: c.decided_at,
      by: c.display_name,
      byRole: c.role,
      action: `change request ${c.status}`,
      subject: `CR-${c.cr_id} ${c.artifact_kind} ${c.artifact_id}`,
      reqId: c.req_id,
      version: c.base_version,
      comment: c.decision_comment ?? c.reason,
    }));
    const perms = reqId
      ? []
      : (
          db
            .prepare(
              `SELECT c.*, u.display_name, u.role AS by_role FROM permission_change c JOIN app_user u ON u.user_id = c.changed_by
               ORDER BY c.change_id DESC LIMIT ?`,
            )
            .all(limit) as {
            role: string;
            permission: string;
            granted: number;
            changed_at: string;
            reason: string;
            display_name: string;
            by_role: UserRole;
          }[]
        ).map((p): GovernanceDecision => ({
          kind: 'permission',
          at: p.changed_at,
          by: p.display_name,
          byRole: p.by_role,
          action: p.granted ? 'permission granted' : 'permission removed',
          subject: `${p.role}: ${p.permission}`,
          reqId: null,
          version: null,
          comment: p.reason,
        }));
    res.json([...reviews, ...changes, ...perms].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit));
  });
}
