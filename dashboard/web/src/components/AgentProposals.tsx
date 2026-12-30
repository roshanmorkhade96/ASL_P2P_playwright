// Agent proposals in the UI: what a dashboard-started generator or healer run handed to people (the automation plan,
// fixes, changed locators, cases to mark Automated). A person decides each one on exactly what is shown; the server
// applies an approved edit or case status. Nothing here approves anything by itself.
import { AlertTriangle, Check, FileCode, ListChecks, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import type { AgentProposalInfo, AgentProposalsView, AgentProposalStatus } from '@shared/types';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAgentRunsReload, useLifecycleReload } from '../lib/live';
import { href } from '../lib/router';
import { formatDateTime } from '../lib/utils';
import { DiffView } from './DiffView';
import { Badge, Button, type BadgeTone } from './ui/primitives';

const STATUS: Record<AgentProposalStatus, { tone: BadgeTone; label: string }> = {
  pending: { tone: 'warning', label: 'Waiting for a decision' },
  approved: { tone: 'good', label: 'Approved' },
  applied: { tone: 'good', label: 'Approved and applied' },
  rejected: { tone: 'neutral', label: 'Rejected' },
  changes_requested: { tone: 'warning', label: 'Changes requested' },
  invalid: { tone: 'critical', label: 'Invalid' },
};

const KIND = {
  automation_plan: { icon: ListChecks, label: 'Automation plan (Gate 2)' },
  edit: { icon: Wrench, label: 'Edit' },
  case_status: { icon: Check, label: 'Mark case Automated' },
} as const;

const CATEGORY: Record<string, string> = {
  locator: 'locator fix',
  'test-logic': 'test logic fix',
  'expected-value': 'expected value change',
  'app-defect': 'app defect',
  fixme: 'mark test.fixme',
  fail: 'mark test.fail (app defect)',
  plan: 'changed locator from the approved plan',
};

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));

function Decide({ p, onDone }: { p: AgentProposalInfo; onDone: () => void }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = (decision: 'approve' | 'reject' | 'request_changes') => {
    if (decision !== 'approve' && !comment.trim()) {
      setError('Say why in the note: the agent reads it on its next run.');
      return;
    }
    setBusy(decision);
    setError(null);
    apiPost(`/api/agent-proposals/${p.proposalId}/decision`, {
      decision,
      comment: comment.trim() || undefined,
      contentHash: p.contentHash,
    })
      .then(onDone)
      .catch((err: unknown) => setError(errText(err)))
      .finally(() => setBusy(null));
  };
  const approveLabel =
    p.kind === 'automation_plan' ? 'Approve plan' : p.kind === 'case_status' ? 'Mark Automated' : 'Apply this change';
  return (
    <div className="space-y-2 border-t border-border pt-2">
      <label className="block text-xs">
        <span className="text-ink-2">Note (required to reject or request changes)</span>
        <textarea
          className="mt-1 w-full rounded-md border border-border bg-surface p-2 text-sm"
          rows={2}
          maxLength={4000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-critical-ink">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!!busy || !!p.problem} onClick={() => decide('approve')}>
          <Check className="h-4 w-4" aria-hidden /> {busy === 'approve' ? 'Saving…' : approveLabel}
        </Button>
        {p.kind === 'automation_plan' && (
          <Button disabled={!!busy} onClick={() => decide('request_changes')}>
            Request changes
          </Button>
        )}
        <Button disabled={!!busy} onClick={() => decide('reject')}>
          <X className="h-4 w-4" aria-hidden /> Reject
        </Button>
      </div>
      {p.kind === 'edit' && (
        <p className="text-xs text-ink-2">
          Applying writes this change to the file in the working tree. It is not staged: review it in Code Changes &amp;
          Review afterwards (quality run, then approve).
        </p>
      )}
    </div>
  );
}

function Proposal({ p, canDecide, onDone }: { p: AgentProposalInfo; canDecide: boolean; onDone: () => void }) {
  const K = KIND[p.kind];
  return (
    <li className="space-y-2 rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <K.icon className="h-4 w-4 text-ink-2" aria-hidden />
        <span className="font-semibold">{p.title}</span>
        <Badge tone="neutral">{K.label}</Badge>
        {p.category && (
          <Badge tone={p.category === 'app-defect' ? 'critical' : 'neutral'}>
            {CATEGORY[p.category] ?? p.category}
          </Badge>
        )}
        <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
        <span className="ml-auto text-xs text-ink-3">
          #{p.proposalId} · {p.command} · {formatDateTime(p.createdAt)}
        </span>
      </div>
      {p.status === 'invalid' && p.statusReason && (
        <p className="rounded-md bg-critical-tint p-2 text-xs text-critical-ink">
          The dashboard refused it: {p.statusReason}
        </p>
      )}
      {p.problem && (
        <p className="flex gap-2 rounded-md bg-warning-tint p-2 text-xs text-warning-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> It can no longer be applied as written:{' '}
          {p.problem}. Reject it, or run the agent again.
        </p>
      )}
      {p.reason && <p className="text-ink-2">{p.reason}</p>}
      {p.evidence && (
        <p className="text-xs text-ink-2">
          <span className="font-medium text-ink">Evidence:</span> {p.evidence}
        </p>
      )}
      {(p.caseIds.length > 0 || p.affects.length > 0) && (
        <p className="text-xs text-ink-2">
          {p.caseIds.length > 0 && <>Cases: {p.caseIds.join(', ')}. </>}
          {p.affects.length > 0 && <>Also affects: {p.affects.join(', ')}.</>}
        </p>
      )}
      {p.changedLocators.length > 0 && (
        <div className="rounded-md bg-warning-tint p-2 text-xs text-warning-ink">
          <p className="font-medium">Changes existing locator(s) that other specs may use:</p>
          <ul className="mt-1 list-disc pl-5 font-mono">
            {p.changedLocators.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      )}
      {p.kind === 'automation_plan' && p.body && (
        <pre className="max-h-[32rem] overflow-auto rounded-md bg-surface-2 p-3 text-xs whitespace-pre-wrap">
          {p.body}
        </pre>
      )}
      {p.kind === 'edit' && p.oldText !== null && p.newText !== null && (
        <div>
          {p.filePath && (
            <p className="mb-1 flex items-center gap-1 text-xs">
              <FileCode className="h-3.5 w-3.5" aria-hidden />
              <a
                className="font-mono text-accent hover:underline"
                href={href('/code', { req: p.reqId, file: p.filePath })}
              >
                {p.filePath}
              </a>
            </p>
          )}
          <DiffView
            before={p.oldText}
            after={p.newText}
            beforeLabel="Now"
            afterLabel="Proposed"
            className="max-h-96 overflow-auto rounded-md bg-surface-2 p-2 font-mono text-xs"
          />
        </div>
      )}
      {p.kind === 'case_status' && (
        <p className="text-xs">
          Set <span className="font-mono">{p.caseId}</span> to <strong>Automated</strong>, automated in{' '}
          <span className="font-mono">{p.filePath}</span>.
        </p>
      )}
      {p.decidedBy && (
        <p className="text-xs text-ink-2">
          {STATUS[p.status].label} by {p.decidedBy}
          {p.decidedAt ? ` on ${formatDateTime(p.decidedAt)}` : ''}
          {p.comment ? `: ${p.comment}` : ''}
        </p>
      )}
      {p.status === 'pending' &&
        (canDecide ? (
          <Decide p={p} onDone={onDone} />
        ) : (
          <p className="text-xs text-ink-2">A Test Lead (or a role with code.review) decides this.</p>
        ))}
    </li>
  );
}

/** The proposals of one run, or of a requirement (pending first). */
export function AgentProposals({
  reqId,
  agentRunId,
  emptyText,
}: {
  reqId: string;
  agentRunId?: string;
  emptyText?: string;
}) {
  const query = agentRunId ? `agentRunId=${encodeURIComponent(agentRunId)}` : `reqId=${encodeURIComponent(reqId)}`;
  const state = useApi<AgentProposalsView>(`/api/agent-proposals?${query}&limit=100`);
  useAgentRunsReload(state.reload, reqId, 300);
  useLifecycleReload(state.reload, reqId);
  if (state.error) return <p className="text-sm text-critical-ink">{state.error.message}</p>;
  if (!state.data) return <p className="text-sm text-ink-2">Loading…</p>;
  const list = [...state.data.proposals].sort(
    (a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.proposalId - a.proposalId,
  );
  if (!list.length) return emptyText ? <p className="text-sm text-ink-2">{emptyText}</p> : null;
  const pending = list.filter((p) => p.status === 'pending');
  const decided = list.filter((p) => p.status !== 'pending');
  return (
    <div className="space-y-2">
      {pending.length > 0 && (
        <ul className="space-y-2">
          {pending.map((p) => (
            <Proposal key={p.proposalId} p={p} canDecide={state.data!.canDecide} onDone={state.reload} />
          ))}
        </ul>
      )}
      {decided.length > 0 && (
        <details className="text-sm" open={pending.length === 0 && !!agentRunId}>
          <summary className="cursor-pointer text-xs text-ink-2">Decided or invalid ({decided.length})</summary>
          <ul className="mt-2 space-y-2">
            {decided.map((p) => (
              <Proposal key={p.proposalId} p={p} canDecide={false} onDone={state.reload} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
