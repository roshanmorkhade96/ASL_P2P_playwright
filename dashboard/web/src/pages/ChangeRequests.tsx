// v2 Phase 3: change requests. An approved plan or case is locked; anyone with change.request asks for a change with a
// reason (and, if they like, the new text); a Test Lead approves or rejects it. Approving writes a new version that
// goes through approval again; the old version stays readable. The server enforces every rule shown here.
import { GitPullRequestArrow, Lock, Pencil, ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { ChangeRequestInfo, ChangeRequestsView, ChangeRequestStatus, RequirementDetail } from '@shared/types';
import { DiffView } from '../components/DiffView';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader, Select, type BadgeTone } from '../components/ui/primitives';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLifecycleReload } from '../lib/live';
import { cn, formatDateTime } from '../lib/utils';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));
const textArea = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3';

const STATUS: Record<ChangeRequestStatus, { tone: BadgeTone; label: string }> = {
  open: { tone: 'warning', label: 'Open' },
  approved: { tone: 'good', label: 'Approved' },
  rejected: { tone: 'critical', label: 'Rejected' },
  withdrawn: { tone: 'neutral', label: 'Withdrawn' },
};

const ROLE: Record<string, string> = { test_lead: 'Test Lead', senior_qa: 'Senior QA', tester: 'Tester' };

/**
 * Edit entry point for the Plan or a Case. Routes through RequestChange so the audit trail, lock-after-approval
 * rule and "writes a new version that needs approval again" flow all stay exactly as they are. The button is only
 * shown to users who may raise a change request.
 */
export function EditArtifactButton({
  reqId,
  kind,
  artifactId,
  version,
  contentHash,
  content,
  onDone,
}: {
  reqId: string;
  kind: 'plan' | 'case';
  artifactId: string;
  version: number;
  contentHash: string;
  content: string;
  onDone?: () => void;
}) {
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  if (!can('change.request')) return null;
  if (!editing) {
    return (
      <Button size="sm" onClick={() => setEditing(true)}>
        <Pencil className="h-4 w-4" aria-hidden /> Edit
      </Button>
    );
  }
  return (
    <RequestChange
      reqId={reqId}
      kind={kind}
      artifactId={artifactId}
      version={version}
      contentHash={contentHash}
      content={content}
      onDone={onDone}
      openAsEditor
      onClose={() => setEditing(false)}
    />
  );
}

/** "Locked" marker for an approved plan or case. */
export function LockedNote({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-ink-2">
      <Lock className="h-4 w-4" aria-hidden /> This {what} is approved and locked. Changes go through a change request.
    </p>
  );
}

/** Button + form to raise a change request on one plan or case version. */
export function RequestChange({
  reqId,
  kind,
  artifactId,
  version,
  contentHash,
  content,
  onDone,
  openAsEditor,
  onClose,
}: {
  reqId: string;
  kind: 'plan' | 'case';
  artifactId: string;
  version: number;
  contentHash: string;
  /** The current text without Status / Approved (what the proposal replaces). */
  content: string;
  onDone?: () => void;
  /** When set, the form opens at mount with "Propose the new text" checked. */
  openAsEditor?: boolean;
  /** Called when the user closes the form (Cancel or Send). */
  onClose?: () => void;
}) {
  const { can } = useAuth();
  const [open, setOpen] = useState(!!openAsEditor);
  const [reason, setReason] = useState('');
  const [propose, setPropose] = useState(!!openAsEditor);
  // Track the content the editor was seeded from, so a new `content` reseeds `proposed` without an effect.
  const [seed, setSeed] = useState(content);
  const [proposed, setProposed] = useState(content);
  if (openAsEditor && content !== seed) {
    setSeed(content);
    setProposed(content);
  }
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  if (!can('change.request')) return null;
  const subject = kind === 'plan' ? `the plan (version ${version})` : `${artifactId} (version ${version})`;
  const close = () => {
    setOpen(false);
    onClose?.();
  };
  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setOpen(true)}>
          <GitPullRequestArrow className="h-4 w-4" aria-hidden /> Request a change
        </Button>
        {sent && <span className="text-sm text-good-ink">CR-{sent} raised. See the Change requests tab.</span>}
      </div>
    );
  return (
    <form
      className="space-y-2 rounded-md border border-border p-3"
      aria-label={`Request a change to ${subject}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return setError('Say why the change is needed.');
        setBusy(true);
        setError(null);
        apiPost<{ crId: number }>(`/api/requirements/${reqId}/change-requests`, {
          kind,
          artifactId,
          contentHash,
          reason,
          proposedContent: propose ? proposed : null,
        })
          .then((r) => {
            setSent(r.crId);
            setOpen(false);
            setReason('');
            setPropose(false);
            onDone?.();
            onClose?.();
          })
          .catch((err: unknown) => setError(errText(err)))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm font-medium">Request a change to {subject}</p>
      <label className="block text-sm">
        <span className="mb-1 block text-ink-2">Reason (required)</span>
        <textarea
          className={cn(textArea, 'h-20')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={4000}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={propose} onChange={(e) => setPropose(e.target.checked)} />
        Propose the new text (otherwise the agent rewrites it after approval)
      </label>
      {propose && (
        <>
          <label className="block text-sm">
            <span className="mb-1 block text-ink-2">
              Proposed text{kind === 'case' ? ` (keep the "### ${artifactId} — …" heading)` : ''}; leave out Status and
              Approved
            </span>
            <textarea
              className={cn(textArea, 'h-64 font-mono text-xs')}
              value={proposed}
              onChange={(e) => setProposed(e.target.value)}
              maxLength={100_000}
            />
          </label>
          <DiffView before={content} after={proposed} beforeLabel={`version ${version}`} afterLabel="your proposal" />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-critical-ink">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Sending…' : 'Send request'}
        </Button>
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RequestCard({ cr, reqId, onDone }: { cr: ChangeRequestInfo; reqId: string; onDone: () => void }) {
  const { auth, can } = useAuth();
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = auth?.user?.userId === cr.requestedByUserId;
  const post = (path: string, body: object) => {
    setBusy(true);
    setError(null);
    apiPost(`/api/requirements/${reqId}/change-requests/${cr.crId}/${path}`, body)
      .then(() => {
        setComment('');
        onDone();
      })
      .catch((err: unknown) => setError(errText(err)))
      .finally(() => setBusy(false));
  };
  const subject = cr.kind === 'plan' ? 'Test plan' : `Case ${cr.artifactId}`;
  return (
    <Card>
      <CardHeader
        title={`CR-${cr.crId} · ${subject} · version ${cr.baseVersion}`}
        subtitle={`Raised by ${cr.requestedBy} (${ROLE[cr.requestedByRole] ?? cr.requestedByRole}) · ${formatDateTime(cr.requestedAt)}`}
        actions={<Badge tone={STATUS[cr.status].tone}>{STATUS[cr.status].label}</Badge>}
      />
      <CardBody className="space-y-3 text-sm">
        <p>
          <span className="text-ink-2">Reason: </span>
          {cr.reason}
        </p>
        {cr.proposedContent !== null && cr.baseContent !== null ? (
          <DiffView
            before={cr.baseContent}
            after={cr.proposedContent}
            beforeLabel={`version ${cr.baseVersion}`}
            afterLabel="proposal"
          />
        ) : cr.proposedContent !== null ? (
          <pre className="max-h-80 overflow-auto rounded-md bg-surface-2 p-2 text-xs whitespace-pre-wrap">
            {cr.proposedContent}
          </pre>
        ) : (
          <p className="text-ink-2">
            No text proposed: if approved, the {cr.kind === 'plan' ? 'planner' : 'case writer'} makes the change (
            <code>{cr.kind === 'plan' ? `/plan-requirement ${reqId}` : `/write-cases ${reqId}`}</code>), reading the
            reason from the plan&apos;s review history.
          </p>
        )}
        {cr.outdated && (
          <p role="alert" className="rounded-md bg-warning/10 p-2 text-warning-ink">
            The {cr.kind === 'plan' ? 'plan' : 'case'} changed after this request was raised. It can only be rejected or
            withdrawn; raise a new one on the current version.
          </p>
        )}
        {cr.status !== 'open' && (
          <p className="text-ink-2">
            {STATUS[cr.status].label} by {cr.decidedBy ?? '—'}
            {cr.decidedAt ? ` · ${formatDateTime(cr.decidedAt)}` : ''}
            {cr.resultVersion ? ` · wrote version ${cr.resultVersion}` : ''}
            {cr.decisionComment ? ` · “${cr.decisionComment}”` : ''}
          </p>
        )}
        {cr.status === 'open' && (can('change.decide') || mine) && (
          <div className="space-y-2 border-t border-border pt-3">
            {can('change.decide') && (
              <label className="block">
                <span className="mb-1 block text-ink-2">Comment (required to reject)</span>
                <textarea
                  className={cn(textArea, 'h-16')}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={4000}
                />
              </label>
            )}
            {error && (
              <p role="alert" className="text-critical-ink">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {can('change.decide') && (
                <>
                  <Button
                    variant="primary"
                    disabled={busy || cr.outdated}
                    onClick={() => post('decision', { decision: 'approve', comment })}
                  >
                    <ThumbsUp className="h-4 w-4" aria-hidden /> Approve CR-{cr.crId}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      comment.trim()
                        ? post('decision', { decision: 'reject', comment })
                        : setError('Say why you reject it.')
                    }
                  >
                    <ThumbsDown className="h-4 w-4" aria-hidden /> Reject
                  </Button>
                </>
              )}
              {mine && (
                <Button variant="ghost" disabled={busy} onClick={() => post('withdraw', {})}>
                  <Undo2 className="h-4 w-4" aria-hidden /> Withdraw
                </Button>
              )}
            </div>
            {can('change.decide') && (
              <p className="text-xs text-ink-3">
                Approving writes a new version (
                {cr.kind === 'plan' ? 'Status Draft, or Changes requested without text' : 'Status Needs-update'}) and
                sends the {cr.kind === 'plan' ? 'plan' : 'case'} back for approval. The old version stays readable.
              </p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function ChangesPanel({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const state = useApi<ChangeRequestsView>(`/api/requirements/${detail.reqId}/change-requests`);
  useLifecycleReload(state.reload, detail.reqId);
  const [show, setShow] = useState<'open' | 'all'>('open');
  return (
    <AsyncView state={state}>
      {(v) => {
        const list = v.requests.filter((r) => show === 'all' || r.status === 'open');
        return (
          <div className="space-y-4">
            <Card>
              <CardHeader
                title="Change requests"
                subtitle="Approved plans and cases are locked. A change is requested here with a reason, and a Test Lead approves or rejects it. Every request and decision is kept."
                actions={
                  <div className="flex items-center gap-2">
                    <Freshness state={state} />
                    <Select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as 'open' | 'all')}>
                      <option value="open">Open ({v.counts.open})</option>
                      <option value="all">All ({v.requests.length})</option>
                    </Select>
                  </div>
                }
              />
              <CardBody className="text-sm text-ink-2">
                {v.counts.open} open · {v.counts.approved} approved · {v.counts.rejected} rejected ·{' '}
                {v.counts.withdrawn} withdrawn. Raise a request from the Test plan or Test cases tab.
              </CardBody>
            </Card>
            {list.length === 0 ? (
              <EmptyState title={show === 'open' ? 'No open change requests' : 'No change requests yet'} />
            ) : (
              list.map((cr) => (
                <RequestCard
                  key={cr.crId}
                  cr={cr}
                  reqId={detail.reqId}
                  onDone={() => {
                    state.reload();
                    onDone();
                  }}
                />
              ))
            )}
          </div>
        );
      }}
    </AsyncView>
  );
}
