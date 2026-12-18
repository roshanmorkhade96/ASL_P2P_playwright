// v2 Phase 9: link a failure group or a case to a defect (a Jira key or a URL), or remove a link. The server checks who
// may do it (defect.link) and records every change with the person's name; nothing is created in Jira.
import { Bug, Link2, X } from 'lucide-react';
import { useState } from 'react';
import { apiPost, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Badge, Button, Input } from './ui/primitives';

export function DefectRef({ value, url }: { value: string; url?: string | null }) {
  const link = url ?? (/^https?:\/\//.test(value) ? value : null);
  const text = value.length > 48 ? `${value.slice(0, 45)}…` : value;
  return link ? (
    <a className="font-mono text-xs text-accent hover:underline" href={link} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <span className="font-mono text-xs">{text}</span>
  );
}

type Target = { targetKind: 'signature'; signatureId: number } | { targetKind: 'case'; caseId: string };

export function DefectLinks({
  target,
  defects,
  onChange,
}: {
  target: Target;
  defects: { ref: string; via: 'failure' | 'case' }[];
  onChange: () => void;
}) {
  const { auth, can } = useAuth();
  const [adding, setAdding] = useState(false);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = !!auth?.user && can('defect.link');

  const send = async (action: 'link' | 'unlink', defectRef: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/defects/links', { ...target, action, defectRef, note: note || undefined });
      setAdding(false);
      setRef('');
      setNote('');
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Bug className="h-3 w-3 text-ink-3" aria-hidden />
        {defects.length === 0 ? (
          <span className="text-ink-3">No defect linked</span>
        ) : (
          defects.map((d) => (
            <Badge
              key={d.ref}
              tone="neutral"
              title={d.via === 'case' ? 'Linked to one of its cases' : 'Linked to this failure'}
            >
              <DefectRef value={d.ref} />
              {d.via === 'case' && <span className="text-ink-3">(case)</span>}
              {allowed && (target.targetKind === 'case' || d.via === 'failure') && (
                <button
                  className="cursor-pointer text-ink-3 hover:text-critical-ink"
                  aria-label={`Unlink ${d.ref}`}
                  disabled={busy}
                  onClick={() => void send('unlink', d.ref)}
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              )}
            </Badge>
          ))
        )}
        {allowed && !adding && (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Link2 className="h-3 w-3" aria-hidden /> Link defect
          </Button>
        )}
        {!auth?.user && <span className="text-ink-3">· sign in to link a defect</span>}
      </div>
      {adding && (
        <form
          className="flex flex-wrap items-center gap-2"
          aria-label="Link a defect"
          onSubmit={(e) => {
            e.preventDefault();
            void send('link', ref);
          }}
        >
          <Input
            aria-label="Defect (Jira key or URL)"
            placeholder="ABC-123 or https://…"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            className="h-8 w-56"
          />
          <Input
            aria-label="Note (optional)"
            placeholder="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="h-8 w-64"
          />
          <Button size="sm" variant="primary" type="submit" disabled={busy || !ref.trim()}>
            Link
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-xs text-critical-ink">
          {error}
        </p>
      )}
    </div>
  );
}
