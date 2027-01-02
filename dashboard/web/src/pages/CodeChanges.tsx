// v2 Phase 4: Code Changes & Review. Every test and page-object file that differs from the last commit, grouped New /
// Modified / Deleted (and, for one requirement, Unchanged), with the agent that wrote it, its cases and requirement, a
// unified or side-by-side diff, its history, and the review decisions. Approving stages exactly the reviewed content
// with git (after a passing quality run); nothing is committed, pushed or merged. The server checks every rule.
import { CheckCircle2, FileCode2, Loader2, MessageSquare, Play, ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type {
  CodeChangeFile,
  CodeChangesView,
  CodeFileDetail,
  CodeReviewStatus,
  QualityCheckStatus,
  QualityRunInfo,
  RequirementAgentCommands,
  RequirementDetail,
  RequirementSummary,
  AutomationView,
} from '@shared/types';
import { DiffView, type DiffMode } from '../components/DiffView';
import { AgentProposals } from '../components/AgentProposals';
import { AgentCommandControl } from '../components/AgentRunControl';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Input,
  Select,
  Table,
  Td,
  Th,
  type BadgeTone,
} from '../components/ui/primitives';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CaseStatusBadge } from '../components/badges';
import { CategoryBadge } from './Failures';
import { AgentRuns, CopyCommand } from './RequirementLifecycle';
import { useLifecycleReload, useLiveReload, useRunsReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, formatDuration, timeAgo } from '../lib/utils';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));
const textArea = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3';

export const REVIEW: Record<CodeReviewStatus, { tone: BadgeTone; label: string }> = {
  pending: { tone: 'warning', label: 'Awaiting review' },
  approved: { tone: 'good', label: 'Approved · staged' },
  changes_requested: { tone: 'warning', label: 'Changes requested' },
  rejected: { tone: 'critical', label: 'Rejected' },
  changed_after_approval: { tone: 'warning', label: 'Changed after approval' },
  committed: { tone: 'muted', label: 'Committed' },
};
const CHANGE: Record<CodeChangeFile['changeType'], { tone: BadgeTone; label: string; group: string }> = {
  added: { tone: 'good', label: 'New', group: 'New files' },
  modified: { tone: 'accent', label: 'Modified', group: 'Modified files' },
  deleted: { tone: 'critical', label: 'Deleted', group: 'Deleted files' },
  unchanged: { tone: 'muted', label: 'Unchanged', group: 'Unchanged files' },
};
const CHECK: Record<QualityCheckStatus, { tone: BadgeTone; label: string }> = {
  pending: { tone: 'muted', label: 'Waiting' },
  running: { tone: 'accent', label: 'Running' },
  passed: { tone: 'good', label: 'Passed' },
  failed: { tone: 'critical', label: 'Failed' },
  warning: { tone: 'warning', label: 'Warning' },
  error: { tone: 'critical', label: 'Error' },
  skipped: { tone: 'muted', label: 'Skipped' },
};
const RUN: Record<QualityRunInfo['status'], { tone: BadgeTone; label: string }> = {
  running: { tone: 'accent', label: 'Running' },
  passed: { tone: 'good', label: 'Passed' },
  failed: { tone: 'critical', label: 'Failed' },
  error: { tone: 'critical', label: 'Error' },
};

export function ReviewBadge({ status }: { status: CodeReviewStatus }) {
  return <Badge tone={REVIEW[status].tone}>{REVIEW[status].label}</Badge>;
}

// --- quality checks ----------------------------------------------------------------------------------------------------
export function QualityPanel({
  run,
  running,
  reqId,
  onStarted,
}: {
  run: QualityRunInfo | null;
  running: number | null;
  reqId: string | null;
  onStarted: () => void;
}) {
  const { auth, can } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const allowed = auth ? (auth.accountsExist ? can('quality.run') : true) : false;
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/quality/runs', { reqId });
      onStarted();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title="Quality checks"
        subtitle="Typecheck, lint, test discovery, case mapping, duplicate IDs and framework rules, on the files as they are now. A file can be approved only after its current content passed a run."
        actions={
          allowed ? (
            <Button variant="primary" size="sm" onClick={() => void start()} disabled={busy || running !== null}>
              {running !== null ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Play className="h-4 w-4" aria-hidden />
              )}
              {running !== null ? `Run #${running} in progress` : 'Run quality checks'}
            </Button>
          ) : (
            <span className="text-xs text-ink-2">
              {auth?.user ? 'Your role cannot run the checks.' : 'Sign in to run the checks.'}
            </span>
          )
        }
      />
      <CardBody className="space-y-2">
        {error && (
          <p role="alert" className="text-sm text-critical-ink">
            {error}
          </p>
        )}
        {!run ? (
          <p className="text-sm text-ink-2">No quality run yet. Nothing runs on its own: a person starts each run.</p>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">Run #{run.runId}</span>
              <Badge tone={RUN[run.status].tone}>{RUN[run.status].label}</Badge>
              <span className="text-xs text-ink-2">
                {run.startedBy ? `started by ${run.startedBy}` : 'started before accounts existed'} ·{' '}
                {formatDateTime(run.startedAt)}
                {run.reqId ? ` · ${run.reqId}` : ''} · {run.files.length} changed file(s) checked
              </span>
            </p>
            {run.note && <p className="text-xs text-ink-2">{run.note}</p>}
            <ul className="divide-y divide-border rounded-md border border-border">
              {run.checks.map((c) => (
                <li key={c.key} className="px-3 py-2 text-sm">
                  <button
                    className="flex w-full cursor-pointer flex-wrap items-center gap-2 text-left"
                    aria-expanded={open === c.key}
                    onClick={() => setOpen(open === c.key ? null : c.key)}
                  >
                    <Badge tone={CHECK[c.status].tone}>{CHECK[c.status].label}</Badge>
                    <span className="font-medium">{c.label}</span>
                    <span className="text-xs text-ink-2">{c.summary}</span>
                    {c.durationMs !== null && (
                      <span className="ml-auto text-xs text-ink-3">{formatDuration(c.durationMs)}</span>
                    )}
                  </button>
                  {open === c.key && (
                    <div className="mt-2 space-y-2">
                      {c.findings.length > 0 && (
                        <ul className="space-y-1 text-xs">
                          {c.findings.map((f, i) => (
                            <li key={i}>
                              <code>
                                {f.file}
                                {f.line ? `:${f.line}` : ''}
                              </code>{' '}
                              — {f.message}
                            </li>
                          ))}
                        </ul>
                      )}
                      {c.output && (
                        <pre className="max-h-64 overflow-auto rounded bg-surface-2 p-2 text-xs whitespace-pre-wrap">
                          {c.output}
                        </pre>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}

// --- one file ----------------------------------------------------------------------------------------------------------
function DecisionBar({ files, reqId, onDone }: { files: CodeChangeFile[]; reqId: string | null; onDone: () => void }) {
  const { can, auth } = useAuth();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!auth?.user)
    return (
      <p className="text-sm text-ink-2">
        Sign in to review code. Approving stages the file with git; it never commits.
      </p>
    );
  const reviewable = files.filter((f) => f.changeType !== 'unchanged');
  if (!reviewable.length) return null;
  const canReview = can('code.review');
  const canComment = can('review.comment') || canReview;
  if (!canComment) return <p className="text-sm text-ink-2">Your role cannot review code.</p>;
  const reqOf =
    reqId ??
    (reviewable.every((f) => f.reqIds.length === 1 && f.reqIds[0] === reviewable[0].reqIds[0])
      ? (reviewable[0].reqIds[0] ?? null)
      : null);
  const decide = async (decision: 'approve' | 'reject' | 'request_changes' | 'comment') => {
    setBusy(decision);
    setError(null);
    setDone(null);
    try {
      const r = await apiPost<{ staged: string[] }>('/api/code-changes/decision', {
        decision,
        comment: comment.trim() || undefined,
        reqId: reqOf,
        files: Object.fromEntries(reviewable.map((f) => [f.path, f.contentHash])),
      });
      setComment('');
      setDone(
        decision === 'approve' ? `Approved and staged ${r.staged.length} file(s). Nothing was committed.` : 'Recorded.',
      );
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(null);
    }
  };
  const noComment = !comment.trim();
  return (
    <div className="space-y-2">
      <label className="block text-xs text-ink-2" htmlFor="code-review-comment">
        Comment {reviewable.length > 1 ? `(applies to all ${reviewable.length} selected files)` : ''} — required to
        reject, request changes or comment
      </label>
      <textarea
        id="code-review-comment"
        className={textArea}
        rows={2}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={4000}
        placeholder="What should change, or why"
      />
      <div className="flex flex-wrap gap-2">
        {canReview && (
          <>
            <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void decide('approve')}>
              <ThumbsUp className="h-4 w-4" aria-hidden /> Approve and stage
            </Button>
            <Button size="sm" disabled={busy !== null || noComment} onClick={() => void decide('request_changes')}>
              <Undo2 className="h-4 w-4" aria-hidden /> Request changes
            </Button>
            <Button size="sm" disabled={busy !== null || noComment} onClick={() => void decide('reject')}>
              <ThumbsDown className="h-4 w-4" aria-hidden /> Reject
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" disabled={busy !== null || noComment} onClick={() => void decide('comment')}>
          <MessageSquare className="h-4 w-4" aria-hidden /> Comment
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-critical-ink">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm text-good-ink">
          {done}
        </p>
      )}
    </div>
  );
}

function FileDetailPanel({ path, reqId, onDone }: { path: string; reqId: string | null; onDone: () => void }) {
  const state = useApi<CodeFileDetail>(`/api/code-changes/file?path=${encodeURIComponent(path)}`);
  const [mode, setMode] = useState<DiffMode>('unified');
  const [base, setBase] = useState<'head' | 'index'>('head');
  useLifecycleReload(state.reload);
  return (
    <Card>
      <AsyncView state={state}>
        {(d) => {
          const f = d.file;
          const before = (base === 'head' ? d.head : d.index) ?? '';
          const after = d.working ?? '';
          return (
            <>
              <CardHeader
                title={<span className="font-mono text-sm break-all">{f.path}</span>}
                subtitle={
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone={CHANGE[f.changeType].tone}>{CHANGE[f.changeType].label}</Badge>
                    <ReviewBadge status={f.review} />
                    {f.area && <span>{f.area}</span>}
                    {f.feature && <span>· {f.feature}</span>}
                  </span>
                }
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-4">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {(
                    [
                      ['Cases', f.caseIds.join(', ') || '—'],
                      ['Requirement', f.reqIds.join(', ') || '—'],
                      [
                        'Written by',
                        f.agent ? `${f.agent}${f.command ? ` (${f.command})` : ''}` : 'not recorded by the event hook',
                      ],
                      ['Written', f.writtenAt ? formatDateTime(f.writtenAt) : '—'],
                      ['Reviewer', f.reviewer ?? 'any person with the code-review permission'],
                      [
                        'Quality',
                        f.qualityRun ? `passed in run #${f.qualityRun}` : 'this content has not passed a quality run',
                      ],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <dt className="w-28 shrink-0 text-ink-2">{k}</dt>
                      <dd className="min-w-0 break-words">{v}</dd>
                    </div>
                  ))}
                </dl>

                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-ink-2">Compare</span>
                    <Select
                      aria-label="Compare against"
                      value={base}
                      onChange={(e) => setBase(e.target.value as 'head' | 'index')}
                    >
                      <option value="head">last commit → working copy</option>
                      <option value="index">last approved (staged) → working copy</option>
                    </Select>
                    <div role="group" aria-label="Diff layout" className="inline-flex rounded-md border border-border">
                      {(['unified', 'split'] as const).map((m) => (
                        <button
                          key={m}
                          className={cn(
                            'cursor-pointer px-2.5 py-1 text-xs',
                            mode === m ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2',
                          )}
                          aria-pressed={mode === m}
                          onClick={() => setMode(m)}
                        >
                          {m === 'unified' ? 'Unified' : 'Side by side'}
                        </button>
                      ))}
                    </div>
                  </div>
                  {d.tooLarge ? (
                    <p className="text-sm text-ink-2">The file is too large to show here (over 512 KB).</p>
                  ) : (
                    <DiffView
                      before={before}
                      after={after}
                      mode={mode}
                      beforeLabel={
                        base === 'head'
                          ? d.head === null
                            ? 'not in the last commit'
                            : 'last commit'
                          : d.index === null
                            ? 'not staged'
                            : 'staged'
                      }
                      afterLabel={d.working === null ? 'deleted' : 'working copy'}
                    />
                  )}
                </div>

                <DecisionBar
                  files={[f]}
                  reqId={reqId}
                  onDone={() => {
                    state.reload();
                    onDone();
                  }}
                />

                <div className="grid gap-4 lg:grid-cols-3">
                  <section>
                    <h3 className="mb-1 text-xs font-semibold text-ink-2 uppercase">Reviews</h3>
                    {d.reviews.length ? (
                      <ul className="space-y-2 text-sm">
                        {d.reviews.map((r) => (
                          <li key={r.reviewId}>
                            <span className="font-medium">{r.by}</span>{' '}
                            <span className="text-ink-2">
                              {r.decision.replace('_', ' ')} · {formatDateTime(r.at)}
                              {r.qualityRun ? ` · run #${r.qualityRun}` : ''}
                              {r.contentHash !== f.contentHash ? ' · earlier content' : ''}
                            </span>
                            {r.comment && <p className="text-ink-2">{r.comment}</p>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-ink-2">No review yet.</p>
                    )}
                  </section>
                  <section>
                    <h3 className="mb-1 text-xs font-semibold text-ink-2 uppercase">Agent writes</h3>
                    {d.agentWrites.length ? (
                      <ul className="space-y-1 text-sm">
                        {d.agentWrites.map((w, i) => (
                          <li key={i}>
                            {w.agent ?? 'unknown'}{' '}
                            <span className="text-ink-2">
                              {w.command ?? ''} {w.reqId ?? ''} · {timeAgo(w.at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-ink-2">The event hook recorded no agent write to this file.</p>
                    )}
                  </section>
                  <section>
                    <h3 className="mb-1 text-xs font-semibold text-ink-2 uppercase">Commits</h3>
                    {d.commits.length ? (
                      <ul className="space-y-1 text-sm">
                        {d.commits.map((c) => (
                          <li key={c.sha}>
                            <code className="text-xs">{c.sha.slice(0, 7)}</code> {c.subject}{' '}
                            <span className="text-ink-2">
                              · {c.author} · {formatDateTime(c.at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-ink-2">Not committed yet.</p>
                    )}
                  </section>
                </div>
              </CardBody>
            </>
          );
        }}
      </AsyncView>
    </Card>
  );
}

// --- the page ----------------------------------------------------------------------------------------------------------
function FileGroups({
  files,
  selected,
  current,
  onToggle,
  link,
}: {
  files: CodeChangeFile[];
  selected: Set<string>;
  current: string | null;
  onToggle: (p: string) => void;
  link: (p: string) => string;
}) {
  const groups = (['added', 'modified', 'deleted', 'unchanged'] as const)
    .map((t) => [t, files.filter((f) => f.changeType === t)] as const)
    .filter(([, list]) => list.length);
  return (
    <div className="space-y-4">
      {groups.map(([t, list]) => (
        <section key={t} aria-label={CHANGE[t].group}>
          <h3 className="mb-1 text-xs font-semibold text-ink-2 uppercase">
            {CHANGE[t].group} ({list.length})
          </h3>
          <Table>
            <thead>
              <tr>
                <Th className="w-8">
                  <span className="sr-only">Select</span>
                </Th>
                <Th>File</Th>
                <Th>Cases</Th>
                <Th>Agent</Th>
                <Th>Written</Th>
                <Th>Review</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.path} className={cn(current === f.path && 'bg-surface-2')}>
                  <Td>
                    {f.changeType !== 'unchanged' && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${f.path}`}
                        checked={selected.has(f.path)}
                        onChange={() => onToggle(f.path)}
                      />
                    )}
                  </Td>
                  <Td>
                    <a className="font-mono text-xs text-accent hover:underline" href={link(f.path)}>
                      {f.path}
                    </a>
                    <div className="text-xs text-ink-3">
                      {f.area}
                      {f.reqIds.length ? ` · ${f.reqIds.join(', ')}` : ''}
                    </div>
                  </Td>
                  <Td className="text-xs">{f.caseIds.join(', ') || '—'}</Td>
                  <Td className="text-xs">{f.agent ?? '—'}</Td>
                  <Td className="text-xs">{f.writtenAt ? timeAgo(f.writtenAt) : '—'}</Td>
                  <Td>
                    <ReviewBadge status={f.review} />
                    {f.qualityRun && (
                      <CheckCircle2
                        className="ml-1 inline h-3.5 w-3.5 text-good-ink"
                        aria-label={`passed quality run #${f.qualityRun}`}
                      />
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      ))}
    </div>
  );
}

export function CodeChangesPage({ params }: { params: URLSearchParams }) {
  const reqId = params.get('req');
  const file = params.get('file');
  const reqs = useApi<RequirementSummary[]>('/api/requirements');
  const state = useApi<CodeChangesView>(`/api/code-changes${reqId ? `?reqId=${encodeURIComponent(reqId)}` : ''}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useLifecycleReload(state.reload);
  useRunsReload(state.reload);
  useLiveReload(state.reload, 1000);
  const link = (p: string | null) => href('/code', { req: reqId, file: p });
  const toggle = (p: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Code Changes &amp; Review</h1>
          <p className="text-sm text-ink-2">
            Test and page-object files that differ from the last commit. Approving stages the reviewed content with git;
            the dashboard never commits, pushes or merges.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-ink-2">Requirement</span>
          <Select
            value={reqId ?? ''}
            onChange={(e) => {
              setSelected(new Set());
              navigate('/code', { req: e.target.value || null });
            }}
          >
            <option value="">All changed files</option>
            {(reqs.data ?? []).map((r) => (
              <option key={r.reqId} value={r.reqId}>
                {r.reqId} — {r.title}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <AsyncView state={state}>
        {(v) => {
          const chosen = v.files.filter((f) => selected.has(f.path));
          return (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge tone="good">{v.counts.added} new</Badge>
                <Badge tone="accent">{v.counts.modified} modified</Badge>
                <Badge tone="critical">{v.counts.deleted} deleted</Badge>
                {reqId && <Badge tone="muted">{v.counts.unchanged} unchanged</Badge>}
                <Badge tone="warning">{v.counts.toReview} to review</Badge>
                <Badge tone="good">{v.counts.approved} approved</Badge>
                <Freshness state={state} />
              </div>
              <QualityPanel run={v.latestQuality} running={v.qualityRunning} reqId={reqId} onStarted={state.reload} />
              {file && <FileDetailPanel key={file} path={file} reqId={reqId} onDone={state.reload} />}
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      <FileCode2 className="h-4 w-4" aria-hidden /> Files
                    </span>
                  }
                  subtitle="Open a file to see its diff and history. Select several to decide on them together."
                />
                <CardBody className="space-y-4">
                  {v.files.length === 0 ? (
                    <EmptyState title="No code changes">
                      {reqId
                        ? `No test or page-object file is linked to ${reqId} yet. Run /automate-requirement ${reqId} in Claude Code.`
                        : 'Every file under tests/ and src/ matches the last commit.'}
                    </EmptyState>
                  ) : (
                    <FileGroups
                      files={v.files}
                      selected={selected}
                      current={file}
                      onToggle={toggle}
                      link={(p) => link(p)}
                    />
                  )}
                  {chosen.length > 0 && (
                    <div className="rounded-md border border-border p-3">
                      <p className="mb-2 text-sm font-medium">{chosen.length} file(s) selected</p>
                      <DecisionBar
                        files={chosen}
                        reqId={reqId}
                        onDone={() => {
                          setSelected(new Set());
                          state.reload();
                        }}
                      />
                    </div>
                  )}
                </CardBody>
              </Card>
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}

// --- the requirement's Automation tab ----------------------------------------------------------------------------------
type AutomationCase = AutomationView['cases'][number];
const AUTOMATABLE = new Set(['Approved', 'Automated']);

function CasesSelectionCard({
  reqId,
  cases,
  covered,
  approved,
  testsError,
  onStarted,
}: {
  reqId: string;
  cases: AutomationCase[];
  covered: number;
  approved: AutomationCase[];
  testsError: string | null;
  onStarted: () => void;
}) {
  const { can } = useAuth();
  const canLock = can('case.decide');
  const canStart = can('agents.start');
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set(['Approved', 'Automated']));
  const [criticalityFilter, setCriticalityFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Watch for an active agent run so the Start button can't fire a duplicate: the server refuses concurrent runs,
  // but the button must show that state clearly instead of re-enabling as soon as the POST returns.
  const agentCmds = useApi<RequirementAgentCommands>(`/api/requirements/${encodeURIComponent(reqId)}/agent-commands`);
  useLiveReload(agentCmds.reload, 800);
  const activeRun = agentCmds.data?.state.active ?? null;
  const activeHere = activeRun && activeRun.reqId === reqId && activeRun.command === '/automate-requirement';
  const activeElsewhere = activeRun && !activeHere;

  const statusOptions = ['Approved', 'Automated', 'Draft', 'Needs-update', 'Deprecated'];
  const criticalityOptions = ['Critical', 'Normal'];
  const priorityOptions = ['High', 'Medium', 'Low'];
  const qLower = q.trim().toLowerCase();
  const visible = cases.filter((c) => {
    if (statusFilter.size > 0 && !statusFilter.has(c.status ?? '')) return false;
    if (criticalityFilter && (c.criticality ?? '') !== criticalityFilter) return false;
    if (priorityFilter && (c.priority ?? '') !== priorityFilter) return false;
    if (qLower && !(c.id.toLowerCase().includes(qLower) || c.title.toLowerCase().includes(qLower))) return false;
    return true;
  });
  const visibleIds = visible.map((c) => c.id);
  const allVisibleSelected = visible.length > 0 && visible.every((c) => selected.has(c.id));
  const selectedCases = cases.filter((c) => selected.has(c.id));
  const selectedApproved = selectedCases.filter((c) => AUTOMATABLE.has(c.status ?? ''));
  const selectedAutomated = selectedCases.filter((c) => c.status === 'Automated').length;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectAllVisible = () => setSelected((prev) => new Set([...prev, ...visibleIds]));
  const selectApprovedVisible = () =>
    setSelected(
      (prev) => new Set([...prev, ...visible.filter((c) => AUTOMATABLE.has(c.status ?? '')).map((c) => c.id)]),
    );
  const clearSelection = () => setSelected(new Set());

  const start = () => {
    if (!selectedApproved.length) {
      setError('Select at least one Approved or Automated case to run the generator on.');
      return;
    }
    if (activeHere) {
      setError(
        'An automation run for this requirement is already in progress. Wait for it to finish (or stop it above) before starting another.',
      );
      return;
    }
    if (activeElsewhere) {
      setError(`Another agent run is active (${activeRun?.command} ${activeRun?.reqId}); one runs at a time.`);
      return;
    }
    const newRun = selectedApproved.length - selectedAutomated;
    if (
      !window.confirm(
        `Start automation for ${selectedApproved.length} case(s) (${newRun} new, ${selectedAutomated} already Automated)?\n\n` +
          `If scope is not locked yet, the dashboard locks it over the current Approved set and then starts the generator in the background. ` +
          `Draft cases of this requirement stay Draft.`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const casesView = await (await fetch(`/api/requirements/${encodeURIComponent(reqId)}/cases`)).json();
        if (!casesView.scopeLock && casesView.stageStatus === 'waiting_approval' && casesView.counts.approved > 0) {
          await apiPost(`/api/requirements/${encodeURIComponent(reqId)}/cases/lock-scope`, {});
        }
        await apiPost('/api/agent-runs', { reqId, command: '/automate-requirement', confirm: true });
        onStarted();
      } catch (e: unknown) {
        setError(e instanceof ApiError ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <Card>
      <CardHeader
        title="Cases and their tests"
        subtitle={`${covered} of ${approved.length} approved case(s) have a test whose title starts with the case ID.`}
      />
      <CardBody className="space-y-3">
        {testsError && <p className="text-sm text-warning-ink">Tests could not be listed: {testsError}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-2">Status:</span>
          {statusOptions.map((s) => {
            const on = statusFilter.has(s);
            return (
              <button
                key={s}
                type="button"
                className={cn(
                  'rounded-md border px-2 py-1 transition',
                  on ? 'border-primary bg-primary/10 text-primary-ink' : 'border-border text-ink-2 hover:bg-surface-2',
                )}
                onClick={() =>
                  setStatusFilter((prev) => {
                    const n = new Set(prev);
                    if (n.has(s)) n.delete(s);
                    else n.add(s);
                    return n;
                  })
                }
              >
                {s}
              </button>
            );
          })}
          <span className="ml-2 text-ink-2">Criticality:</span>
          <Select value={criticalityFilter} onChange={(e) => setCriticalityFilter(e.target.value)} className="h-8">
            <option value="">All</option>
            {criticalityOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <span className="ml-2 text-ink-2">Priority:</span>
          <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-8">
            <option value="">All</option>
            {priorityOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search case ID or title…"
            className="ml-2 h-8 min-w-[16rem] flex-1"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-2">
            Showing {visible.length} of {cases.length} · {selected.size} selected
          </span>
          <Button size="sm" variant="ghost" onClick={selectAllVisible} disabled={!visible.length}>
            Select all shown
          </Button>
          <Button size="sm" variant="ghost" onClick={selectApprovedVisible} disabled={!visible.length}>
            Select Approved/Automated
          </Button>
          <Button size="sm" variant="ghost" onClick={clearSelection} disabled={!selected.size}>
            Clear
          </Button>
        </div>
        {cases.length === 0 ? (
          <p className="text-sm text-ink-2">This requirement has no cases yet.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>
                  <input
                    type="checkbox"
                    aria-label="Select all visible cases"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      if (e.target.checked) selectAllVisible();
                      else setSelected((prev) => new Set([...prev].filter((id) => !visibleIds.includes(id))));
                    }}
                  />
                </Th>
                <Th>Case</Th>
                <Th>Status</Th>
                <Th>Priority</Th>
                <Th>Criticality</Th>
                <Th>Tests</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${c.id}`}
                      checked={selected.has(c.id)}
                      onChange={() => toggle(c.id)}
                    />
                  </Td>
                  <Td>
                    <span className="font-mono text-xs">{c.id}</span> <span className="text-sm">{c.title}</span>
                  </Td>
                  <Td>
                    <CaseStatusBadge status={c.status} />
                  </Td>
                  <Td className="text-xs">{c.priority ?? '—'}</Td>
                  <Td className="text-xs">{c.criticality ?? '—'}</Td>
                  <Td className="text-xs">
                    {c.tests.length
                      ? c.tests.map((t) => (
                          <div key={`${t.file}|${t.title}`}>
                            <code>{t.file}</code> — {t.title}
                          </div>
                        ))
                      : c.status === 'Approved'
                        ? 'not automated yet'
                        : '—'}
                  </Td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-2">
                    <p className="text-sm text-ink-2">No cases match the current filters.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
        )}
        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-surface px-4 py-3">
          <span className="text-sm">
            <span className="font-medium">{selectedApproved.length}</span> Approved/Automated selected
            {selectedAutomated > 0 && (
              <span className="text-ink-3"> (of which {selectedAutomated} already Automated)</span>
            )}
          </span>
          <Button
            variant="primary"
            size="sm"
            disabled={
              busy || !canStart || !canLock || selectedApproved.length === 0 || !!activeHere || !!activeElsewhere
            }
            onClick={start}
            title={
              activeHere
                ? 'An automation run for this requirement is already in progress.'
                : activeElsewhere
                  ? `Another agent run is active (${activeRun?.command} ${activeRun?.reqId}); one runs at a time.`
                  : undefined
            }
          >
            {activeHere ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Play className="h-4 w-4" aria-hidden />
            )}{' '}
            {activeHere
              ? 'Automation in progress · view above'
              : busy
                ? 'Starting…'
                : `Start automation for ${selectedApproved.length} case(s)`}
          </Button>
          <a className="text-xs text-accent hover:underline" href={href('/requirements', { id: reqId, tab: 'cases' })}>
            Open Test Cases tab to approve more
          </a>
          {activeHere && (
            <p role="status" className="w-full text-xs text-accent">
              Automation run {activeRun?.agentRunId} is running — watch its live progress in the Generator card above.
              Start is disabled until it finishes.
            </p>
          )}
          {activeElsewhere && (
            <p role="status" className="w-full text-xs text-warning-ink">
              Another agent run is active ({activeRun?.command} {activeRun?.reqId}); one runs at a time.
            </p>
          )}
          {error && (
            <p role="alert" className="w-full text-sm text-critical-ink">
              {error}
            </p>
          )}
          {!canStart && (
            <p className="w-full text-xs text-ink-3">Sign in with a role that has agents.start to kick off the run.</p>
          )}
          {!canLock && (
            <p className="w-full text-xs text-ink-3">
              Scope lock needs case.decide (Test Lead). Without it, ask a Test Lead to click Start.
            </p>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

export function AutomationPanel({ detail }: { detail: RequirementDetail }) {
  const reqId = detail.reqId;
  const state = useApi<AutomationView>(`/api/requirements/${encodeURIComponent(reqId)}/automation`);
  const changes = useApi<CodeChangesView>(`/api/code-changes?reqId=${encodeURIComponent(reqId)}`);
  const reload = () => {
    state.reload();
    changes.reload();
  };
  useLifecycleReload(reload, reqId);
  useLiveReload(reload, 800);
  useRunsReload(reload);
  return (
    <AsyncView state={state}>
      {(v) => {
        const approved = v.cases.filter((c) => c.status === 'Approved' || c.status === 'Automated');
        const covered = approved.filter((c) => c.tests.length > 0).length;
        return (
          <div className="space-y-4">
            <Card>
              <CardHeader
                title="Generator"
                subtitle="Automates the approved cases: reuses page objects, fixtures and utilities, maps each test to its case ID, and leaves the code for review here. It never stages, commits or merges."
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-3">
                <AgentCommandControl reqId={reqId} command="/automate-requirement" />
                <p className="text-sm">
                  Or run it in Claude Code: <CopyCommand command={v.command} />
                </p>
                <AgentRuns runs={v.runs} command={v.command} />
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Agent proposals"
                subtitle="What the generator and healer, started from here, hand to a person: the automation plan (Gate 2), fixes (Gate 4), changed existing locators and cases to mark Automated. Nothing is applied until someone approves it."
              />
              <CardBody>
                <AgentProposals
                  reqId={reqId}
                  emptyText="No proposals yet. They appear when a generator or healer run started from here ends."
                />
              </CardBody>
            </Card>

            <CasesSelectionCard
              reqId={reqId}
              cases={v.cases}
              covered={covered}
              approved={approved}
              testsError={v.testsError}
              onStarted={reload}
            />

            <Card>
              <CardHeader
                title="Code review"
                subtitle="The files this requirement's runs wrote or whose tests name its cases."
                actions={
                  <a className="text-sm text-accent hover:underline" href={href('/code', { req: reqId })}>
                    Open Code Changes &amp; Review
                  </a>
                }
              />
              <CardBody>
                {!changes.data ? (
                  <p className="text-sm text-ink-2">Loading…</p>
                ) : changes.data.files.length === 0 ? (
                  <p className="text-sm text-ink-2">No code linked to {reqId} yet.</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {changes.data.files.map((f) => (
                      <li key={f.path} className="flex flex-wrap items-center gap-2">
                        <Badge tone={CHANGE[f.changeType].tone}>{CHANGE[f.changeType].label}</Badge>
                        <a
                          className="font-mono text-xs text-accent hover:underline"
                          href={href('/code', { req: reqId, file: f.path })}
                        >
                          {f.path}
                        </a>
                        <ReviewBadge status={f.review} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Healer"
                subtitle={
                  v.failuresFromRun
                    ? `Failures of this requirement's tests in the latest run that ran them (${v.failuresFromRun.source}, ${formatDateTime(v.failuresFromRun.at)}). Categories come from the failure rules; the healer confirms the root cause.`
                    : 'No recorded run has run this requirement’s tests yet.'
                }
              />
              <CardBody className="space-y-3">
                {v.failures.length > 0 ? (
                  <Table>
                    <thead>
                      <tr>
                        <Th>Test</Th>
                        <Th>Browser</Th>
                        <Th>Category</Th>
                        <Th>Error</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.failures.map((f, i) => (
                        <tr key={i}>
                          <Td className="text-xs">
                            {f.title}
                            {f.specFile && <div className="text-ink-3">{f.specFile}</div>}
                          </Td>
                          <Td className="text-xs">{f.project}</Td>
                          <Td>
                            {f.category ? <CategoryBadge category={f.category} title={f.rule ?? undefined} /> : '—'}
                          </Td>
                          <Td className="max-w-md text-xs break-words text-ink-2">{f.error ?? '—'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                ) : (
                  v.failuresFromRun && <p className="text-sm text-good-ink">No failures in that run.</p>
                )}
                <AgentCommandControl reqId={reqId} command="/heal-tests" />
                <p className="text-sm">
                  Or diagnose and propose fixes in Claude Code: <CopyCommand command={v.healCommand} />
                </p>
                <AgentRuns runs={v.healRuns} command={v.healCommand} />
              </CardBody>
            </Card>
          </div>
        );
      }}
    </AsyncView>
  );
}
