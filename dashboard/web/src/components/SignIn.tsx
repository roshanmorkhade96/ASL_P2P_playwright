// Header sign-in control: a button that opens a small form, or the signed-in name, role and Sign out.
import { LogIn, LogOut, UserRound, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { apiPost, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Input } from './ui/primitives';

export function SignInDialog({ onClose }: { onClose: () => void }) {
  const { auth, reload } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/auth/login', { username, password });
      reload();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-24" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[calc(100vh-7rem)] w-full max-w-sm flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center border-b border-border px-4 py-3">
          <h2 id={titleId} className="text-sm font-semibold">
            Sign in to QA Command Center
          </h2>
          <button className="ml-auto cursor-pointer p-1 text-ink-2" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {auth && !auth.accountsExist ? (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4 text-sm text-ink-2">
            <p>No accounts exist yet. A person on this machine creates them on the command line:</p>
            <pre className="rounded-md bg-surface-2 p-2 text-xs break-all whitespace-pre-wrap text-ink">
              npm run dashboard:users -- add &lt;username&gt; --name "&lt;name&gt;" --role test_lead
            </pre>
            <p>Roles: test_lead, senior_qa, tester.</p>
          </div>
        ) : (
          <form className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" onSubmit={(e) => void submit(e)}>
            <label className="block text-sm">
              <span className="mb-1 block text-ink-2">Username</span>
              <Input
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-ink-2">Password</span>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-critical-ink">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              <LogIn className="h-4 w-4" aria-hidden /> {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export function UserMenu() {
  const { auth, reload } = useAuth();
  const [open, setOpen] = useState(false);
  if (!auth) return null;
  if (!auth.user)
    return (
      <>
        <Button size="sm" onClick={() => setOpen(true)}>
          <LogIn className="h-4 w-4" aria-hidden /> Sign in
        </Button>
        {open && <SignInDialog onClose={() => setOpen(false)} />}
      </>
    );
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <UserRound className="h-4 w-4 text-ink-2" aria-hidden />
      <span className="hidden sm:inline">
        <span className="font-medium text-ink">{auth.user.displayName}</span>
        <span className="text-ink-2"> · {auth.user.roleLabel}</span>
      </span>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Sign out"
        title="Sign out"
        onClick={() => {
          void apiPost('/api/auth/logout').finally(reload);
        }}
      >
        <LogOut className="h-4 w-4" />
      </Button>
    </span>
  );
}
