// Segmented bar of result statuses (dataviz: status colours are reserved for state, 2px surface gaps between
// segments, a legend with counts, so identity never depends on colour alone). Hover shows each segment's count.
import type { StatusCounts } from '@shared/types';
import { cn } from '../lib/utils';

export const STATUS_SEGMENTS = [
  { key: 'passed', label: 'Passed', color: 'var(--good)' },
  { key: 'failed', label: 'Failed', color: 'var(--critical)' },
  { key: 'broken', label: 'Broken', color: 'var(--serious)' },
  { key: 'skipped', label: 'Skipped / did not run', color: 'var(--ink-3)' },
] as const;

export function StatusBar({ counts, className, label }: { counts: StatusCounts; className?: string; label: string }) {
  const total = counts.passed + counts.failed + counts.broken + counts.skipped;
  if (!total)
    return <div className={cn('h-2.5 rounded bg-surface-2', className)} aria-label={`${label}: no results`} />;
  return (
    <div
      className={cn('flex h-2.5 gap-[2px] overflow-hidden rounded', className)}
      role="img"
      aria-label={`${label}: ${STATUS_SEGMENTS.map((s) => `${counts[s.key]} ${s.label.toLowerCase()}`).join(', ')}`}
    >
      {STATUS_SEGMENTS.filter((s) => counts[s.key] > 0).map((s) => (
        <div
          key={s.key}
          className="h-full first:rounded-l last:rounded-r"
          style={{ width: `${(counts[s.key] / total) * 100}%`, background: s.color, minWidth: 3 }}
          title={`${s.label}: ${counts[s.key]}`}
        />
      ))}
    </div>
  );
}

export function StatusLegend({ counts }: { counts?: StatusCounts }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {STATUS_SEGMENTS.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
          {counts && <span className="font-medium text-ink tabular-nums">{counts[s.key]}</span>}
        </li>
      ))}
      {counts && counts.flaky > 0 && (
        <li className="inline-flex items-center gap-1.5">
          Flaky (passed on retry) <span className="font-medium text-ink tabular-nums">{counts.flaky}</span>
        </li>
      )}
    </ul>
  );
}
