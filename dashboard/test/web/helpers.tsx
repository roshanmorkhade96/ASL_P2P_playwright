// Front-end test helpers: a fake dashboard API on window.fetch, a jsdom stand-in for ResizeObserver (Recharts), and
// cleanup between tests. Pages are rendered as they are; only the network is replaced.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A JSON body, a Response, or a function of the call returning either. */
type Handler = unknown;

/** Routes "GET /api/x" or "POST /api/x" (path without query) to a JSON body or a handler; unknown routes answer 404. */
export function mockApi(routes: Record<string, Handler>): Call[] {
  const calls: Call[] = [];
  window.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), 'http://127.0.0.1:4317');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null;
    const call = { method, path: url.pathname + url.search, body };
    calls.push(call);
    const handler = routes[`${method} ${url.pathname}`];
    if (handler === undefined) return Response.json({ error: 'not found' }, { status: 404 });
    const out = typeof handler === 'function' ? (handler as (c: Call) => unknown)(call) : handler;
    return out instanceof Response ? out : Response.json(out);
  }) as typeof fetch;
  return calls;
}

class NoResize {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= NoResize;
  window.location.hash = '';
});
afterEach(() => cleanup());
