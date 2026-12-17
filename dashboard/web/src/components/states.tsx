// Loading, error, empty, stale and not-yet-available states, used by every page.
import { AlertTriangle, Clock, Inbox, Loader2, Plug, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { STALE_AFTER_MS, useNow, type ApiState } from '../lib/api';
import { formatTime } from '../lib/utils';
import { Button } from './ui/primitives';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 p-6 text-sm text-ink-2">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-3 rounded-lg border border-critical/40 bg-critical/8 p-4 text-sm"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-critical-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">Could not load this data</p>
        <p className="mt-0.5 text-ink-2">{message}</p>
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <Inbox className="h-6 w-6 text-ink-3" aria-hidden />
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="max-w-md text-sm text-ink-2">{children}</div>}
    </div>
  );
}

/** A capability that is not available yet, said plainly (never shown as zero). */
export function NotAvailable({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-md border border-dashed border-border bg-surface-2/50 p-4 text-sm">
      <Plug className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
      <div>
        <p className="font-medium text-ink">{title}</p>
        <div className="mt-0.5 text-ink-2">{children}</div>
      </div>
    </div>
  );
}

/** "Updated 10:42:01 · Refresh", with stale and refresh-failed warnings. */
export function Freshness({ state }: { state: Pick<ApiState<unknown>, 'fetchedAt' | 'loading' | 'error' | 'reload'> }) {
  const now = useNow();
  const stale = state.fetchedAt !== null && now - state.fetchedAt > STALE_AFTER_MS;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
      {state.error && state.fetchedAt && (
        <span className="inline-flex items-center gap-1 text-critical-ink" role="alert">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Refresh failed ({state.error.message}); showing data
          from {formatTime(state.fetchedAt)}
        </span>
      )}
      {!state.error && stale && (
        <span className="inline-flex items-center gap-1 text-warning-ink">
          <Clock className="h-3.5 w-3.5" aria-hidden /> Stale
        </span>
      )}
      {state.fetchedAt && <span>Updated {formatTime(state.fetchedAt)}</span>}
      <Button size="sm" variant="ghost" onClick={state.reload} disabled={state.loading} aria-label="Refresh">
        <RefreshCw className={state.loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden /> Refresh
      </Button>
    </div>
  );
}

/** Standard wrapper: first load -> Loading, failure with no data -> ErrorState, otherwise children(data). */
export function AsyncView<T>({ state, children }: { state: ApiState<T>; children: (data: T) => ReactNode }) {
  if (state.data !== null) return <>{children(state.data)}</>;
  if (state.error) return <ErrorState message={state.error.message} onRetry={state.reload} />;
  return <Loading />;
}
