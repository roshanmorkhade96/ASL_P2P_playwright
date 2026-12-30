// Scheduled CI update: refresh + import at start and every interval, one import at a time, audited, never throws.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CiAutoSync, CiLock, ciAutoSyncMinutes, type CiAutoSyncDeps } from '../server/ci/auto-sync.ts';
import type { CiImportResult } from '../shared/types.ts';

const result = (n: number, outcome: CiImportResult['outcome'] = 'imported'): CiImportResult => ({
  ciRunId: n,
  runId: `gha:${n}:1`,
  workflow: 'Daily regression',
  url: null,
  createdAt: null,
  outcome,
  results: outcome === 'imported' ? 14 : 0,
  message: '',
});

function make(over: Partial<CiAutoSyncDeps> = {}) {
  const audits: [string, string | null, string | null, string | null][] = [];
  const imported: CiImportResult[][] = [];
  const deps: CiAutoSyncDeps = {
    minutes: 60,
    configured: async () => ({ ok: true, reason: null, repo: 'acme/qa' }),
    refresh: vi.fn(async () => ({ ok: true, message: '3 runs' })),
    importBatch: vi.fn(async () => [result(1), result(2, 'no-artifacts')]),
    lock: new CiLock(),
    audit: (...a) => audits.push(a),
    onImported: (r) => imported.push(r),
    ...over,
  };
  return { sync: new CiAutoSync(deps), deps, audits, imported };
}

afterEach(() => vi.useRealTimers());

describe('ciAutoSyncMinutes', () => {
  it('defaults to 60, honours the interval (15+), and is off with DASHBOARD_CI_SYNC=off', () => {
    expect(ciAutoSyncMinutes({})).toBe(60);
    expect(ciAutoSyncMinutes({ DASHBOARD_CI_SYNC_MINUTES: '30' })).toBe(30);
    expect(ciAutoSyncMinutes({ DASHBOARD_CI_SYNC_MINUTES: '1' })).toBe(60);
    expect(ciAutoSyncMinutes({ DASHBOARD_CI_SYNC_MINUTES: 'x' })).toBe(60);
    expect(ciAutoSyncMinutes({ DASHBOARD_CI_SYNC: 'OFF' })).toBeNull();
  });
});

describe('CiAutoSync.runOnce', () => {
  it('refreshes, imports, audits as the scheduled actor and reports the imported runs', async () => {
    const { sync, deps, audits, imported } = make();
    const r = await sync.runOnce();
    expect(r.ok).toBe(true);
    expect(r.message).toBe('1 of 2 workflow run(s) imported (14 results)');
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(audits.map((a) => [a[0], a[2]])).toEqual([
      ['github.sync', 'ok'],
      ['ci.import', 'ok'],
    ]);
    expect(imported).toHaveLength(1);
    expect(deps.lock.busy).toBe(false);
    expect(sync.info()).toMatchObject({ intervalMinutes: 60, lastOk: true, lastMessage: r.message });
  });

  it('keeps importing full batches (capped), and records nothing to import quietly', async () => {
    const full = Array.from({ length: 20 }, (_, i) => result(i));
    const importBatch = vi.fn(async () => full);
    const { sync } = make({ importBatch });
    await sync.runOnce();
    expect(importBatch).toHaveBeenCalledTimes(5);

    const none = make({ importBatch: vi.fn(async () => []) });
    const r = await none.sync.runOnce();
    expect(r.message).toBe('no new workflow runs');
    expect(none.audits.map((a) => a[0])).toEqual(['github.sync']);
    expect(none.imported).toHaveLength(0);
  });

  it('skips when GitHub is not set up or an import is running, and stops after a failed refresh', async () => {
    const off = make({ configured: async () => ({ ok: false, reason: 'GITHUB_TOKEN is not set', repo: null }) });
    expect(await off.sync.runOnce()).toMatchObject({ ok: false, message: 'GITHUB_TOKEN is not set' });
    expect(off.deps.refresh).not.toHaveBeenCalled();

    const busy = make();
    busy.deps.lock.busy = true;
    expect((await busy.sync.runOnce()).message).toMatch(/already running/);
    expect(busy.deps.refresh).not.toHaveBeenCalled();
    expect(busy.deps.lock.busy).toBe(true);

    const failed = make({ refresh: async () => ({ ok: false, message: 'HTTP 401' }) });
    expect(await failed.sync.runOnce()).toMatchObject({ ok: false, message: 'refresh failed: HTTP 401' });
    expect(failed.deps.importBatch).not.toHaveBeenCalled();
    expect(failed.audits.map((a) => [a[0], a[2]])).toEqual([['github.sync', 'error']]);
    expect(failed.deps.lock.busy).toBe(false);
  });

  it('never throws, and releases the lock when an import throws', async () => {
    const { sync, deps } = make({
      importBatch: async () => {
        throw new Error('network down\nstack');
      },
    });
    expect(await sync.runOnce()).toMatchObject({ ok: false, message: 'network down' });
    expect(deps.lock.busy).toBe(false);
  });
});

describe('CiAutoSync schedule', () => {
  it('runs shortly after start, then every interval, until stopped', async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => ({ ok: true, message: 'ok' }));
    const { sync } = make({ refresh, importBatch: async () => [], startDelayMs: 1000, minutes: 60 });
    sync.start();
    expect(sync.info().nextAt).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    sync.stop();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(sync.info().nextAt).toBeNull();
  });
});
