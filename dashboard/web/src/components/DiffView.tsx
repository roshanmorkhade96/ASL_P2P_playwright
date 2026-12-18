// Shows the line changes between two texts, unified (one column) or side by side. Removed lines are red with "−",
// added lines green with "+": the signs and the screen-reader labels carry the meaning, not the colour alone.
import { useMemo } from 'react';
import { diffCounts, lineDiff, sideBySide, type DiffLine } from '../lib/diff';
import { cn } from '../lib/utils';

export type DiffMode = 'unified' | 'split';

const sign = (k: DiffLine['kind']) => (k === 'add' ? '+' : k === 'del' ? '−' : ' ');
const tone = (k: DiffLine['kind'] | 'none') =>
  cn(
    k === 'add' && 'bg-good/10 text-good-ink',
    k === 'del' && 'bg-critical/10 text-critical-ink',
    k === 'none' && 'bg-border/30',
  );

function Line({ kind, text, no }: { kind: DiffLine['kind']; text: string; no?: number | null }) {
  return (
    <>
      {no !== undefined && (
        <span aria-hidden className="mr-2 inline-block w-8 text-right text-ink-3 select-none">
          {no ?? ''}
        </span>
      )}
      <span aria-hidden className="mr-2 inline-block w-3 select-none">
        {sign(kind)}
      </span>
      {kind === 'add' && <span className="sr-only">Added: </span>}
      {kind === 'del' && <span className="sr-only">Removed: </span>}
      {text || ' '}
    </>
  );
}

export function DiffView({
  before,
  after,
  beforeLabel,
  afterLabel,
  mode = 'unified',
  className,
}: {
  before: string;
  after: string;
  beforeLabel: string;
  afterLabel: string;
  mode?: DiffMode;
  className?: string;
}) {
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  const rows = useMemo(() => (mode === 'split' ? sideBySide(lines) : []), [lines, mode]);
  const { added, removed } = diffCounts(lines);
  return (
    <div className={className}>
      <p className="mb-1 text-xs text-ink-2">
        {beforeLabel} → {afterLabel}:{' '}
        {added || removed ? (
          <>
            <span className="text-good-ink">+{added}</span> <span className="text-critical-ink">−{removed}</span>{' '}
            line(s)
          </>
        ) : (
          'no changes'
        )}
      </p>
      {mode === 'unified' ? (
        <pre
          className="max-h-[32rem] overflow-auto rounded-md border border-border bg-surface-2 text-xs"
          aria-label={`Changes from ${beforeLabel} to ${afterLabel}`}
        >
          {lines.map((l, i) => (
            <div key={i} className={cn('px-2 whitespace-pre-wrap', tone(l.kind))}>
              <Line kind={l.kind} text={l.text} />
            </div>
          ))}
        </pre>
      ) : (
        <div
          role="table"
          aria-label={`Changes from ${beforeLabel} to ${afterLabel}, side by side`}
          className="max-h-[32rem] overflow-auto rounded-md border border-border bg-surface-2 font-mono text-xs"
        >
          <div role="row" className="sticky top-0 grid grid-cols-2 border-b border-border bg-surface text-ink-2">
            <span role="columnheader" className="px-2 py-1">
              {beforeLabel}
            </span>
            <span role="columnheader" className="border-l border-border px-2 py-1">
              {afterLabel}
            </span>
          </div>
          {rows.map((r, i) => (
            <div role="row" key={i} className="grid grid-cols-2">
              <span role="cell" className={cn('px-2 whitespace-pre-wrap', tone(r.left ? r.left.kind : 'none'))}>
                {r.left && <Line kind={r.left.kind} text={r.left.text} no={r.left.no} />}
              </span>
              <span
                role="cell"
                className={cn('border-l border-border px-2 whitespace-pre-wrap', tone(r.right ? r.right.kind : 'none'))}
              >
                {r.right && <Line kind={r.right.kind} text={r.right.text} no={r.right.no} />}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
