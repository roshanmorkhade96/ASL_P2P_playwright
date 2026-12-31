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
  /** Requirement Studio events: a requirement was created, versioned, edited, paused, resumed or cancelled. */
  subscribeLifecycle: (fn: (e: LifecycleEvent) => void) => () => void;
  /** Manual-validation events: a sample, an assignment, a result, evidence, a decision or a policy change. */
  subscribeManual: (fn: (e: { kind: string; at: string }) => void) => () => void;
  /** New notifications were recorded. */
  subscribeNotifications: (fn: (e: { kind: string; at: string; created: number }) => void) => () => void;
  /** Agent runs started from the dashboard: started, progressed (new log lines) or ended. */
  subscribeAgents: (fn: (e: AgentRunEvent) => void) => () => void;
}

export interface AgentRunEvent {
  kind: string;
  at: string;
  id: string;
  reqId: string;
}

export interface LifecycleEvent {
  kind: string;
  at: string;
  reqId: string;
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
  subscribeLifecycle: () => () => undefined,
  subscribeManual: () => () => undefined,
  subscribeNotifications: () => () => undefined,
  subscribeAgents: () => () => undefined,
});

export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState>(typeof EventSource === 'undefined' ? 'unsupported' : 'connecting');
  const [lastSeq, setLastSeq] = useState<number | null>(null);
  const [lastUpdateAt, setLastUpdateAt] = useState<string | null>(null);
  const listeners = useRef(new Set<(u: LiveUpdate) => void>());
  const runListeners = useRef(new Set<(e: RunsEvent) => void>());
  const lifecycleListeners = useRef(new Set<(e: LifecycleEvent) => void>());
  const manualListeners = useRef(new Set<(e: { kind: string; at: string }) => void>());
  const notificationListeners = useRef(new Set<(e: { kind: string; at: string; created: number }) => void>());
  const agentListeners = useRef(new Set<(e: AgentRunEvent) => void>());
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
    es.addEventListener('lifecycle', (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as LifecycleEvent;
      for (const fn of lifecycleListeners.current) fn(ev);
    });
    es.addEventListener('manual', (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as { kind: string; at: string };
      for (const fn of manualListeners.current) fn(ev);
    });
    es.addEventListener('notifications', (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as { kind: string; at: string; created: number };
      for (const fn of notificationListeners.current) fn(ev);
    });
    es.addEventListener('agents', (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as AgentRunEvent;
      for (const fn of agentListeners.current) fn(ev);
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
  const subscribeLifecycle = useCallback((fn: (e: LifecycleEvent) => void) => {
    lifecycleListeners.current.add(fn);
    return () => {
      lifecycleListeners.current.delete(fn);
    };
  }, []);
  const subscribeManual = useCallback((fn: (e: { kind: string; at: string }) => void) => {
    manualListeners.current.add(fn);
    return () => {
      manualListeners.current.delete(fn);
    };
  }, []);
  const subscribeNotifications = useCallback((fn: (e: { kind: string; at: string; created: number }) => void) => {
    notificationListeners.current.add(fn);
    return () => {
      notificationListeners.current.delete(fn);
    };
  }, []);
  const subscribeAgents = useCallback((fn: (e: AgentRunEvent) => void) => {
    agentListeners.current.add(fn);
    return () => {
      agentListeners.current.delete(fn);
    };
  }, []);
  const value = useMemo(
    () => ({
      state,
      lastSeq,
      lastUpdateAt,
      subscribe,
      subscribeRuns,
      subscribeLifecycle,
      subscribeManual,
      subscribeNotifications,
      subscribeAgents,
    }),
    [
      state,
      lastSeq,
      lastUpdateAt,
      subscribe,
      subscribeRuns,
      subscribeLifecycle,
      subscribeManual,
      subscribeNotifications,
      subscribeAgents,
    ],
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

/** Call `reload` (debounced) when a requirement changes (any requirement, or only `reqId`). */
export function useLifecycleReload(reload: () => void, reqId?: string | null, delayMs = 250) {
  const { subscribeLifecycle } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribeLifecycle((e) => {
      if (reqId && e.reqId !== reqId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => latest.current(), delayMs);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [subscribeLifecycle, reqId, delayMs]);
}

/** Call `reload` (debounced) when anything in manual validation changes. */
export function useManualReload(reload: () => void, delayMs = 250) {
  const { subscribeManual } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribeManual(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => latest.current(), delayMs);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [subscribeManual, delayMs]);
}

/** Call `reload` (debounced) when new notifications are recorded. */
export function useNotificationsReload(reload: () => void, delayMs = 250) {
  const { subscribeNotifications } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribeNotifications(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => latest.current(), delayMs);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [subscribeNotifications, delayMs]);
}

/** Call `reload` (debounced) when an agent run started from the dashboard changes (any run, or only `reqId`'s). */
export function useAgentRunsReload(reload: () => void, reqId?: string | null, delayMs = 300) {
  const { subscribeAgents } = useLive();
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribeAgents((e) => {
      if (reqId && e.reqId !== reqId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => latest.current(), delayMs);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [subscribeAgents, reqId, delayMs]);
}
