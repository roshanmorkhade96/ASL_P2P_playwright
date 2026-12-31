// Scheduled CI update: refresh the GitHub run list and import the new runs' results, at start and then every hour,
// while the dashboard is running. Reads GitHub only (GET), like the Refresh and Import buttons; every update is
// audited as "System (scheduled)". DASHBOARD_CI_SYNC=off turns it off; DASHBOARD_CI_SYNC_MINUTES changes the interval.
import type { CiAutoSyncInfo, CiImportResult } from '../../shared/types.ts';
import { redact } from '../integrations.ts';

/** One import at a time, shared by the Import button and the scheduled update. */
export class CiLock {
  busy = false;
}

/** A scheduled update imports at most this many runs (in batches of 20); the rest wait for the next one. */
const BATCH = 20;
const MAX_BATCHES = 5;
const MIN_MINUTES = 15;
const DEFAULT_MINUTES = 60;

/** The interval from the environment, or null when the scheduled update is off. */
export function ciAutoSyncMinutes(env: NodeJS.ProcessEnv): number | null {
  if ((env.DASHBOARD_CI_SYNC ?? '').trim().toLowerCase() === 'off') return null;
  const m = Number(env.DASHBOARD_CI_SYNC_MINUTES || DEFAULT_MINUTES);
  return Number.isFinite(m) && m >= MIN_MINUTES ? Math.round(m) : DEFAULT_MINUTES;
}

export interface CiAutoSyncDeps {
  minutes: number;
  /** GitHub is set up (token and repository)? */
  configured: () => Promise<{ ok: boolean; reason: string | null; repo: string | null }>;
  /** Same as Refresh from GitHub. */
  refresh: () => Promise<{ ok: boolean; message: string }>;
  /** Same as Import: up to `limit` pending runs. */
  importBatch: (limit: number) => Promise<CiImportResult[]>;
  lock: CiLock;
  /** Audit record with the scheduled-update actor. */
  audit: (action: string, subject: string | null, newState: string | null, detail: string | null) => void;
  /** Runs were imported: tell open pages. */
  onImported: (results: CiImportResult[]) => void;
  /** Delay before the first update after start (default 10 s, so the start itself stays quick). */
  startDelayMs?: number;
  now?: () => Date;
  log?: (message: string) => void;
}

export class CiAutoSync {
  private timer: NodeJS.Timeout | null = null;
  private lastAt: string | null = null;
  private lastMessage: string | null = null;
  private lastOk: boolean | null = null;
  private nextAt: string | null = null;

  private readonly deps: CiAutoSyncDeps;

  constructor(deps: CiAutoSyncDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.nextAt = new Date(this.now().getTime() + ms).toISOString();
    this.timer = setTimeout(() => {
      void this.runOnce().finally(() => {
        if (this.timer) this.schedule(this.deps.minutes * 60_000);
      });
    }, ms);
    this.timer.unref();
  }

  start() {
    this.schedule(this.deps.startDelayMs ?? 10_000);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.nextAt = null;
  }

  info(): CiAutoSyncInfo {
    return {
      enabled: true,
      intervalMinutes: this.deps.minutes,
      lastAt: this.lastAt,
      lastOk: this.lastOk,
      lastMessage: this.lastMessage,
      nextAt: this.nextAt,
    };
  }

  /** One scheduled update: refresh the run list, then import every new run (up to the cap). Never throws. */
  async runOnce(): Promise<{ ok: boolean; message: string; results: CiImportResult[] }> {
    const done = (ok: boolean, message: string, results: CiImportResult[] = []) => {
      this.lastAt = this.now().toISOString();
      this.lastOk = ok;
      this.lastMessage = message;
      this.deps.log?.(`[dashboard] CI update: ${message}`);
      return { ok, message, results };
    };
    try {
      const st = await this.deps.configured();
      if (!st.ok) return done(false, st.reason ?? 'GitHub is not set up');
      if (this.deps.lock.busy) return done(true, 'an import was already running; trying again next time');
      this.deps.lock.busy = true;
      try {
        const refreshed = await this.deps.refresh();
        this.deps.audit('github.sync', 'github', refreshed.ok ? 'ok' : 'error', refreshed.message);
        if (!refreshed.ok) return done(false, `refresh failed: ${refreshed.message}`);
        const results: CiImportResult[] = [];
        for (let i = 0; i < MAX_BATCHES; i++) {
          const batch = await this.deps.importBatch(BATCH);
          results.push(...batch);
          if (batch.length < BATCH) break;
        }
        const imported = results.filter((r) => r.outcome === 'imported');
        const message = results.length
          ? `${imported.length} of ${results.length} workflow run(s) imported (${imported.reduce((n, r) => n + r.results, 0)} results)`
          : 'no new workflow runs';
        if (results.length) {
          this.deps.audit('ci.import', st.repo, results.some((r) => r.outcome === 'error') ? 'partial' : 'ok', message);
          this.deps.onImported(results);
        }
        return done(true, message, results);
      } finally {
        this.deps.lock.busy = false;
      }
    } catch (err) {
      return done(false, redact((err as Error).message.split('\n')[0].slice(0, 300)));
    }
  }
}
