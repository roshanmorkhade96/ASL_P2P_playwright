import path from 'node:path';
import dotenv from 'dotenv';

/** The repository the dashboard reads: the folder above dashboard/. */
export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

/**
 * Same rule as src/config/env.ts: TEST_ENV=qa reads .env.qa first, then .env; shell values win.
 * Values stay in this process; the API only ever reports whether a variable is set.
 */
export function loadEnv(root = REPO_ROOT): void {
  const testEnv = process.env.TEST_ENV;
  dotenv.config({
    path: [testEnv && path.join(root, `.env.${testEnv}`), path.join(root, '.env')].filter((p): p is string => !!p),
    quiet: true,
  });
}

export interface DashboardConfig {
  repoRoot: string;
  host: string;
  port: number;
  dbFile: string;
  /** Required when host is not a loopback address. */
  token: string | null;
  /** Port of the reports server (generated HTML reports get their own origin); undefined = not served. */
  reportsPort?: number;
}

export const isLoopback = (host: string) => ['127.0.0.1', 'localhost', '::1'].includes(host);

export function readConfig(env = process.env, root = REPO_ROOT): DashboardConfig {
  const host = env.DASHBOARD_HOST?.trim() || '127.0.0.1';
  const port = Number(env.DASHBOARD_PORT || 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`DASHBOARD_PORT "${env.DASHBOARD_PORT}" is not a port`);
  const reportsPort = Number(env.DASHBOARD_REPORTS_PORT || port + 1);
  if (!Number.isInteger(reportsPort) || reportsPort < 1 || reportsPort > 65535 || reportsPort === port)
    throw new Error(`DASHBOARD_REPORTS_PORT "${env.DASHBOARD_REPORTS_PORT}" is not a free port next to DASHBOARD_PORT`);
  const token = env.DASHBOARD_TOKEN?.trim() || null;
  if (!isLoopback(host) && (!token || token.length < 16)) {
    throw new Error(
      `DASHBOARD_HOST=${host} exposes the dashboard beyond this machine: set DASHBOARD_TOKEN (16+ characters) first.`,
    );
  }
  return {
    repoRoot: root,
    host,
    port,
    reportsPort,
    dbFile: env.DASHBOARD_DB ? path.resolve(root, env.DASHBOARD_DB) : path.join(root, '.dashboard', 'qa.db'),
    token,
  };
}
