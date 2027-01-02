// Requirement detail tabs for v2 Phase 2: Analysis, Test plan, Test cases and Timeline. What the agents did comes from
// the event hook; what people decided comes from their recorded decisions. The server checks every permission and
// stage rule; the controls here only follow them.
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  FileText,
  Lock,
  MessageSquare,
  ThumbsDown,
  ThumbsUp,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  AnalysisView,
  CaseReview,
  CaseVersionText,
  CasesView,
  LinkedAgentRun,
  PlanVersionText,
  PlanView,
  RequirementDetail,
  ReviewDecisionInfo,
  ReviewDecisionKind,
  TimelineStage,
} from '@shared/types';
import { FileViewer } from '../components/FileViewer';
import { AsyncView, EmptyState, Freshness, Loading } from '../components/states';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Select,
  Table,
  Td,
  Th,
  type BadgeTone,
} from '../components/ui/primitives';
import { CaseStatusBadge, ExecutionBadge, WorkflowBadge } from '../components/badges';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLifecycleReload, useLiveReload } from '../lib/live';
import { cn, formatDateTime, timeAgo } from '../lib/utils';
import { StageBadge } from '../components/StageBadge';
import { DiffView } from '../components/DiffView';
import { EditArtifactButton, LockedNote, RequestChange } from './ChangeRequests';
import { AgentCommandControl } from '../components/AgentRunControl';
import { ExportButtons } from '../components/ExportButtons';
import { CasesToolbar, deriveFacets, EMPTY_FILTER } from '../components/CasesToolbar';
import { filterCases, groupByArea, sortCases, type SortOrder } from '../lib/casesFilter';
import { useCasesUrlState } from '../lib/useCasesUrlState';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));
const textArea = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3';

function useLive(reload: () => void, reqId: string) {
  useLifecycleReload(reload, reqId);
  useLiveReload(reload, 800); // agent events (a planner or case writer run moving)
}

const DECISION: Record<ReviewDecisionKind, { tone: BadgeTone; label: string }> = {
  approve: { tone: 'good', label: 'Approved' },
  reject: { tone: 'critical', label: 'Rejected' },
  request_changes: { tone: 'warning', label: 'Changes requested' },
  comment: { tone: 'neutral', label: 'Comment' },
};

function DecisionList({ items, empty }: { items: ReviewDecisionInfo[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-ink-2">{empty}</p>;
  return (
    <ul className="space-y-2 text-sm">
      {items.map((d) => (
        <li key={d.decisionId} className="border-b border-border pb-2 last:border-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={DECISION[d.decision].tone}>{DECISION[d.decision].label}</Badge>
            <span className="font-medium">{d.by}</span>
            <span className="text-xs text-ink-3">
              {d.kind === 'case' ? `${d.artifactId} ` : ''}version {d.version} · {formatDateTime(d.at)}
            </span>
          </div>
          {d.comment && <p className="mt-1 text-ink-2">{d.comment}</p>}
        </li>
      ))}
    </ul>
  );
}

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="rounded bg-surface-2 px-2 py-1 font-mono text-sm text-ink">{command}</code>
      <Button
        size="icon"
        variant="ghost"
        aria-label={`Copy ${command}`}
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => setCopied(true));
        }}
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </Button>
    </span>
  );
}

/** The agent runs the event hook recorded for this requirement: real status, agents, tool calls and files. */
export function AgentRuns({ runs, command }: { runs: LinkedAgentRun[]; command: string }) {
  if (!runs.length)
    return (
      <p className="text-sm text-ink-2">
        No <code>{command.split(' ')[0]}</code> run recorded for this requirement yet. Start it above, or run it in
        Claude Code; it appears here as soon as the event hook records it.
      </p>
    );
  return (
    <ul className="space-y-3">
      {runs.map((r) => (
        <li key={r.workflowId} className="rounded-md border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Bot className="h-4 w-4 text-ink-2" aria-hidden />
            <span className="font-mono text-xs">{r.command}</span>
            <WorkflowBadge status={r.status} title={r.statusReason} />
            {r.agentRunId && <Badge tone="accent">started from the dashboard</Badge>}
            <span className="text-xs text-ink-3">
              {r.startedAt ? `started ${timeAgo(r.startedAt)}` : ''}
              {r.endedAt ? ` · ended ${timeAgo(r.endedAt)}` : ''}
            </span>
          </div>
          {r.executions.length > 0 && (
            <ul className="mt-2 space-y-1">
              {r.executions.map((e) => (
                <li key={e.executionId} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-ink">{e.agentName}</span>
                  <ExecutionBadge status={e.status} />
                  <span className="text-ink-2">
                    {e.toolCalls} tool call{e.toolCalls === 1 ? '' : 's'}
                    {e.toolFailures ? `, ${e.toolFailures} failed` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {r.files.length > 0 && (
            <p className="mt-2 text-xs text-ink-2">Files written: {r.files.map((f) => f.path).join(', ')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

// --- Analysis -------------------------------------------------------------------------------------------------------------
export function AnalysisPanel({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const { can } = useAuth();
  const state = useApi<AnalysisView>(`/api/requirements/${detail.reqId}/analysis`);
  useLive(state.reload, detail.reqId);
  const [clarifications, setClarifications] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const snapshot = useApi<{ path: string; content: string }>(
    state.data?.snapshotExists ? `/api/repo/file?path=${encodeURIComponent(state.data.snapshotFile)}` : null,
  );

  return (
    <AsyncView state={state}>
      {(a) => (
        <Card>
          <CardHeader
            title="Requirement analysis"
            subtitle="The Test Lead reads the extracted text (Overview → Document), adds clarifications for anything unclear, and approves it for planning. Nothing is added to the requirement that it does not say."
            actions={
              <div className="flex items-center gap-2">
                {snapshot.data?.content && (
                  <ExportButtons
                    content={snapshot.data.content}
                    filename={`${detail.reqId}-analysis.md`}
                    title={`Requirement analysis ${detail.reqId}`}
                  />
                )}
                <Freshness state={state} />
              </div>
            }
          />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-2">Status</span>
              <StageBadge status={a.stageStatus} />
              <span className="text-ink-2">· reviewing version {a.version}</span>
              {a.snapshotExists && (
                <Button size="sm" variant="ghost" onClick={() => setViewing(a.snapshotFile)}>
                  <FileText className="h-4 w-4" aria-hidden /> {a.snapshotFile}
                </Button>
              )}
            </div>
            {a.stageStatus !== 'completed' && can('analysis.approve') && detail.state === 'active' && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError(null);
                  apiPost(`/api/requirements/${detail.reqId}/analysis`, { version: a.version, clarifications })
                    .then(() => {
                      state.reload();
                      onDone();
                    })
                    .catch((err: unknown) => setError(errText(err)))
                    .finally(() => setBusy(false));
                }}
              >
                <label className="block text-sm">
                  <span className="mb-1 block text-ink-2">
                    Clarifications (optional): answers to gaps or ambiguities, written into the snapshot the planner
                    reads
                  </span>
                  <textarea
                    className={cn(textArea, 'h-28')}
                    value={clarifications}
                    onChange={(e) => setClarifications(e.target.value)}
                    maxLength={20000}
                  />
                </label>
                {error && (
                  <p role="alert" className="text-sm text-critical-ink">
                    {error}
                  </p>
                )}
                <Button type="submit" variant="primary" disabled={busy}>
                  <ThumbsUp className="h-4 w-4" aria-hidden />{' '}
                  {busy ? 'Approving…' : `Approve version ${a.version} for planning`}
                </Button>
                <p className="text-xs text-ink-3">
                  Writes requirements/{detail.reqId}.md (the text and your clarifications). Then run{' '}
                  <code>/plan-requirement {detail.reqId}</code> in Claude Code.
                </p>
              </form>
            )}
            {a.stageStatus !== 'completed' && !can('analysis.approve') && (
              <p className="text-sm text-ink-2">Waiting for the Test Lead to approve the analysis.</p>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold">Decisions</h3>
              <DecisionList items={a.decisions} empty="No decision yet." />
            </div>
          </CardBody>
          {viewing && <FileViewer path={viewing} onClose={() => setViewing(null)} />}
        </Card>
      )}
    </AsyncView>
  );
}

// --- Decision form (plan and cases) ------------------------------------------------------------------------------------
function DecisionForm({
  canDecide,
  canComment,
  waiting,
  onSubmit,
  subject,
}: {
  canDecide: boolean;
  canComment: boolean;
  waiting: boolean;
  subject: string;
  onSubmit: (decision: ReviewDecisionKind, comment: string) => Promise<unknown>;
}) {
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canDecide && !canComment)
    return <p className="text-sm text-ink-2">Sign in as a Test Lead or Senior QA to review.</p>;
  const go = (d: ReviewDecisionKind) => {
    if (d !== 'approve' && !comment.trim()) {
      setError('Write a comment first: say what to change or why.');
      return;
    }
    setBusy(true);
    setError(null);
    onSubmit(d, comment)
      .then(() => setComment(''))
      .catch((err: unknown) => setError(errText(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="space-y-2">
      <label className="block text-sm">
        <span className="mb-1 block text-ink-2">
          Comment {canDecide ? '(required to reject or request changes)' : ''}
        </span>
        <textarea
          className={cn(textArea, 'h-20')}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={4000}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-critical-ink">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canDecide && waiting && (
          <>
            <Button variant="primary" disabled={busy} onClick={() => go('approve')}>
              <ThumbsUp className="h-4 w-4" aria-hidden /> Approve {subject}
            </Button>
            <Button disabled={busy} onClick={() => go('request_changes')}>
              <Undo2 className="h-4 w-4" aria-hidden /> Request changes
            </Button>
            <Button disabled={busy} onClick={() => go('reject')}>
              <ThumbsDown className="h-4 w-4" aria-hidden /> Reject
            </Button>
          </>
        )}
        {canComment && (
          <Button variant="ghost" disabled={busy} onClick={() => go('comment')}>
            <MessageSquare className="h-4 w-4" aria-hidden /> Comment
          </Button>
        )}
      </div>
    </div>
  );
}

// --- Test plan ------------------------------------------------------------------------------------------------------------
export function PlanPanel({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const { can } = useAuth();
  const state = useApi<PlanView>(`/api/requirements/${detail.reqId}/plan`);
  useLive(state.reload, detail.reqId);
  const [version, setVersion] = useState<number | null>(null);
  const old = useApi<PlanVersionText>(
    version !== null ? `/api/requirements/${detail.reqId}/plan/versions/${version}` : null,
  );
  const cur = useApi<PlanVersionText>(
    state.data?.exists && state.data.version
      ? `/api/requirements/${detail.reqId}/plan/versions/${state.data.version}`
      : null,
  );
  const [compare, setCompare] = useState(true);
  const planning = detail.stages.find((s) => s.key === 'planning');
  const approval = detail.stages.find((s) => s.key === 'plan_approval');

  return (
    <AsyncView state={state}>
      {(p) => (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Test plan"
              subtitle={`Written by the Planner agent with ${p.command}. The Test Lead approves it here; the approved version is locked.`}
              actions={<Freshness state={state} />}
            />
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-ink-2">Planner</span>
                {planning && <StageBadge status={planning.status} />}
                <span className="text-ink-2">· Approval</span>
                {approval && <StageBadge status={approval.status} />}
                {p.exists && (
                  <span className="text-ink-2">
                    · {p.file} · version {p.version} · Status <strong className="text-ink">{p.status ?? '—'}</strong>
                    {p.approved && p.approved !== '—' ? ` · Approved ${p.approved}` : ''}
                  </span>
                )}
              </div>
              {p.changedAfterApproval && (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-md bg-critical/10 p-2 text-sm text-critical-ink"
                >
                  <AlertTriangle className="h-4 w-4" aria-hidden /> The plan file differs from the approved version{' '}
                  {p.approvedVersion}. Case generation is blocked until it is restored or reviewed again.
                </p>
              )}
              <AgentCommandControl reqId={detail.reqId} command="/plan-requirement" />
              {!p.exists && (
                <div className="space-y-2 rounded-md border border-dashed border-border p-3 text-sm">
                  {detail.stages.find((s) => s.key === 'analysis')?.status === 'completed' ? (
                    <p>
                      Or run it in Claude Code: <CopyCommand command={p.command} />
                    </p>
                  ) : (
                    <p className="text-ink-2">The analysis must be approved first (Analysis tab).</p>
                  )}
                </div>
              )}
              <div>
                <h3 className="mb-2 text-sm font-semibold">Planner runs</h3>
                <AgentRuns runs={p.runs} command={p.command} />
              </div>
            </CardBody>
          </Card>

          {p.exists && (
            <div className="grid gap-4 xl:grid-cols-3">
              <Card className="xl:col-span-2">
                <CardHeader
                  title="Plan document"
                  subtitle="Exactly the file's content. Older versions are read-only."
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {(version === null ? cur.data?.content : old.data?.content) && (
                        <ExportButtons
                          content={(version === null ? cur.data?.content : old.data?.content) ?? ''}
                          filename={`${detail.reqId}-plan-v${version ?? p.version}.md`}
                          title={`Test plan ${detail.reqId} (version ${version ?? p.version})`}
                        />
                      )}
                      <Select
                        aria-label="Plan version"
                        value={version === null ? 'current' : String(version)}
                        onChange={(e) => setVersion(e.target.value === 'current' ? null : Number(e.target.value))}
                      >
                        <option value="current">Current file (version {p.version})</option>
                        {p.versions
                          .filter((v) => v.version !== p.version)
                          .map((v) => (
                            <option key={v.version} value={v.version}>
                              Version {v.version} · {formatDateTime(v.firstSeenAt)}
                              {v.decisions.length ? ` · ${v.decisions.join(', ')}` : ''}
                            </option>
                          ))}
                      </Select>
                    </div>
                  }
                />
                <CardBody>
                  {version === null ? (
                    <pre className="max-h-[36rem] overflow-auto rounded-md bg-surface-2 p-3 text-sm whitespace-pre-wrap">
                      {p.text}
                    </pre>
                  ) : old.data ? (
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
                        Show what changed from version {old.data.version} to the current version {p.version}
                      </label>
                      {compare && cur.data ? (
                        <DiffView
                          before={old.data.content}
                          after={cur.data.content}
                          beforeLabel={`version ${old.data.version}`}
                          afterLabel={`version ${p.version}`}
                        />
                      ) : (
                        <pre className="max-h-[36rem] overflow-auto rounded-md bg-surface-2 p-3 text-sm whitespace-pre-wrap">
                          {old.data.content}
                        </pre>
                      )}
                    </div>
                  ) : (
                    <Loading />
                  )}
                </CardBody>
              </Card>
              <div className="space-y-4">
                <Card>
                  <CardHeader
                    title="What the planner produced"
                    subtitle="Sections found in the file, with their items."
                  />
                  <CardBody>
                    <ul className="space-y-1 text-sm">
                      {p.sections.map((s) => (
                        <li key={s.name} className="flex items-center gap-2">
                          {s.present ? (
                            <CheckCircle2 className="h-4 w-4 text-good" aria-label="present" />
                          ) : (
                            <Circle className="h-4 w-4 text-ink-3" aria-label="missing" />
                          )}
                          <span className={s.present ? 'text-ink' : 'text-ink-3'}>{s.name}</span>
                          {s.items > 0 && <span className="text-xs text-ink-3">{s.items}</span>}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-sm text-ink-2">{p.scenarios} scenario(s) in the table.</p>
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title="Review" subtitle={`Version ${p.version}`} />
                  <CardBody className="space-y-3">
                    {p.status === 'Approved' && !p.changedAfterApproval && <LockedNote what="plan" />}
                    <DecisionForm
                      subject="plan"
                      canDecide={can('plan.decide') && detail.state === 'active'}
                      canComment={can('review.comment')}
                      waiting={approval?.status === 'waiting_approval'}
                      onSubmit={(decision, comment) =>
                        apiPost(`/api/requirements/${detail.reqId}/plan/decision`, {
                          decision,
                          comment,
                          contentHash: p.contentHash,
                        }).then(() => {
                          state.reload();
                          onDone();
                        })
                      }
                    />
                    {cur.data && p.contentHash && p.version && detail.state === 'active' && (
                      <div className="flex flex-wrap gap-2">
                        <EditArtifactButton
                          reqId={detail.reqId}
                          kind="plan"
                          artifactId={detail.reqId}
                          version={p.version}
                          contentHash={p.contentHash}
                          content={cur.data.content}
                          onDone={onDone}
                        />
                        <RequestChange
                          reqId={detail.reqId}
                          kind="plan"
                          artifactId={detail.reqId}
                          version={p.version}
                          contentHash={p.contentHash}
                          content={cur.data.content}
                          onDone={onDone}
                        />
                      </div>
                    )}
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title="Decisions" />
                  <CardBody>
                    <DecisionList items={p.decisions} empty="No decision yet." />
                  </CardBody>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}
    </AsyncView>
  );
}

// --- Test cases -----------------------------------------------------------------------------------------------------------
function CaseRow({
  c,
  reqId,
  active,
  selected,
  onSelect,
  hidden,
}: {
  c: CaseReview;
  reqId: string;
  active: boolean;
  selected: boolean;
  onSelect: (v: boolean) => void;
  hidden?: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const versions = useApi<CaseVersionText[]>(open ? `/api/requirements/${reqId}/cases/${c.id}/versions` : null);
  const visibleCount =
    3 +
    (hidden?.has('status') ? 0 : 1) +
    (hidden?.has('priority') ? 0 : 1) +
    (hidden?.has('criticality') ? 0 : 1) +
    (hidden?.has('version') ? 0 : 1) +
    (hidden?.has('lastDecision') ? 0 : 1);
  return (
    <>
      <tr data-case-id={c.id} className={cn(selected && 'bg-accent/5')}>
        <Td>
          <input
            type="checkbox"
            aria-label={`Select ${c.id}`}
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </Td>
        <Td className="whitespace-nowrap">
          <button
            className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-accent"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {c.id}
          </button>
        </Td>
        <Td>{c.title}</Td>
        {!hidden?.has('status') && (
          <Td>
            <CaseStatusBadge status={c.status} />
            {c.settled && c.status !== 'Deprecated' && (
              <Lock className="ml-1 inline h-3.5 w-3.5 text-ink-3" aria-label="Locked (approved)" />
            )}
            {c.changedAfterApproval && (
              <Badge tone="critical" className="ml-1">
                <AlertTriangle className="h-3 w-3" aria-hidden /> Changed after approval
              </Badge>
            )}
          </Td>
        )}
        {!hidden?.has('priority') && <Td>{c.priority ?? '—'}</Td>}
        {!hidden?.has('criticality') && (
          <Td>{c.criticality === 'Critical' ? <Badge tone="serious">Critical</Badge> : (c.criticality ?? 'Normal')}</Td>
        )}
        {!hidden?.has('version') && <Td>v{c.version}</Td>}
        {!hidden?.has('lastDecision') && (
          <Td className="text-xs">
            {c.lastDecision ? (
              <>
                {DECISION[c.lastDecision.decision as ReviewDecisionKind]?.label ?? c.lastDecision.decision} by{' '}
                {c.lastDecision.by}
                <span className="block text-ink-3">{timeAgo(c.lastDecision.at)}</span>
              </>
            ) : (
              '—'
            )}
          </Td>
        )}
      </tr>
      {open && (
        <tr>
          <td colSpan={visibleCount} className="border-b border-border bg-surface-2 px-3 py-2">
            <p className="mb-1 text-xs text-ink-2">{c.file}</p>
            <pre className="max-h-80 overflow-auto text-sm whitespace-pre-wrap">{c.content}</pre>
            {c.lastDecision?.comment && (
              <p className="mt-2 text-sm text-ink-2">Last comment: {c.lastDecision.comment}</p>
            )}
            {versions.data && versions.data.length > 1 && (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-ink-2">
                  Version history: {versions.data.length} versions, with what changed in each
                </summary>
                {versions.data.map((v, i) => {
                  const prev = versions.data![i + 1];
                  return (
                    <div key={v.version} className="mt-2">
                      <p className="text-xs text-ink-3">
                        Version {v.version} · first seen {formatDateTime(v.firstSeenAt)}
                      </p>
                      {prev ? (
                        <DiffView
                          before={prev.content}
                          after={v.content}
                          beforeLabel={`version ${prev.version}`}
                          afterLabel={`version ${v.version}`}
                        />
                      ) : (
                        <pre className="max-h-48 overflow-auto rounded bg-surface p-2 text-xs whitespace-pre-wrap">
                          {v.content}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </details>
            )}
            {active && c.status !== 'Deprecated' && (
              <div className="mt-3">
                {c.settled && <LockedNote what="case" />}
                <div className="mt-2">
                  <RequestChange
                    reqId={reqId}
                    kind="case"
                    artifactId={c.id}
                    version={c.version}
                    contentHash={c.contentHash}
                    content={c.content}
                  />
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ScopeLockCard({
  reqId,
  view,
  canLock,
  onLocked,
}: {
  reqId: string;
  view: CasesView;
  canLock: boolean;
  onLocked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = view.scopeLock;
  const hasApproved = view.counts.approved > 0;
  const hasOpen = view.counts.open > 0;
  const stageDone = view.stageStatus === 'completed' || view.stageStatus === 'skipped';
  // Nothing to show when there is nothing left to decide and no lock to iterate off.
  if (!lock && view.stageStatus !== 'waiting_approval') return null;
  if (!lock && !hasOpen) return null; // every case settled: automation already unblocks naturally
  const iterate = () => {
    if (
      !window.confirm(
        `Start a new iteration for ${reqId}? case_approval through release reopen for a follow-up batch. ` +
          `The previous cycle's decisions, commits and release approval stay in the audit log; the ${view.counts.open} ` +
          `Draft case(s) become reviewable again.`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    apiPost(`/api/requirements/${reqId}/cases/unlock-scope`, {})
      .then(() => onLocked())
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Card>
      <CardHeader
        title={lock ? 'Scope is locked' : 'Lock scope to proceed with fewer cases'}
        subtitle={
          lock
            ? 'Automation runs on the cases that were Approved at the time of the lock. Deferred Drafts stay Draft; start a new iteration below when you are ready for the next batch.'
            : 'Approve the cases you want to automate now, then lock the scope. The remaining Draft cases stay Draft and are not sent to the generator; you can approve them in a later cycle.'
        }
      />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Lock className="h-4 w-4 text-ink-3" aria-hidden />
          <span className="text-ink-2">
            {view.counts.approved} approved · {view.counts.open} deferred as Draft · {view.counts.rejected} rejected
          </span>
        </div>
        {lock ? (
          <>
            <p className="text-sm text-ink-2">
              Locked by <span className="font-medium text-ink-1">{lock.lockedBy ?? 'a signed-in Test Lead'}</span> on{' '}
              {formatDateTime(lock.lockedAt)}.
            </p>
            {hasOpen && (
              <div className="rounded-md border border-border p-3">
                <p className="mb-2 text-sm text-ink-2">
                  {view.counts.open} Draft case(s) left. Start a new iteration to approve more and send a follow-up
                  batch through automation. {stageDone ? 'The current pipeline for the earlier batch is complete.' : ''}
                </p>
                <Button variant="primary" size="sm" disabled={!canLock || busy} onClick={iterate}>
                  <Lock className="mr-1 h-4 w-4" aria-hidden /> Start new iteration
                </Button>
                {!canLock && (
                  <p className="mt-1 text-xs text-ink-3">
                    Only a signed-in Test Lead (or a role granted case.decide) can start a new iteration.
                  </p>
                )}
                {error && (
                  <p role="alert" className="mt-1 text-sm text-critical-ink">
                    {error}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="sm"
              disabled={!canLock || !hasApproved || busy}
              onClick={() => {
                if (
                  !window.confirm(
                    `Lock scope for ${reqId}? Automation will run on the ${view.counts.approved} Approved case(s). ` +
                      `The ${view.counts.open} Draft case(s) stay Draft and are not automated. You can start a new ` +
                      `iteration later from this tab to approve more.`,
                  )
                )
                  return;
                setBusy(true);
                setError(null);
                apiPost(`/api/requirements/${reqId}/cases/lock-scope`, {})
                  .then(() => onLocked())
                  .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)))
                  .finally(() => setBusy(false));
              }}
            >
              <Lock className="mr-1 h-4 w-4" aria-hidden /> Lock scope and proceed
            </Button>
            {!canLock && (
              <p className="text-xs text-ink-3">
                Only a signed-in Test Lead (or a role granted case.decide) can lock scope.
              </p>
            )}
            {!hasApproved && <p className="text-xs text-ink-3">Approve at least one case before locking.</p>}
            {error && (
              <p role="alert" className="text-sm text-critical-ink">
                {error}
              </p>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

function SortableTh({
  col,
  label,
  sort,
  onChange,
}: {
  col: SortOrder['col'];
  label: string;
  sort: SortOrder;
  onChange: (s: SortOrder) => void;
}) {
  const active = sort.col === col;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <Th>
      <button
        type="button"
        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-ink-2 hover:text-ink"
        onClick={() => onChange({ col, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' })}
      >
        {label}
        <Icon className={cn('h-3 w-3', active ? 'text-accent' : 'text-ink-3')} aria-hidden />
      </button>
    </Th>
  );
}

function CaseTableHeader({
  sort,
  setSort,
  hidden,
  allChecked,
  someChecked,
  onToggleAll,
}: {
  sort: SortOrder;
  setSort: (s: SortOrder) => void;
  hidden: Set<string>;
  allChecked: boolean;
  someChecked: boolean;
  onToggleAll: (v: boolean) => void;
}) {
  const allRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someChecked && !allChecked;
  }, [someChecked, allChecked]);
  return (
    <thead>
      <tr>
        <Th>
          <input
            ref={allRef}
            type="checkbox"
            aria-label="Select all visible cases"
            checked={allChecked}
            onChange={(e) => onToggleAll(e.target.checked)}
          />
        </Th>
        <SortableTh col="id" label="ID" sort={sort} onChange={setSort} />
        <SortableTh col="title" label="Title" sort={sort} onChange={setSort} />
        {!hidden.has('status') && <SortableTh col="status" label="Status" sort={sort} onChange={setSort} />}
        {!hidden.has('priority') && <SortableTh col="priority" label="Priority" sort={sort} onChange={setSort} />}
        {!hidden.has('criticality') && (
          <SortableTh col="criticality" label="Criticality" sort={sort} onChange={setSort} />
        )}
        {!hidden.has('version') && <SortableTh col="version" label="Version" sort={sort} onChange={setSort} />}
        {!hidden.has('lastDecision') && (
          <SortableTh col="lastDecision" label="Last decision" sort={sort} onChange={setSort} />
        )}
      </tr>
    </thead>
  );
}

function AreaSection({
  area,
  cases,
  selected,
  setSelected,
  reqId,
  active,
  hidden,
}: {
  area: string;
  cases: CaseReview[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  reqId: string;
  active: boolean;
  hidden: Set<string>;
}) {
  const [open, setOpen] = useState(true);
  const areaSelected = cases.filter((c) => selected.has(c.id)).length;
  const allSelected = cases.length > 0 && areaSelected === cases.length;
  const toggleArea = () => {
    const next = new Set(selected);
    if (allSelected) cases.forEach((c) => next.delete(c.id));
    else cases.forEach((c) => next.add(c.id));
    setSelected(next);
  };
  return (
    <div className="rounded-md border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-3 py-2 text-sm">
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-ink hover:text-accent"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {area}
          <span className="ml-1 text-xs font-normal text-ink-2">
            ({cases.length} case{cases.length === 1 ? '' : 's'}
            {areaSelected > 0 ? `, ${areaSelected} selected` : ''})
          </span>
        </button>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={toggleArea}>
          {allSelected ? 'Unselect' : 'Select'} all in {area}
        </Button>
      </div>
      {open && (
        <Table>
          <tbody>
            {cases.map((c) => (
              <CaseRow
                key={c.id}
                c={c}
                reqId={reqId}
                active={active}
                selected={selected.has(c.id)}
                hidden={hidden}
                onSelect={(on) => {
                  const next = new Set(selected);
                  if (on) next.add(c.id);
                  else next.delete(c.id);
                  setSelected(next);
                }}
              />
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

export function CasesPanel({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const { auth, can } = useAuth();
  const myDisplayName = auth?.user?.displayName ?? null;
  const state = useApi<CasesView>(`/api/requirements/${detail.reqId}/cases`);
  useLive(state.reload, detail.reqId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { filter, setFilter, sort, setSort } = useCasesUrlState();
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const gen = detail.stages.find((s) => s.key === 'case_generation');
  const planApproved = detail.stages.find((s) => s.key === 'plan_approval')?.status === 'completed';

  return (
    <AsyncView state={state}>
      {(v) => {
        const facets = deriveFacets(v.cases);
        const visible = sortCases(filterCases(v.cases, filter, myDisplayName), sort);
        const chosen = v.cases.filter((c) => selected.has(c.id));
        const visibleSelectedCount = visible.filter((c) => selected.has(c.id)).length;
        const allVisibleChecked = visible.length > 0 && visibleSelectedCount === visible.length;
        const someVisibleChecked = visibleSelectedCount > 0;
        const toggleAllVisible = (on: boolean) => {
          const next = new Set(selected);
          if (on) visible.forEach((c) => next.add(c.id));
          else visible.forEach((c) => next.delete(c.id));
          setSelected(next);
        };
        const groups = groupByArea(visible);
        return (
          <div className={cn('space-y-4', chosen.length > 0 && 'pb-56')}>
            <Card>
              <CardHeader
                title="Test cases"
                subtitle={`Written by the Test Case Writer agent with ${v.command} from the approved plan. Approve or reject one by one or in bulk; approved cases are locked.`}
                actions={
                  <div className="flex items-center gap-2">
                    {v.cases.length > 0 && (
                      <ExportButtons
                        content={v.cases.map((c) => c.content).join('\n\n---\n\n')}
                        filename={`${detail.reqId}-cases.md`}
                        title={`Test cases for ${detail.reqId}`}
                      />
                    )}
                    <Freshness state={state} />
                  </div>
                }
              />
              <CardBody className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-2">Case writer</span>
                  {gen && <StageBadge status={gen.status} />}
                  <span className="text-ink-2">· Approval</span>
                  <StageBadge status={v.stageStatus} />
                  <span className="text-ink-2">
                    · {v.counts.total} case(s): {v.counts.approved} approved, {v.counts.rejected} rejected,{' '}
                    {v.counts.open} open
                  </span>
                </div>
                {v.counts.changedAfterApproval > 0 && (
                  <p
                    role="alert"
                    className="flex items-center gap-2 rounded-md bg-critical/10 p-2 text-sm text-critical-ink"
                  >
                    <AlertTriangle className="h-4 w-4" aria-hidden /> {v.counts.changedAfterApproval} approved case(s)
                    were changed afterwards. Review them again.
                  </p>
                )}
                {gen?.status === 'blocked' && gen.note && <p className="text-sm text-critical-ink">{gen.note}</p>}
                <AgentCommandControl reqId={detail.reqId} command="/write-cases" />
                {v.cases.length === 0 && (
                  <div className="rounded-md border border-dashed border-border p-3 text-sm">
                    {planApproved ? (
                      <p>
                        Or run it in Claude Code: <CopyCommand command={v.command} />
                      </p>
                    ) : (
                      <p className="text-ink-2">The test plan must be approved first (Test plan tab).</p>
                    )}
                  </div>
                )}
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Case writer runs</h3>
                  <AgentRuns runs={v.runs} command={v.command} />
                </div>
              </CardBody>
            </Card>

            {v.cases.length > 0 && (
              <ScopeLockCard
                reqId={detail.reqId}
                view={v}
                canLock={can('case.decide') && detail.state === 'active'}
                onLocked={() => {
                  state.reload();
                  onDone();
                }}
              />
            )}
            {v.cases.length > 0 && (
              <Card>
                <CardHeader
                  title="Review cases"
                  subtitle="Narrow the list with search, chips or a preset; sort by clicking a column; group by area to act on a whole pack. Open a case to read it."
                />
                <CardBody className="space-y-3">
                  <CasesToolbar
                    filter={filter}
                    facets={facets}
                    totalCount={v.cases.length}
                    visibleCount={visible.length}
                    selectedCount={chosen.length}
                    searchRef={searchRef}
                    onChange={setFilter}
                    onClear={() => setFilter(EMPTY_FILTER)}
                  />
                  {visible.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-6 text-center text-sm text-ink-2">
                      No cases match the current filter.
                      <Button size="sm" variant="ghost" className="ml-2" onClick={() => setFilter(EMPTY_FILTER)}>
                        Clear filters
                      </Button>
                    </div>
                  ) : filter.groupByArea ? (
                    <div className="space-y-3">
                      {groups.map((g) => (
                        <AreaSection
                          key={g.area}
                          area={g.area}
                          cases={g.cases}
                          selected={selected}
                          setSelected={setSelected}
                          reqId={detail.reqId}
                          active={detail.state === 'active'}
                          hidden={filter.hiddenColumns}
                        />
                      ))}
                    </div>
                  ) : (
                    <Table>
                      <CaseTableHeader
                        sort={sort}
                        setSort={setSort}
                        hidden={filter.hiddenColumns}
                        allChecked={allVisibleChecked}
                        someChecked={someVisibleChecked}
                        onToggleAll={toggleAllVisible}
                      />
                      <tbody>
                        {visible.map((c) => (
                          <CaseRow
                            key={c.id}
                            c={c}
                            reqId={detail.reqId}
                            active={detail.state === 'active'}
                            selected={selected.has(c.id)}
                            hidden={filter.hiddenColumns}
                            onSelect={(on) => {
                              const next = new Set(selected);
                              if (on) next.add(c.id);
                              else next.delete(c.id);
                              setSelected(next);
                            }}
                          />
                        ))}
                      </tbody>
                    </Table>
                  )}
                  <div className="rounded-md border border-border p-3 text-sm text-ink-2">
                    {chosen.length === 0
                      ? 'Select cases to review. The action bar appears at the bottom of the window once anything is selected.'
                      : `${chosen.length} case${chosen.length === 1 ? '' : 's'} selected. Use the action bar at the bottom of the window to decide.`}
                    <span className="ml-2 text-xs text-ink-3">
                      Keys: <kbd className="rounded bg-surface px-1">/</kbd> focus search ·{' '}
                      <kbd className="rounded bg-surface px-1">Tab</kbd> +{' '}
                      <kbd className="rounded bg-surface px-1">Space</kbd> move &amp; toggle a row
                    </span>
                  </div>
                </CardBody>
              </Card>
            )}
            {v.cases.length > 0 && chosen.length > 0 && (
              <div
                role="region"
                aria-label="Bulk case decision"
                className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface shadow-[0_-4px_12px_rgba(16,24,40,0.08)]"
              >
                <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {chosen.length} selected
                      <span className="ml-1 text-ink-2">
                        ·{' '}
                        {chosen
                          .slice(0, 5)
                          .map((c) => c.id)
                          .join(', ')}
                        {chosen.length > 5 ? ` and ${chosen.length - 5} more` : ''}
                      </span>
                    </p>
                    <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                      Clear selection
                    </Button>
                  </div>
                  <DecisionForm
                    subject={`${chosen.length} case${chosen.length === 1 ? '' : 's'}`}
                    canDecide={can('case.decide') && detail.state === 'active'}
                    canComment={can('review.comment')}
                    waiting={v.stageStatus === 'waiting_approval'}
                    onSubmit={(decision, comment) =>
                      apiPost(`/api/requirements/${detail.reqId}/cases/decision`, {
                        decision,
                        comment,
                        cases: Object.fromEntries(chosen.map((c) => [c.id, c.contentHash])),
                      }).then(() => {
                        setSelected(new Set());
                        state.reload();
                        onDone();
                      })
                    }
                  />
                  <p className="text-xs text-ink-3">
                    Approve sets Status: Approved and your name and date in the case file. Reject sets Status:
                    Deprecated. Request changes keeps the case and adds your note to the plan's review history for{' '}
                    {v.command}.
                  </p>
                </div>
              </div>
            )}
            <Card>
              <CardHeader title="Decisions" />
              <CardBody>
                <DecisionList items={v.decisions} empty="No decision yet." />
              </CardBody>
            </Card>
          </div>
        );
      }}
    </AsyncView>
  );
}

// --- Timeline -------------------------------------------------------------------------------------------------------------
export function TimelinePanel({ detail }: { detail: RequirementDetail }) {
  const state = useApi<TimelineStage[]>(`/api/requirements/${detail.reqId}/timeline`);
  useLive(state.reload, detail.reqId);
  const [open, setOpen] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader
        title="Workflow timeline"
        subtitle="All 14 stages. Open a stage to see who owns it, the agent runs, decisions and files behind it."
        actions={<Freshness state={state} />}
      />
      <CardBody>
        <AsyncView state={state}>
          {(stages) => (
            <ol className="relative space-y-2 border-l border-border pl-5" aria-label="Workflow timeline">
              {stages.map((s) => {
                const expanded = open === s.key;
                const has = s.runs.length + s.decisions.length + s.artifacts.length;
                return (
                  <li key={s.key} className="relative">
                    <span
                      className={cn(
                        'absolute top-2.5 -left-[25px] h-2.5 w-2.5 rounded-full border-2 border-surface',
                        s.status === 'completed'
                          ? 'bg-good'
                          : s.status === 'failed' || s.status === 'blocked'
                            ? 'bg-critical'
                            : s.status === 'running' || s.status === 'waiting_approval'
                              ? 'bg-warning'
                              : 'bg-ink-3',
                      )}
                      aria-hidden
                    />
                    <button
                      className="flex w-full cursor-pointer flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                      onClick={() => setOpen(expanded ? null : s.key)}
                      aria-expanded={expanded}
                    >
                      {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      <span className="font-mono text-xs text-ink-3">{s.ordinal}</span>
                      <span className="font-medium">{s.label}</span>
                      <StageBadge status={s.status} />
                      <span className="text-xs text-ink-2">
                        {s.ownerKind === 'agent' ? 'Agent' : s.ownerKind === 'system' ? 'System' : 'Owner'}:{' '}
                        {s.owner ?? '—'}
                      </span>
                      {has > 0 && <span className="text-xs text-ink-3">· {has} item(s)</span>}
                    </button>
                    {expanded && (
                      <div className="mt-1 ml-6 space-y-3 rounded-md border border-border p-3 text-sm">
                        <Facts
                          rows={[
                            ['Started', s.startedAt ? formatDateTime(s.startedAt) : '—'],
                            ['Completed', s.completedAt ? formatDateTime(s.completedAt) : '—'],
                            ['Note', s.note ?? '—'],
                          ]}
                        />
                        {s.runs.length > 0 && <AgentRuns runs={s.runs} command={s.runs[0].command} />}
                        {s.decisions.length > 0 && <DecisionList items={s.decisions} empty="" />}
                        {s.artifacts.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {s.artifacts.map((a) => (
                              <Button key={a} size="sm" variant="ghost" onClick={() => setViewing(a)}>
                                <FileText className="h-4 w-4" aria-hidden /> {a}
                              </Button>
                            ))}
                          </div>
                        )}
                        {!has && <EmptyState title="Nothing recorded for this stage yet" />}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </AsyncView>
        {viewing && <FileViewer path={viewing} onClose={() => setViewing(null)} />}
      </CardBody>
    </Card>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
