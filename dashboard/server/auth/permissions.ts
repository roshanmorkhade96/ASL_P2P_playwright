// Roles and what each may do. The defaults below follow the QA hierarchy (Test Lead → Senior QA → Tester); a Test Lead
// can grant or take away permissions for Senior QA and Tester in Settings, with a reason, within these limits:
//   - a Test Lead always has every permission (nobody can lock the Test Leads out);
//   - each permission names the roles it may ever be given to (`grantable`): approvals never go to a Tester, and
//     managing permissions stays with Test Leads.
// Every check happens on the server (requirePermission in users.ts); the web app only hides what a person cannot use.
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';

export const ROLES = ['test_lead', 'senior_qa', 'tester'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  test_lead: 'Test Lead',
  senior_qa: 'Senior QA',
  tester: 'Tester',
};
/** Higher is more senior. */
export const ROLE_RANK: Record<Role, number> = { test_lead: 3, senior_qa: 2, tester: 1 };

type Configurable = Exclude<Role, 'test_lead'>;

interface PermissionDef {
  label: string;
  group: string;
  /** Roles that have it unless a Test Lead changed that. Test Lead is always included. */
  defaults: readonly Role[];
  /** Roles (besides Test Lead) it may be given to. */
  grantable: readonly Configurable[];
}

export const PERMISSION_DEFS = {
  'requirement.create': {
    label: 'Add requirements',
    group: 'Requirements',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'requirement.version': {
    label: 'Upload a new requirement version',
    group: 'Requirements',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'requirement.edit': {
    label: 'Edit requirement details',
    group: 'Requirements',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'requirement.state': {
    label: 'Pause, resume or cancel a requirement',
    group: 'Requirements',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'analysis.approve': {
    label: 'Approve a requirement analysis',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'plan.decide': {
    label: 'Approve, reject or send back a test plan',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'case.decide': {
    label: 'Approve, reject or send back test cases',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'change.decide': {
    label: 'Approve or reject change requests',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'code.review': {
    label:
      'Approve or reject code changes (stages them in git), and agent proposals: automation plans, fixes, cases marked Automated',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'pr.create': {
    label: 'Open a pull request for approved code changes (runs gh pr create)',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'release.exception': {
    label: 'Authorize a release exception for a failed, mismatched or blocked manual result',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: [],
  },
  'release.approve': {
    label: 'Record the final release approval (or rejection) of a requirement or suite',
    group: 'Approvals',
    defaults: ['test_lead'],
    grantable: [],
  },
  'manual.policy': {
    label: 'Set the manual-validation sampling policy',
    group: 'Manual validation',
    defaults: ['test_lead'],
    grantable: [],
  },
  'manual.assign': {
    label: 'Calculate the manual sample and assign manual validation',
    group: 'Manual validation',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'manual.resolve': {
    label: 'Confirm a manual failure or mismatch as a defect, or ask for a retest',
    group: 'Manual validation',
    defaults: ['test_lead'],
    grantable: ['senior_qa'],
  },
  'manual.execute': {
    label: 'Perform assigned manual validation: record results and evidence',
    group: 'Manual validation',
    defaults: ['test_lead', 'senior_qa', 'tester'],
    grantable: ['senior_qa', 'tester'],
  },
  'defect.link': {
    label: 'Link failures and cases to defects (Jira key or URL)',
    group: 'Defects and notifications',
    defaults: ['test_lead', 'senior_qa', 'tester'],
    grantable: ['senior_qa', 'tester'],
  },
  'notifications.manage': {
    label: 'Choose which events notify, and on which channels',
    group: 'Defects and notifications',
    defaults: ['test_lead'],
    grantable: [],
  },
  'quality.run': {
    label: 'Run the quality checks',
    group: 'Execution',
    defaults: ['test_lead', 'senior_qa'],
    grantable: ['senior_qa', 'tester'],
  },
  'review.comment': {
    label: 'Comment on plans and cases',
    group: 'Reviews',
    defaults: ['test_lead', 'senior_qa'],
    grantable: ['senior_qa', 'tester'],
  },
  'change.request': {
    label: 'Request a change to a plan or case',
    group: 'Reviews',
    defaults: ['test_lead', 'senior_qa', 'tester'],
    grantable: ['senior_qa', 'tester'],
  },
  'runs.start': {
    label: 'Start and cancel test runs',
    group: 'Execution',
    defaults: ['test_lead', 'senior_qa', 'tester'],
    grantable: ['senior_qa', 'tester'],
  },
  'agents.start': {
    label: 'Start and stop agent runs (Claude Code on this machine)',
    group: 'Execution',
    defaults: ['test_lead', 'senior_qa'],
    grantable: ['senior_qa', 'tester'],
  },
  'ci.import': {
    label: 'Import CI results',
    group: 'Execution',
    defaults: ['test_lead', 'senior_qa'],
    grantable: ['senior_qa', 'tester'],
  },
  'integrations.sync': {
    label: 'Refresh GitHub and Jira, check connections',
    group: 'Integrations',
    defaults: ['test_lead', 'senior_qa'],
    grantable: ['senior_qa', 'tester'],
  },
  'permissions.manage': {
    label: 'Change role permissions',
    group: 'Administration',
    defaults: ['test_lead'],
    grantable: [],
  },
} as const satisfies Record<string, PermissionDef>;

export type Permission = keyof typeof PERMISSION_DEFS;
export const PERMISSION_KEYS = Object.keys(PERMISSION_DEFS) as Permission[];
const def = (p: Permission): PermissionDef => PERMISSION_DEFS[p];

/** The built-in defaults: permission → roles. */
export const PERMISSIONS = Object.fromEntries(PERMISSION_KEYS.map((p) => [p, def(p).defaults])) as Record<
  Permission,
  readonly Role[]
>;

export const isPermission = (v: unknown): v is Permission => typeof v === 'string' && v in PERMISSION_DEFS;

interface OverrideRow {
  role: Configurable;
  permission: string;
  granted: number;
  changed_by: number;
  changed_at: string;
  reason: string;
}

const overrides = (db: Db) => db.prepare('SELECT * FROM role_permission').all() as unknown as OverrideRow[];

/** What a role may do now: the defaults with the Test Lead's changes applied. */
export function effectivePermissions(db: Db, role: Role): Set<Permission> {
  if (role === 'test_lead') return new Set(PERMISSION_KEYS);
  const out = new Set(PERMISSION_KEYS.filter((p) => def(p).defaults.includes(role)));
  for (const o of overrides(db)) {
    if (o.role !== role || !isPermission(o.permission)) continue;
    // A stored grant outside the allowed roles (e.g. after the rules changed) is ignored, never honoured.
    if (o.granted && (def(o.permission).grantable as readonly string[]).includes(role)) out.add(o.permission);
    if (!o.granted) out.delete(o.permission);
  }
  return out;
}

/** Roles that hold a permission now, for messages. */
export function rolesWith(db: Db, p: Permission): Role[] {
  return ROLES.filter((r) => effectivePermissions(db, r).has(p));
}

/** Grant or take away one permission for one role; audited. Returns false when nothing changed. */
export function setRolePermission(
  db: Db,
  actor: { userId: number; displayName: string },
  input: { role?: unknown; permission?: unknown; granted?: unknown; reason?: unknown },
): boolean {
  const { role, permission, granted } = input;
  if (role === 'test_lead') throw new HttpError(400, 'A Test Lead always has every permission.');
  if (role !== 'senior_qa' && role !== 'tester') throw new HttpError(400, 'role must be senior_qa or tester');
  if (!isPermission(permission)) throw new HttpError(400, 'unknown permission');
  if (typeof granted !== 'boolean') throw new HttpError(400, 'granted must be true or false');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new HttpError(400, 'Give a reason for the change.');
  if (reason.length > 1000) throw new HttpError(400, 'The reason must be at most 1000 characters.');
  if (granted && !(def(permission).grantable as readonly string[]).includes(role))
    throw new HttpError(
      409,
      `"${def(permission).label}" cannot be given to a ${ROLE_LABEL[role]}${
        def(permission).group === 'Approvals' ? ': approvals stay with Test Leads and Senior QA' : ''
      }.`,
    );
  const was = effectivePermissions(db, role).has(permission);
  if (was === granted) return false;
  const at = new Date().toISOString();
  const isDefault = def(permission).defaults.includes(role) === granted;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (isDefault) db.prepare('DELETE FROM role_permission WHERE role = ? AND permission = ?').run(role, permission);
    else
      db.prepare(
        `INSERT INTO role_permission (role, permission, granted, changed_by, changed_at, reason) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (role, permission) DO UPDATE SET granted = excluded.granted, changed_by = excluded.changed_by,
           changed_at = excluded.changed_at, reason = excluded.reason`,
      ).run(role, permission, granted ? 1 : 0, actor.userId, at, reason);
    db.prepare(
      `INSERT INTO permission_change (role, permission, granted, was_granted, changed_by, changed_at, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(role, permission, granted ? 1 : 0, was ? 1 : 0, actor.userId, at, reason);
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state, actor_user_id, reason)
       VALUES (?, ?, ?, 'human', 'dashboard', ?, ?, ?, ?, ?)`,
    ).run(
      at,
      granted ? 'permission.grant' : 'permission.revoke',
      actor.displayName,
      `${role}:${permission}`,
      was ? 'granted' : 'not granted',
      granted ? 'granted' : 'not granted',
      actor.userId,
      reason,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

export function permissionMatrix(db: Db) {
  const eff = Object.fromEntries(ROLES.map((r) => [r, effectivePermissions(db, r)])) as Record<Role, Set<Permission>>;
  const ov = overrides(db);
  return {
    roles: ROLES.map((r) => ({ role: r, label: ROLE_LABEL[r], rank: ROLE_RANK[r] })),
    permissions: PERMISSION_KEYS.map((p) => ({
      key: p,
      label: def(p).label,
      group: def(p).group,
      roles: Object.fromEntries(
        ROLES.map((r) => {
          const o = ov.find((x) => x.role === r && x.permission === p);
          return [
            r,
            {
              granted: eff[r].has(p),
              byDefault: def(p).defaults.includes(r),
              changeable: r !== 'test_lead' && (eff[r].has(p) || (def(p).grantable as readonly string[]).includes(r)),
              changed: o ? { at: o.changed_at, reason: o.reason } : null,
            },
          ];
        }),
      ) as Record<
        Role,
        { granted: boolean; byDefault: boolean; changeable: boolean; changed: { at: string; reason: string } | null }
      >,
    })),
    history: (
      db
        .prepare(
          `SELECT c.*, u.display_name FROM permission_change c JOIN app_user u ON u.user_id = c.changed_by
           ORDER BY c.change_id DESC LIMIT 200`,
        )
        .all() as {
        change_id: number;
        role: Role;
        permission: string;
        granted: number;
        was_granted: number;
        changed_at: string;
        reason: string;
        display_name: string;
      }[]
    ).map((h) => ({
      changeId: h.change_id,
      role: h.role,
      permission: h.permission,
      label: isPermission(h.permission) ? def(h.permission).label : h.permission,
      granted: !!h.granted,
      at: h.changed_at,
      by: h.display_name,
      reason: h.reason,
    })),
  };
}
