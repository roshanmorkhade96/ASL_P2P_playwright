// Pending Push view: shows code-review-approved changes waiting to ship, one card per requirement, with a
// target-branch dropdown and a Create pull request button. A successful create returns the PR URL.
import { CheckCircle2, ExternalLink, GitBranch, GitPullRequest, Plus } from 'lucide-react';
import { useState } from 'react';
import type { PendingPushItem, PendingPushView, PullRequestCreated } from '../../../shared/types';
import { Badge, Button, Card, CardBody, CardHeader, Input } from '../components/ui/primitives';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/utils';

export function PullRequestsPage() {
  const state = useApi<PendingPushView>('/api/pull-requests/pending');
  return (
    <section className="space-y-4">
      <AsyncView state={state}>
        {(v) => (
          <>
            <Card>
              <CardHeader
                title="Pull requests"
                subtitle="Code changes approved in Code Review, grouped by requirement. Pick a target branch and open a pull request through the `gh` CLI. The dashboard never pushes or commits for you."
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <GitBranch className="h-4 w-4 text-ink-2" aria-hidden />
                  <span className="text-ink-2">Source branch</span>
                  <Badge tone={v.sourceBranch ? 'neutral' : 'critical'}>{v.sourceBranch ?? 'detached'}</Badge>
                  {v.headSha && <span className="text-xs text-ink-3">at {v.headSha.slice(0, 7)}</span>}
                  <span className="text-ink-2">·</span>
                  <GhBadge ok={v.ghStatus.ok} message={v.ghStatus.message} />
                </div>
                {!v.ghStatus.ok && (
                  <p role="alert" className="rounded-md bg-critical/10 p-2 text-critical-ink">
                    {v.ghStatus.message}
                  </p>
                )}
              </CardBody>
            </Card>
            {v.items.length === 0 ? (
              <EmptyState title="Nothing waiting to ship">
                No requirement has code changes approved in Code Review on this branch. Review and approve code changes
                first.
              </EmptyState>
            ) : (
              v.items.map((it) => (
                <PendingItemCard key={it.reqId} item={it} view={v} onCreated={() => state.reload()} />
              ))
            )}
          </>
        )}
      </AsyncView>
    </section>
  );
}

function GhBadge({ ok, message }: { ok: boolean; message: string }) {
  return (
    <Badge tone={ok ? 'good' : 'critical'} title={message}>
      gh {ok ? 'ready' : 'not ready'}
    </Badge>
  );
}

function PendingItemCard({
  item,
  view,
  onCreated,
}: {
  item: PendingPushItem;
  view: PendingPushView;
  onCreated: () => void;
}) {
  const { can } = useAuth();
  const canCreate = can('pr.create');
  const [target, setTarget] = useState<string>(
    item.existingPr?.targetBranch ?? view.defaultTarget ?? view.targetBranches[0] ?? '',
  );
  const [title, setTitle] = useState<string>(`${item.reqId} — ${item.title}`);
  const [body, setBody] = useState<string>(defaultBody(item));
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<PullRequestCreated | null>(null);

  const existing = item.existingPr;
  const hasOpenPr = existing && existing.status === 'open';
  const targets = view.targetBranches.filter((b) => b !== item.sourceBranch);

  const submit = () => {
    setBusy(true);
    setError(null);
    apiPost<PullRequestCreated>('/api/pull-requests', {
      reqId: item.reqId,
      targetBranch: target,
      title,
      body,
      draft,
    })
      .then((r) => {
        setCreated(r);
        onCreated();
      })
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Card>
      <CardHeader
        title={`${item.reqId} — ${item.title}`}
        subtitle={`${item.files.length} approved file(s) ready to ship from ${item.sourceBranch ?? 'detached HEAD'}.`}
      />
      <CardBody className="space-y-3 text-sm">
        <ul className="divide-y divide-border rounded-md border border-border">
          {item.files.map((f) => (
            <li key={f.path} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <Badge tone={f.changeType === 'added' ? 'good' : f.changeType === 'deleted' ? 'critical' : 'neutral'}>
                {f.changeType}
              </Badge>
              <code className="font-mono text-xs">{f.path}</code>
              <span className="ml-auto text-xs text-ink-3">
                approved by {f.approvedBy ?? 'unknown'}
                {f.approvedAt && ` on ${formatDateTime(f.approvedAt)}`}
              </span>
            </li>
          ))}
        </ul>
        {hasOpenPr && existing?.url && (
          <p className="flex items-center gap-2 rounded-md bg-surface-2 p-2 text-ink-2">
            <GitPullRequest className="h-4 w-4" aria-hidden />
            An open pull request already exists on <code className="font-mono">{existing.targetBranch}</code>:
            <a
              href={existing.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary-ink underline"
            >
              #{existing.prNumber ?? '?'} <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        )}
        {created ? (
          <div className="flex items-center gap-2 rounded-md bg-good/10 p-2 text-good-ink">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            Opened PR #{created.prNumber ?? '?'} to <code className="font-mono">{created.targetBranch}</code>:
            <a
              href={created.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary-ink underline"
            >
              {created.url} <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </div>
        ) : (
          !hasOpenPr && (
            <div className="grid gap-2 md:grid-cols-2">
              <TargetBranchField
                target={target}
                setTarget={setTarget}
                targets={targets}
                canCreate={canCreate}
                busy={busy}
                sourceBranch={item.sourceBranch}
                onBranchCreated={onCreated}
              />
              <label className="block text-sm md:col-span-2">
                <span className="mb-1 block text-ink-2">Title</span>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canCreate || busy} />
              </label>
              <label className="block text-sm md:col-span-2">
                <span className="mb-1 block text-ink-2">Body</span>
                <textarea
                  rows={6}
                  className="w-full rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  disabled={!canCreate || busy}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-2 md:col-span-2">
                <input
                  type="checkbox"
                  checked={draft}
                  onChange={(e) => setDraft(e.target.checked)}
                  disabled={!canCreate || busy}
                />
                Open as a draft pull request
              </label>
              {error && (
                <p role="alert" className="text-sm text-critical-ink md:col-span-2">
                  {error}
                </p>
              )}
              <div className="md:col-span-2">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!canCreate || !target || busy || !view.ghStatus.ok}
                  onClick={submit}
                >
                  <GitPullRequest className="h-4 w-4" aria-hidden /> {busy ? 'Opening…' : 'Open pull request'}
                </Button>
                {!canCreate && (
                  <p className="mt-1 text-xs text-ink-3">
                    Only a signed-in Test Lead (or a role granted pr.create) can open a pull request.
                  </p>
                )}
              </div>
            </div>
          )
        )}
      </CardBody>
    </Card>
  );
}

function TargetBranchField({
  target,
  setTarget,
  targets,
  canCreate,
  busy,
  sourceBranch,
  onBranchCreated,
}: {
  target: string;
  setTarget: (v: string) => void;
  targets: string[];
  canCreate: boolean;
  busy: boolean;
  sourceBranch: string | null;
  onBranchCreated: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [base, setBase] = useState('main');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const datalistId = `branches-${sourceBranch ?? 'detached'}`;
  const exists = targets.includes(target);
  const create = () => {
    setCreateBusy(true);
    setCreateError(null);
    apiPost<{ name: string }>('/api/pull-requests/branches', { name: target, base })
      .then(() => {
        setCreating(false);
        onBranchCreated();
      })
      .catch((e: unknown) => setCreateError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setCreateBusy(false));
  };
  return (
    <div className="block text-sm md:col-span-2">
      <span className="mb-1 block text-ink-2">Target branch</span>
      <div className="flex flex-wrap items-start gap-2">
        <Input
          list={datalistId}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="main"
          disabled={!canCreate || busy || createBusy}
          className="min-w-[14rem] flex-1"
        />
        <datalist id={datalistId}>
          {targets.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        {target && !exists && !creating && (
          <Button size="sm" disabled={!canCreate || busy} onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> Create "{target}"
          </Button>
        )}
      </div>
      {!exists && target && (
        <p className="mt-1 text-xs text-ink-3">
          {creating
            ? `Will create remote branch ${target} from ${base} on origin.`
            : `${target} does not exist on origin yet. Click Create to make it.`}
        </p>
      )}
      {creating && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-xs">
          <span className="text-ink-2">Create from</span>
          <Input
            list={datalistId}
            value={base}
            onChange={(e) => setBase(e.target.value)}
            disabled={createBusy}
            className="min-w-[10rem]"
          />
          <Button variant="primary" size="sm" disabled={createBusy || !base} onClick={create}>
            {createBusy ? 'Creating…' : 'Create branch'}
          </Button>
          <Button size="sm" disabled={createBusy} onClick={() => setCreating(false)}>
            Cancel
          </Button>
          {createError && <span className="w-full text-critical-ink">{createError}</span>}
        </div>
      )}
    </div>
  );
}

function defaultBody(item: PendingPushItem) {
  const lines = [
    `Pull request for ${item.reqId}.`,
    '',
    'Approved files:',
    ...item.files.map((f) => `- [${f.changeType}] ${f.path} — approved by ${f.approvedBy ?? 'unknown'}`),
    '',
    'Opened from the QA Command Center.',
  ];
  return lines.join('\n');
}
