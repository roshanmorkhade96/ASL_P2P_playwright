// Live updates over Server-Sent Events. EventSource reconnects by itself (the server sends "retry: 3000") and resends
// Last-Event-ID, so the server can send one catch-up update for anything missed while disconnected.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LiveUpdate } from '@shared/types';

export type LiveState = 'connecting' | 'open' | 'reconnecting' | 'unsupported';

interface LiveContext {
  state: LiveState;
  lastSeq: number | null;
  lastUpdateAt: string | null;
  subscribe: (fn: (u: LiveUpdate) => void) => () => void;
  /** Run-history events: a run was recorded, or a run started from the dashboard changed state. */
  subscribeRuns: (fn: (e: RunsEvent) => void) => () => void;
}

export interface RunsEvent {
  kind: string;
  at: string;
  id: string;
}

const Ctx = createContext<LiveContext>({
  state: 'unsupported',
  lastSeq: null,
  lastUpdateAt: null,
  subscribe: () => () => undefined,
  subscribeRuns: () => () => undefined,
});

export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState>(typeof EventSource === 'undefined' ? 'unsupported' : 'connecting');
  const [lastSeq, setLastSeq] = useState<number | null>(null);
  const [lastUpdateAt, setLastUpdateAt] = useState<string | null>(null);
  const listeners = useRef(new Set<(u: LiveUpdate) => void>());
  const runListeners = useRef(new Set<(e: RunsEvent) => void>());
  const seen = useRef(0);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events/stream');
    es.addEventListener('open', () => setState('open'));
    es.addEventListener('error', () => setState('reconnecting'));
    es.addEventListener('hello', (e) => {
      const { seq } = JSON.parse((e as MessageEvent<string>).data) as { seq: number };
      setState('open');
      if (seen.current === 0) seen.current = seq;
      setLastSeq(seq);
    });
    es.addEventListener('update', (e) => {
      const u = JSON.parse((e as MessageEvent<string>).data) as LiveUpdate;
      if (u.seq <= seen.current) return; // already applied (duplicate or replayed)
      seen.current = u.seq;
      setLastSeq(u.seq);
      setLastUpdateAt(u.at);
      for (const fn of listeners.current) fn(u);
    });
    es.addEventListener('runs', (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as RunsEvent;
      for (const fn of runListeners.current) fn(ev);
    });
    return () => es.close();
  }, []);

  // Stable, so subscribers are not torn down (and their pending reloads cancelled) on every update.
  const subscribe = useCallback((fn: (u: LiveUpdate) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);
  const subscribeRuns = useCallback((fn: (e: RunsEvent) => void) => {
    runListeners.current.add(fn);
    return () => {
      runListeners.current.delete(fn);
    };
  }, []);
  const value = useMemo(
    () => ({ state, lastSeq, lastUpdateAt, subscribe, subscribeRuns }),
    [state, lastSeq, lastUpdateAt, subscribe, subscribeRuns],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLive = () => useContext(Ctx);

/** Call `reload` (debounced) whenever new agent events are ingested. */
export function useLiveReload(reload: () => void, delayMs = 400) {
  const { subscribe } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () =>
      subscribe(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          latest.current();
        }, delayMs);
      }),
    [subscribe, delayMs],
  );
  // Cancel a pending reload only when the component goes away.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
}

/** Call `reload` (debounced) when a run is recorded or a dashboard run changes state. */
export function useRunsReload(reload: () => void, delayMs = 300) {
  const { subscribeRuns } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () =>
      subscribeRuns(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          latest.current();
        }, delayMs);
      }),
    [subscribeRuns, delayMs],
  );
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
}
