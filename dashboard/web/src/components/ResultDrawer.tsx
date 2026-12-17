import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ResultDetail, RunArtifact } from '@shared/types';
import { apiGetText, useApi } from '../lib/api';
import { href } from '../lib/router';
import { formatDateTime, formatDuration } from '../lib/utils';
import { ResultBadge } from './badges';
import { AsyncView } from './states';
import { Badge, Button, Table, Td, Th } from './ui/primitives';

function H({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-5 mb-1.5 text-xs font-semibold tracking-wide text-ink-2 uppercase">{children}</h3>;
}

const formatBytes = (n: number | null) =>
  n === null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

function TextArtifact({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    apiGetText(url, ctrl.signal)
      .then(setText)
      .catch((e: unknown) => {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      });
    return () => ctrl.abort();
  }, [url]);
  if (error) return <p className="text-xs text-critical-ink">{error}</p>;
  if (text === null) return <p className="text-xs text-ink-2">Loading…</p>;
  return <pre className="max-h-80 overflow-auto rounded-md bg-surface-2 p-3 text-xs whitespace-pre-wrap">{text}</pre>;
}

function Artifact({ a }: { a: RunArtifact }) {
  const [open, setOpen] = useState(false);
  if (!a.available || !a.url)
    return (
      <li className="text-sm text-ink-3">
        {a.kind}: {a.name} — no longer on disk (the next test run removes allure-results/)
      </li>
    );
  return (
    <li className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{a.kind}</Badge>
        <span className="font-mono text-xs">{a.location}</span>
        <span className="text-xs text-ink-3">{formatBytes(a.sizeBytes)}</span>
        {a.kind === 'trace' ? (
          <a className="inline-flex items-center gap-1 text-xs text-accent hover:underline" href={a.url} download>
            <Download className="h-3.5 w-3.5" aria-hidden /> Download
          </a>
        ) : a.kind === 'error-context' ? (
          <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide' : 'Show'}
          </Button>
        ) : null}
      </div>
      {a.kind === 'screenshot' && (
        <a href={a.url} target="_blank" rel="noreferrer noopener">
          <img
            src={a.url}
            alt={`Screenshot ${a.name}`}
            className="max-h-72 rounded-md border border-border"
            loading="lazy"
          />
        </a>
      )}
      {a.kind === 'video' && (
        <video src={a.url} controls className="max-h-72 rounded-md border border-border" preload="metadata" />
      )}
      {a.kind === 'trace' && (
        <p className="text-xs text-ink-2">
          Open locally: <code className="rounded bg-surface-2 px-1">npx playwright show-trace {a.location}</code>
        </p>
      )}
      {a.kind === 'error-context' && open && <TextArtifact url={a.url} />}
    </li>
  );
}

export function ResultDrawer({ runId, resultId, onClose }: { runId: string; resultId: number; onClose: () => void }) {
  const state = useApi<ResultDetail>(`/api/test-runs/${encodeURIComponent(runId)}/results/${resultId}`);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} aria-hidden />
      <aside
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-3xl flex-col border-l border-border bg-surface shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label="Test result"
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-3">
          <span className="truncate text-xs text-ink-2">Result in run {runId}</span>
          <Button size="icon" variant="ghost" className="ml-auto" onClick={onClose} aria-label="Close result">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <AsyncView state={state}>
            {(r) => (
              <div>
                <h2 className="mt-3 text-lg font-semibold">{r.title}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <ResultBadge status={r.status} flaky={r.flaky} />
                  <Badge tone="neutral">{r.project}</Badge>
                  {r.tags.map((t) => (
                    <Badge key={t} tone="muted">
                      @{t.replace(/^@/, '')}
                    </Badge>
                  ))}
                </div>
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-ink-2">Case</dt>
                  <dd>
                    {r.caseId ? (
                      <a className="text-accent hover:underline" href={href('/cases', { id: r.caseId })}>
                        {r.caseId}
                      </a>
                    ) : (
                      'No case ID in the title'
                    )}
                  </dd>
                  <dt className="text-ink-2">Spec</dt>
                  <dd className="font-mono text-xs">{r.specFile ?? '—'}</dd>
                  <dt className="text-ink-2">Duration</dt>
                  <dd>{formatDuration(r.durationMs)}</dd>
                  <dt className="text-ink-2">Attempts</dt>
                  <dd>{r.attempts}</dd>
                </dl>

                {(r.errorMessage || r.errorTrace) && (
                  <>
                    <H>Error</H>
                    {r.errorMessage && <p className="text-sm font-medium text-critical-ink">{r.errorMessage}</p>}
                    {r.errorTrace && (
                      <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-surface-2 p-3 text-xs whitespace-pre-wrap">
                        {r.errorTrace}
                      </pre>
                    )}
                  </>
                )}

                <H>Evidence</H>
                {r.artifacts.length === 0 ? (
                  <p className="text-sm text-ink-2">No attachments recorded for this result.</p>
                ) : (
                  <ul className="space-y-3">
                    {r.artifacts.map((a) => (
                      <Artifact key={a.artifactId} a={a} />
                    ))}
                  </ul>
                )}

                <H>Attempts</H>
                <Table aria-label="Attempts">
                  <thead>
                    <tr>
                      <Th>Started</Th>
                      <Th>Status</Th>
                      <Th className="text-right">Duration</Th>
                      <Th>Error</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.attemptList.map((a) => (
                      <tr key={a.uuid}>
                        <Td className="text-xs whitespace-nowrap">{formatDateTime(a.startedAt)}</Td>
                        <Td>
                          <ResultBadge status={a.status} />
                        </Td>
                        <Td className="text-right text-xs tabular-nums">{formatDuration(a.durationMs)}</Td>
                        <Td className="text-xs">{a.errorMessage}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>

                <H>History of this test in recorded runs</H>
                <ul className="space-y-1 text-sm">
                  {r.history.map((h) => (
                    <li key={h.runId} className="flex items-center gap-2">
                      <ResultBadge status={h.status} />
                      <a className="text-accent hover:underline" href={href('/runs', { run: h.runId })}>
                        {formatDateTime(h.startedAt)}
                      </a>
                      {h.attempts > 1 && <span className="text-xs text-ink-3">{h.attempts} attempts</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </AsyncView>
        </div>
      </aside>
    </>
  );
}
