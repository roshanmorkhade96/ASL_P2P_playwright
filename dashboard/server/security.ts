import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { isLoopback } from './config.ts';

/**
 * Rejects requests whose Host header is not this machine (or the configured host): stops DNS-rebinding pages from
 * reading the API through the browser. The port is not compared, so the Vite dev proxy works.
 */
export function hostGuard(configuredHost: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const host = (req.headers.host ?? '')
      .replace(/:\d+$/, '')
      .replace(/^\[|\]$/g, '')
      .toLowerCase();
    if (isLoopback(host) || host === configuredHost.toLowerCase()) return next();
    res.status(403).json({ error: 'Host not allowed' });
  };
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Only active when DASHBOARD_TOKEN is set (required for a non-loopback host). Accepts the token as
 * `Authorization: Bearer <token>`, or the cookie set by opening `/?token=<token>` once.
 */
export function tokenGuard(token: string | null) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!token) return next();
    const fromQuery = typeof req.query.token === 'string' ? req.query.token : null;
    if (fromQuery && safeEqual(fromQuery, token) && req.method === 'GET' && !req.path.startsWith('/api/')) {
      res.cookie('qa_token', token, { httpOnly: true, sameSite: 'strict', path: '/' });
      return res.redirect(302, '/');
    }
    const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    const cookie = req.headers.cookie
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith('qa_token='))
      ?.slice('qa_token='.length);
    const given = bearer ?? (cookie ? decodeURIComponent(cookie) : null);
    if (given && safeEqual(given, token)) return next();
    res.status(401).json({ error: 'Dashboard token required' });
  };
}

/** Mutating requests must be same-origin JSON (a cross-site form cannot send application/json without CORS). */
export function writeGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (!req.is('application/json')) return res.status(415).json({ error: 'Content-Type must be application/json' });
  const origin = req.headers.origin;
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return res.status(403).json({ error: 'Bad Origin' });
    }
    const forwarded = req.headers['x-forwarded-host'];
    const hosts = [req.headers.host, ...(Array.isArray(forwarded) ? forwarded : [forwarded])].filter(Boolean);
    if (!hosts.includes(originHost)) return res.status(403).json({ error: 'Cross-origin request refused' });
  }
  next();
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  next();
}

/** Repository folders the dashboard may show as text. Never .env, node_modules, .git or reports. */
export const READABLE_ROOTS = [
  'tests/',
  'src/',
  'test-cases/',
  'requirements/',
  'test-plans/',
  'scripts/',
  'lint/',
  '.claude/agents/',
  '.claude/commands/',
  '.claude/workflow/',
  '.claude/hooks/',
  '.github/workflows/',
];
const READABLE_FILES = [
  'playwright.config.ts',
  'CLAUDE.md',
  'README.md',
  '.mcp.json',
  'package.json',
  'reports/traceability.md',
  'reports/jira-results.json',
];
const READABLE_EXT = /\.(ts|mts|mjs|js|md|json|ya?ml|txt)$/i;
export const MAX_FILE_BYTES = 512 * 1024;

/**
 * Resolve a repo-relative path for reading, or explain why it is refused. Checks the normalised path against the
 * allowlist, then the real path (after symlinks) against the repository root.
 */
export function resolveReadable(
  root: string,
  requested: unknown,
): { file: string; rel: string } | { error: string; status: number } {
  if (typeof requested !== 'string' || !requested || requested.length > 300 || requested.includes('\0'))
    return { error: 'path is required', status: 400 };
  const rel = path.posix.normalize(requested.replace(/\\/g, '/'));
  if (rel.startsWith('/') || rel.startsWith('..') || /^[a-zA-Z]:/.test(rel) || rel.split('/').includes('..'))
    return { error: 'path must be inside the repository', status: 400 };
  const allowed = READABLE_FILES.includes(rel) || READABLE_ROOTS.some((r) => rel.startsWith(r));
  if (!allowed || !READABLE_EXT.test(rel) || /(^|\/)\.env/i.test(rel))
    return { error: 'this file is not readable from the dashboard', status: 403 };
  const full = path.join(root, rel);
  let real: string;
  try {
    real = fs.realpathSync(full);
  } catch {
    return { error: 'file not found', status: 404 };
  }
  const realRoot = fs.realpathSync(root);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep))
    return { error: 'path must be inside the repository', status: 400 };
  const stat = fs.statSync(real);
  if (!stat.isFile()) return { error: 'not a file', status: 400 };
  if (stat.size > MAX_FILE_BYTES) return { error: 'file is too large to show', status: 413 };
  return { file: real, rel };
}
