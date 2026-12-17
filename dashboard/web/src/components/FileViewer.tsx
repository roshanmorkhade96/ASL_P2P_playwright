import { FileCode2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useApi } from '../lib/api';
import { AsyncView } from './states';
import { Button } from './ui/primitives';

/** Read-only view of an allowlisted repository file (GET /api/repo/file), scrolled to `line`. */
export function FileViewer({ path, line, onClose }: { path: string; line?: number; onClose: () => void }) {
  const state = useApi<{ path: string; content: string }>(`/api/repo/file?path=${encodeURIComponent(path)}`);
  const target = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    target.current?.scrollIntoView({ block: 'center' });
  }, [state.data]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={path}
    >
      <div className="flex max-h-full w-full max-w-5xl flex-col rounded-lg border border-border bg-surface shadow-xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <FileCode2 className="h-4 w-4 text-ink-2" aria-hidden />
          <span className="truncate font-mono text-sm">{path}</span>
          <span className="text-xs text-ink-3">read-only</span>
          <Button size="icon" variant="ghost" className="ml-auto" onClick={onClose} aria-label="Close file">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <AsyncView state={state}>
            {(f) => (
              <table className="w-full font-mono text-xs">
                <tbody>
                  {f.content.split(/\r?\n/).map((l, i) => (
                    <tr
                      key={i}
                      ref={i + 1 === line ? target : undefined}
                      className={i + 1 === line ? 'bg-accent/10' : undefined}
                    >
                      <td className="w-12 pr-3 text-right text-ink-3 select-none">{i + 1}</td>
                      <td className="pr-4 whitespace-pre-wrap">{l}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </AsyncView>
        </div>
      </div>
    </div>
  );
}
