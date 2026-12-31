// v2 Phase 8: the final release decision for a requirement or a suite. Technical readiness is shown above it (the
// ReleasePanel); this records the separate, human decision. The server decides who may record it and refuses an
// approval unless it computes READY FOR RELEASE itself; the buttons only reflect that.
import { CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { ManualScopeKind, ReleaseApprovalInfo, ReleaseApprovalState } from '@shared/types';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { formatDateTime } from '../lib/utils';
import { AsyncView } from './states';
import { Badge, Button, type BadgeTone } from './ui/primitives';

export const APPROVAL_TONE: Record<ReleaseApprovalState, BadgeTone> = {
  approved: 'good',
  pending: 'warning',
  not_ready: 'muted',
  rejected: 'critical',
  outdated: 'warning',
};

export function ApprovalBadge({ state, label }: { state: ReleaseApprovalState; label: string }) {
  const Icon = state === 'approved' ? ShieldCheck : state === 'rejected' ? XCircle : ShieldAlert;
  return (
    <Badge tone={APPROVAL_TONE[state]}>
      <Icon className="h-3 w-3" aria-hidden />
      {label}
    </Badge>
  );
}

const build = (ref: string | null, no: number | null) =>
  !ref ? 'no build' : no ? `build #${no} (${ref.slice(0, 7)})` : `build ${ref.slice(0, 7)}`;

function DecisionForm({ info, onDone }: { info: ReleaseApprovalInfo; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (decision: 'approve' | 'reject') => {
    setBusy(decision);
    setError(null);
    try {
      await apiPost('/api/release/decisions', {
        scopeKind: info.scopeKind,
        scopeId: info.scopeId,
        decision,
        reason,
        confirm: decision === 'approve' ? confirm : undefined,
      });
      setReason('');
      setConfirm(false);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The decision could not be recorded.');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <label className="block text-sm">
        Reason {info.can.approve ? '(optional for an approval, required for a rejection)' : '(required)'}
        <textarea
          className="mt-1 block w-full rounded-md border border-border bg-surface p-2 text-sm"
          rows={2}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {info.can.approve && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          <span>
            I approve the release of {info.scopeId} on {build(info.build?.ref ?? null, info.build?.no ?? null)}, which
            is {info.readiness.label}
            {info.readiness.exceptions.length
              ? ` with ${info.readiness.exceptions.length} authorized exception(s)`
              : ''}
            .
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {info.can.approve && (
          <Button size="sm" variant="primary" disabled={!confirm || !!busy} onClick={() => void send('approve')}>
            <CheckCircle2 className="h-4 w-4" aria-hidden /> {busy === 'approve' ? 'Recording…' : 'Approve release'}
          </Button>
        )}
        {info.can.reject && (
          <Button
            size="sm"
            variant="outline"
            disabled={reason.trim().length < 10 || !!busy}
            onClick={() => void send('reject')}
          >
            <XCircle className="h-4 w-4" aria-hidden /> {busy === 'reject' ? 'Recording…' : 'Reject release'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-critical-ink">
          {error}
        </p>
      )}
    </div>
  );
}

export function ReleaseApprovalPanel({ kind, id }: { kind: ManualScopeKind; id: string }) {
  const state = useApi<ReleaseApprovalInfo>(`/api/release?kind=${kind}&id=${encodeURIComponent(id)}`);
  useRunsReload(state.reload);
  useManualReload(state.reload);
  useLifecycleReload(state.reload, kind === 'requirement' ? id : undefined);
  return (
    <section aria-label="Final release approval" className="space-y-2">
      <p className="text-sm text-ink-2">Final release approval</p>
      <AsyncView state={state}>
        {(info) => (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ApprovalBadge state={info.state} label={info.label} />
              <span className="text-sm text-ink-2">{info.detail}</span>
            </div>
            {info.current?.reason && (
              <p className="text-sm text-ink-2">
                “{info.current.reason}” — {info.current.decidedBy}, {formatDateTime(info.current.decidedAt)}
              </p>
            )}
            {info.lockedReason ? (
              <p className="text-xs text-ink-3">{info.lockedReason}</p>
            ) : (
              (info.can.approve || info.can.reject) && <DecisionForm info={info} onDone={state.reload} />
            )}
            {info.history.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-ink-2">Decision history ({info.history.length})</summary>
                <ul className="mt-1 space-y-1">
                  {info.history.map((h) => (
                    <li key={h.decisionId} className="text-ink-2">
                      <Badge tone={h.decision === 'approved' ? 'good' : 'critical'}>{h.decision}</Badge> {h.decidedBy},{' '}
                      {formatDateTime(h.decidedAt)}, on {build(h.buildRef, h.buildNo)} while {h.readinessLabel}
                      {h.exceptionCount ? ` (${h.exceptionCount} exception(s))` : ''}
                      {h.reason ? `: ${h.reason}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </AsyncView>
    </section>
  );
}
