// Settings → Roles and permissions. Everyone can see what each role may do; a Test Lead changes it, one box at a time,
// with a reason. The server refuses anything outside the rules (approvals never to a Tester, Test Lead always all).
import { Check, Minus, ShieldCheck } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { PermissionMatrix, UserRole } from '@shared/types';
import { AsyncView, Freshness } from './states';
import { Badge, Button, Card, CardBody, CardHeader, Table, Td, Th } from './ui/primitives';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, formatDateTime } from '../lib/utils';

interface Pending {
  role: UserRole;
  permission: string;
  label: string;
  granted: boolean;
}

export function RolesAndPermissions() {
  const { can, auth } = useAuth();
  const state = useApi<PermissionMatrix>('/api/governance/permissions');
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const manage = can('permissions.manage');

  const save = () => {
    if (!pending) return;
    if (!reason.trim()) return setError('Give a reason for the change.');
    setBusy(true);
    setError(null);
    apiPost('/api/governance/permissions', {
      role: pending.role,
      permission: pending.permission,
      granted: pending.granted,
      reason,
    })
      .then(() => {
        setPending(null);
        setReason('');
        state.reload();
        // a change to one's own role applies at once
        if (auth?.user && auth.user.role === pending.role) window.location.reload();
      })
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : String(err)))
      .finally(() => setBusy(false));
  };

  return (
    <Card>
      <CardHeader
        title="Roles and permissions"
        subtitle="Test Lead → Senior QA → Tester. What each role may do, checked by the server on every change. A Test Lead always has every permission; approvals never go to a Tester."
        actions={<Freshness state={state} />}
      />
      <CardBody className="space-y-4">
        <AsyncView state={state}>
          {(m) => {
            const groups = [...new Set(m.permissions.map((p) => p.group))];
            return (
              <>
                <Table>
                  <thead>
                    <tr>
                      <Th>Permission</Th>
                      {m.roles.map((r) => (
                        <Th key={r.role} className="text-center">
                          {r.label}
                        </Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <Fragment key={g}>
                        <tr>
                          <td
                            colSpan={m.roles.length + 1}
                            className="bg-surface-2 px-3 py-1 text-xs font-semibold text-ink-2"
                          >
                            {g}
                          </td>
                        </tr>
                        {m.permissions
                          .filter((p) => p.group === g)
                          .map((p) => (
                            <tr key={p.key}>
                              <Td>
                                {p.label}
                                <span className="block font-mono text-xs text-ink-3">{p.key}</span>
                              </Td>
                              {m.roles.map((r) => {
                                const cell = p.roles[r.role];
                                const name = `${p.label} for ${r.label}`;
                                return (
                                  <Td key={r.role} className="text-center">
                                    {manage && cell.changeable ? (
                                      <input
                                        type="checkbox"
                                        aria-label={name}
                                        checked={cell.granted}
                                        onChange={(e) =>
                                          setPending({
                                            role: r.role,
                                            permission: p.key,
                                            label: name,
                                            granted: e.target.checked,
                                          })
                                        }
                                      />
                                    ) : cell.granted ? (
                                      <Check className="mx-auto h-4 w-4 text-good-ink" aria-label={`${name}: yes`} />
                                    ) : (
                                      <Minus className="mx-auto h-4 w-4 text-ink-3" aria-label={`${name}: no`} />
                                    )}
                                    {cell.granted !== cell.byDefault && (
                                      <span
                                        className="block text-[10px] text-warning-ink"
                                        title={
                                          cell.changed
                                            ? `${formatDateTime(cell.changed.at)}: ${cell.changed.reason}`
                                            : undefined
                                        }
                                      >
                                        changed
                                      </span>
                                    )}
                                  </Td>
                                );
                              })}
                            </tr>
                          ))}
                      </Fragment>
                    ))}
                  </tbody>
                </Table>

                {pending && (
                  <div
                    className="space-y-2 rounded-md border border-border p-3 text-sm"
                    role="group"
                    aria-label="Confirm change"
                  >
                    <p>
                      {pending.granted ? 'Give' : 'Take away'} <strong>{pending.label}</strong>. It applies to everyone
                      with that role at once and is recorded in the audit log.
                    </p>
                    <label className="block">
                      <span className="mb-1 block text-ink-2">Reason (required)</span>
                      <textarea
                        className="h-16 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={1000}
                      />
                    </label>
                    {error && (
                      <p role="alert" className="text-critical-ink">
                        {error}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button variant="primary" disabled={busy} onClick={save}>
                        <ShieldCheck className="h-4 w-4" aria-hidden /> {busy ? 'Saving…' : 'Save change'}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setPending(null);
                          setError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
                {!manage && (
                  <p className="text-sm text-ink-2">
                    {auth?.user
                      ? 'Only a Test Lead can change permissions.'
                      : 'Sign in as a Test Lead to change permissions.'}
                  </p>
                )}

                {m.people && (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">People</h3>
                    <ul className="flex flex-wrap gap-2 text-sm">
                      {m.people.map((p) => (
                        <li key={p.userId}>
                          <Badge tone={p.role === 'test_lead' ? 'good' : 'neutral'}>
                            {p.displayName} · {m.roles.find((r) => r.role === p.role)?.label}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-ink-3">
                      Accounts and roles are changed on the command line only: <code>npm run dashboard:users</code>.
                    </p>
                  </div>
                )}

                <div>
                  <h3 className="mb-2 text-sm font-semibold">Permission changes</h3>
                  {m.history.length === 0 ? (
                    <p className="text-sm text-ink-2">None: every role has its default permissions.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {m.history.map((h) => (
                        <li key={h.changeId} className={cn('border-b border-border pb-1 last:border-0')}>
                          <span className="font-medium">{h.by}</span> {h.granted ? 'gave' : 'took away'} “{h.label}”{' '}
                          {h.granted ? 'to' : 'from'} {m.roles.find((r) => r.role === h.role)?.label} ·{' '}
                          <span className="text-ink-3">{formatDateTime(h.at)}</span>
                          <span className="block text-ink-2">{h.reason}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            );
          }}
        </AsyncView>
      </CardBody>
    </Card>
  );
}
