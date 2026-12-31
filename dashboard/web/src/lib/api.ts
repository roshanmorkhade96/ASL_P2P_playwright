import { useCallback, useEffect, useState } from 'react';

/** Current time, re-read every `intervalMs` (for "stale" and "x min ago" labels). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // not JSON
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: 'application/json' }, signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'The dashboard server is not reachable. Is `npm run dashboard` running?');
  }
  return parse<T>(res);
}

export async function apiPost<T>(path: string, body: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The dashboard server is not reachable.');
  }
  return parse<T>(res);
}

/** After this long, data on screen is marked stale. */
export const STALE_AFTER_MS = 5 * 60_000;

export interface ApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  fetchedAt: number | null;
  reload: () => void;
}

/**
 * GET `path` and keep the last good data when a refresh fails, so the page can say "showing data from …"
 * instead of going blank. `path` null = do nothing.
 */
interface Result<T> {
  key: string | null; // the request (path + reload count) this result answers
  path: string | null;
  data: T | null;
  error: ApiError | null;
  fetchedAt: number | null;
}

export function useApi<T>(path: string | null): ApiState<T> {
  const [nonce, setNonce] = useState(0);
  const key = path === null ? null : `${nonce}:${path}`;
  const [result, setResult] = useState<Result<T>>({ key: null, path: null, data: null, error: null, fetchedAt: null });

  useEffect(() => {
    if (path === null) return;
    const ctrl = new AbortController();
    apiGet<T>(path, ctrl.signal)
      .then((data) => setResult({ key, path, data, error: null, fetchedAt: Date.now() }))
      .catch((err: unknown) => {
        if ((err as Error).name === 'AbortError') return;
        const error = err instanceof ApiError ? err : new ApiError(0, String(err));
        // Keep the last good data for the same resource (shown as stale); never another resource's data.
        setResult((r) => (r.path === path ? { ...r, key, error } : { key, path, data: null, error, fetchedAt: null }));
      });
    return () => ctrl.abort();
  }, [key, path]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const same = result.path === path;
  return {
    data: same ? result.data : null,
    error: same ? result.error : null,
    loading: path !== null && result.key !== key,
    fetchedAt: same ? result.fetchedAt : null,
    reload,
  };
}

/** GET a text resource (served artifacts such as error-context.md). */
export async function apiGetText(path: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(path, { signal });
  if (!res.ok)
    throw new ApiError(
      res.status,
      res.status === 410 ? 'The file is gone: the next test run removed it.' : `HTTP ${res.status}`,
    );
  return res.text();
}
