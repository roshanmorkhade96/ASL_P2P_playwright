// People and sign-in. Accounts are created on the command line (server/cli/users.ts); the web app can only sign in
// and out. Passwords: scrypt with a random salt. Sessions: a random cookie whose SHA-256 is stored, so a copy of the
// database does not hold usable sessions.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { effectivePermissions, ROLE_LABEL, ROLES, rolesWith, type Permission, type Role } from './permissions.ts';

export { PERMISSIONS, ROLE_LABEL, ROLES, type Permission, type Role } from './permissions.ts';

export interface SessionUser {
  userId: number;
  username: string;
  displayName: string;
  role: Role;
}

export const USERNAME = /^[a-z][a-z0-9._-]{1,39}$/i;
export const SESSION_COOKIE = 'qa_session';
const SESSION_HOURS = 12;
const MIN_PASSWORD = 10;

// --- passwords ------------------------------------------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password: string): string {
  if (password.length < MIN_PASSWORD) throw new Error(`The password must have at least ${MIN_PASSWORD} characters.`);
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return crypto.timingSafeEqual(got, expected);
}

// A fixed hash to compare against when the username is unknown, so both cases take the same time.
let dummyHash: string | null = null;

// --- accounts -------------------------------------------------------------------------------------------------------
interface UserRow {
  user_id: number;
  username: string;
  display_name: string;
  role: Role;
  password_hash: string;
  created_at: string;
  disabled_at: string | null;
}

const toUser = (r: UserRow): SessionUser => ({
  userId: r.user_id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
});

export function createUser(
  db: Db,
  input: { username: string; displayName: string; role: string; password: string },
): SessionUser {
  const username = input.username.trim();
  const displayName = input.displayName.trim();
  if (!USERNAME.test(username))
    throw new Error('The username must be 2-40 letters, digits, dots, dashes or underscores.');
  if (!displayName || displayName.length > 80) throw new Error('The display name must be 1-80 characters.');
  if (!(ROLES as readonly string[]).includes(input.role))
    throw new Error(`The role must be one of ${ROLES.join(', ')}.`);
  if (db.prepare('SELECT 1 FROM app_user WHERE username = ?').get(username))
    throw new Error(`The username "${username}" is taken.`);
  const info = db
    .prepare('INSERT INTO app_user (username, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, displayName, input.role, hashPassword(input.password), new Date().toISOString());
  return { userId: Number(info.lastInsertRowid), username, displayName, role: input.role as Role };
}

export function listUsers(db: Db): (SessionUser & { createdAt: string; disabled: boolean })[] {
  return (db.prepare('SELECT * FROM app_user ORDER BY role, display_name').all() as unknown as UserRow[]).map((r) => ({
    ...toUser(r),
    createdAt: r.created_at,
    disabled: !!r.disabled_at,
  }));
}

/** Disable or enable an account; disabling also ends its sessions. */
export function setDisabled(db: Db, username: string, disabled: boolean): void {
  const r = db
    .prepare('UPDATE app_user SET disabled_at = ? WHERE username = ?')
    .run(disabled ? new Date().toISOString() : null, username);
  if (!r.changes) throw new Error(`No user "${username}".`);
  if (disabled)
    db.prepare('DELETE FROM user_session WHERE user_id = (SELECT user_id FROM app_user WHERE username = ?)').run(
      username,
    );
}

export function setPassword(db: Db, username: string, password: string): void {
  const r = db
    .prepare('UPDATE app_user SET password_hash = ? WHERE username = ?')
    .run(hashPassword(password), username);
  if (!r.changes) throw new Error(`No user "${username}".`);
  db.prepare('DELETE FROM user_session WHERE user_id = (SELECT user_id FROM app_user WHERE username = ?)').run(
    username,
  );
}

export const userCount = (db: Db) =>
  (db.prepare('SELECT COUNT(*) AS n FROM app_user WHERE disabled_at IS NULL').get() as { n: number }).n;

// --- sign-in ---------------------------------------------------------------------------------------------------------
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Failed sign-ins per username: 5 in a row lock that name for 5 minutes. */
const LOCK_AFTER = 5;
const LOCK_MS = 5 * 60_000;

export class SignIn {
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>();
  private readonly db: Db;
  private readonly now: () => number;
  constructor(db: Db, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  /** Returns the session cookie value and user, or throws 401/429 with a message that does not say which part was wrong. */
  login(usernameIn: unknown, passwordIn: unknown): { token: string; user: SessionUser; expiresAt: string } {
    if (
      typeof usernameIn !== 'string' ||
      typeof passwordIn !== 'string' ||
      usernameIn.length > 40 ||
      passwordIn.length > 200
    )
      throw new HttpError(400, 'username and password are required');
    const key = usernameIn.trim().toLowerCase();
    const f = this.failures.get(key);
    if (f && f.lockedUntil > this.now())
      throw new HttpError(429, 'Too many failed sign-ins for this username. Try again in a few minutes.');
    const row = this.db.prepare('SELECT * FROM app_user WHERE username = ?').get(key) as UserRow | undefined;
    dummyHash ??= hashPassword(crypto.randomBytes(16).toString('hex'));
    const ok = verifyPassword(passwordIn, row?.password_hash ?? dummyHash) && !!row && !row.disabled_at;
    if (!ok || !row) {
      const count = (f && f.lockedUntil <= this.now() && f.count >= LOCK_AFTER ? 0 : (f?.count ?? 0)) + 1;
      this.failures.set(key, { count, lockedUntil: count >= LOCK_AFTER ? this.now() + LOCK_MS : 0 });
      throw new HttpError(401, 'Wrong username or password, or the account is disabled.');
    }
    this.failures.delete(key);
    const token = crypto.randomBytes(32).toString('base64url');
    const created = new Date(this.now());
    const expiresAt = new Date(created.getTime() + SESSION_HOURS * 3600_000).toISOString();
    this.db
      .prepare('INSERT INTO user_session (session_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(sha(token), row.user_id, created.toISOString(), expiresAt);
    this.db.prepare('DELETE FROM user_session WHERE expires_at < ?').run(created.toISOString());
    return { token, user: toUser(row), expiresAt };
  }

  logout(token: string | null): void {
    if (token) this.db.prepare('DELETE FROM user_session WHERE session_hash = ?').run(sha(token));
  }

  /** The user behind a session cookie, or null when it is missing, expired or the account is disabled. */
  userFor(token: string | null): SessionUser | null {
    if (!token || token.length > 100) return null;
    const row = this.db
      .prepare(
        `SELECT u.* FROM user_session s JOIN app_user u ON u.user_id = s.user_id
         WHERE s.session_hash = ? AND s.expires_at > ? AND u.disabled_at IS NULL`,
      )
      .get(sha(token), new Date(this.now()).toISOString()) as UserRow | undefined;
    return row ? toUser(row) : null;
  }
}

export function sessionCookie(req: Request): string | null {
  const c = req.headers.cookie
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${SESSION_COOKIE}=`));
  return c ? decodeURIComponent(c.slice(SESSION_COOKIE.length + 1)) : null;
}

/** Change a person's role; their sessions end so the new role applies at once. */
export function setRole(db: Db, username: string, role: string): void {
  if (!(ROLES as readonly string[]).includes(role)) throw new Error(`The role must be one of ${ROLES.join(', ')}.`);
  const r = db.prepare('UPDATE app_user SET role = ? WHERE username = ?').run(role, username);
  if (!r.changes) throw new Error(`No user "${username}".`);
  db.prepare('DELETE FROM user_session WHERE user_id = (SELECT user_id FROM app_user WHERE username = ?)').run(
    username,
  );
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser | null;
    /** The signed-in person's permissions now (defaults plus a Test Lead's changes). */
    perms?: Set<Permission>;
  }
}

/** The person behind the request being handled, for audit records written deep inside v1 code. */
export const currentUser = new AsyncLocalStorage<SessionUser | null>();

/** Attaches req.user (or null) and req.perms on every request. */
export const attachUser = (signIn: SignIn, db: Db) => (req: Request, _res: Response, next: NextFunction) => {
  const user = signIn.userFor(sessionCookie(req));
  req.user = user;
  req.perms = user ? effectivePermissions(db, user.role) : new Set();
  currentUser.run(user, next);
};

/** 401 without a session, 403 when the person's role lacks the permission. */
export function requirePermission(req: Request, p: Permission, db?: Db): SessionUser {
  const user = req.user;
  if (!user) throw new HttpError(401, 'Sign in first.');
  if (!req.perms?.has(p)) {
    const who = db ? rolesWith(db, p).map((r) => ROLE_LABEL[r]) : [];
    throw new HttpError(
      403,
      `A ${ROLE_LABEL[user.role]} may not do this (${p})${who.length ? `; it needs ${who.join(' or ')}` : ''}.`,
    );
  }
  return user;
}

/**
 * Guard for the v1 actions (run tests, refresh GitHub/Jira, import CI results, check connections). While no account
 * exists the dashboard is the single-user local tool v1 was, and these stay open; once anyone has an account, every
 * one of them needs a signed-in person with the permission.
 */
export const guardAction = (db: Db, p: Permission) => (req: Request, _res: Response, next: NextFunction) => {
  if (userCount(db) > 0) requirePermission(req, p, db);
  next();
};
