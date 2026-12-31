// v2 Phase 6: Manual Validation. The Test Lead's sampling policy, the sample of eligible critical-flow cases for a
// requirement or a suite (with why each case was chosen), assignment, the tester's own task (steps, result, evidence;
// the automation result stays hidden until they submit), reconciliation decisions and authorized exceptions, and the
// release status they lead to. The server checks every permission; this page only hides controls a person cannot use.
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, EyeOff, Paperclip, ShieldAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type {
  ManualOverview,
  ManualPolicy,
  ManualScopeView,
  ManualStatus,
  ManualTaskDetail,
  ManualTaskInfo,
  ReleaseReadiness,
  ReleaseStatus,
} from '@shared/types';
import { ResultBadge } from '../components/badges';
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
import { ReleaseApprovalPanel } from '../components/ReleaseApproval';
import { useAuth } from '../lib/auth';
import { useLifecycleReload, useManualReload, useRunsReload } from '../lib/live';
import { href } from '../lib/router';
import { cn, formatDateTime } from '../lib/utils';

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));
const textArea = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3';

export const MANUAL_STATUS: Record<ManualStatus, { tone: BadgeTone; label: string }> = {
  pending: { tone: 'muted', label: 'Pending' },
  assigned: { tone: 'neutral', label: 'Assigned' },
  in_progress: { tone: 'accent', label: 'In progress' },
  passed: { tone: 'good', label: 'Passed' },
  failed: { tone: 'critical', label: 'Failed' },
  blocked: { tone: 'warning', label: 'Blocked' },
  mismatch: { tone: 'critical', label: 'Mismatch' },
};

export function ManualStatusBadge({ status }: { status: ManualStatus }) {
  return <Badge tone={MANUAL_STATUS[status].tone}>{MANUAL_STATUS[status].label}</Badge>;
}

const RELEASE_TONE: Record<ReleaseStatus, BadgeTone> = {
  ready: 'good',
  blocked_approval: 'warning',
  blocked_automation_pending: 'warning',
  blocked_automation_failed: 'critical',
  blocked_manual_pending: 'warning',
  blocked_manual_failed: 'critical',
  blocked_mismatch: 'critical',
};

export function ReleaseBadge({ r }: { r: ReleaseReadiness }) {
  return (
    <Badge tone={RELEASE_TONE[r.status]} title={r.blockers.map((b) => b.detail).join('\n') || undefined}>
      {r.status === 'ready' ? (
        <CheckCircle2 className="h-3 w-3" aria-hidden />
      ) : (
        <ShieldAlert className="h-3 w-3" aria-hidden />
      )}
      {r.label}
      {r.status === 'ready' && r.exceptions.length > 0 && ` (${r.exceptions.length} exception)`}
    </Badge>
  );
}

/** The release status with every blocker, exception and note, as a block. */
export function ReleasePanel({ r }: { r: ReleaseReadiness }) {
  return (
    <div className="space-y-2">
      <ReleaseBadge r={r} />
      {r.blockers.length > 0 && (
        <ul className="space-y-1 text-sm">
          {r.blockers.map((b, i) => (
            <li key={i} className="flex items-start gap-2">
              <Badge tone={RELEASE_TONE[b.status]} className="shrink-0">
                {b.label.replace('BLOCKED – ', '')}
              </Badge>
              <span className="text-ink-2">{b.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {r.exceptions.length > 0 && (
        <ul className="space-y-1 text-sm">
          {r.exceptions.map((e) => (
            <li key={e.exceptionId} className="text-ink-2">
              <Badge tone="serious">Exception</Badge> {e.caseId} ({e.blocker}) — authorized by {e.by},{' '}
              {formatDateTime(e.at)}: {e.reason}
            </li>
          ))}
        </ul>
      )}
      {r.notes.map((n) => (
        <p key={n} className="text-xs text-ink-3">
          {n}
        </p>
      ))}
    </div>
  );
}

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex gap-2 py-0.5 text-sm">
      <dt className="w-40 shrink-0 text-ink-2">{k}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function ActionError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-sm text-critical-ink">
      {error}
    </p>
  ) : null;
}

const scopeHref = (kind: string, id: string) => href('/manual', { kind, id });
const taskHref = (id: number) => href('/manual', { task: String(id) });

function TasksTable({ tasks, showScope }: { tasks: ManualTaskInfo[]; showScope?: boolean }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Case</Th>
          {showScope && <Th>Scope</Th>}
          <Th>Why selected</Th>
          <Th>Assignee</Th>
          <Th>Due</Th>
          <Th>Status</Th>
          <Th>Automation</Th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.taskId}>
            <Td>
              <a className="text-accent hover:underline" href={taskHref(t.taskId)}>
                <span className="font-mono text-xs">{t.caseId}</span> <span className="text-sm">{t.caseTitle}</span>
              </a>
              {t.caseChanged && (
                <Badge tone="warning" className="ml-1" title="The case's steps changed since it was sampled">
                  case changed
                </Badge>
              )}
            </Td>
            {showScope && (
              <Td className="text-xs">
                <a className="text-accent hover:underline" href={scopeHref(t.scopeKind, t.scopeId)}>
                  {t.scopeId}
                </a>
              </Td>
            )}
            <Td className="text-xs text-ink-2">{t.reasons.join(' · ')}</Td>
            <Td className="text-sm">{t.assignee?.name ?? <span className="text-ink-3">not assigned</span>}</Td>
            <Td className="text-xs">
              {t.dueAt ? formatDateTime(t.dueAt) : '—'}
              {t.overdue && (
                <Badge tone="critical" className="ml-1">
                  overdue
                </Badge>
              )}
            </Td>
            <Td>
              <ManualStatusBadge status={t.status} />
              {t.exception && (
                <Badge tone="serious" className="ml-1" title={t.exception.reason}>
                  exception
                </Badge>
              )}
            </Td>
            <Td>
              <AutomationCell t={t} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function AutomationCell({ t }: { t: Pick<ManualTaskInfo, 'automation' | 'automationHidden'> }) {
  if (t.automationHidden)
    return (
      <span
        className="inline-flex items-center gap-1 text-xs text-ink-3"
        title="Hidden until the manual result is submitted"
      >
        <EyeOff className="h-3 w-3" aria-hidden /> hidden
      </span>
    );
  if (!t.automation?.projects.length) return <span className="text-xs text-ink-3">no result</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {t.automation.projects.map((p) => (
        <a
          key={p.project}
          href={href('/runs', { run: p.runId })}
          className="inline-flex items-center gap-1 text-xs"
          title={`${formatDateTime(p.at)}${p.buildNo ? ` · Build #${p.buildNo}` : ''}`}
        >
          <ResultBadge status={p.status} /> <span className="text-ink-2">{p.project}</span>
        </a>
      ))}
    </span>
  );
}

// --- policy ----------------------------------------------------------------------------------------------------------
function PolicyCard({ policy, onSaved }: { policy: ManualPolicy; onSaved: () => void }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(policy);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/manual/policy', { ...draft, reason });
      setEditing(false);
      setReason('');
      onSaved();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title="Sampling policy"
        subtitle={
          policy.policyId
            ? `Set by ${policy.setBy} on ${formatDateTime(policy.setAt)}: ${policy.reason}`
            : 'Built-in default: no Test Lead has set a policy yet.'
        }
        actions={
          can('manual.policy') && !editing ? (
            <Button
              size="sm"
              onClick={() => {
                setDraft(policy);
                setEditing(true);
              }}
            >
              Change policy
            </Button>
          ) : null
        }
      />
      <CardBody>
        {!editing ? (
          <dl>
            <Fact k="Sample size">
              {policy.percent}% of eligible cases, rounded up (at least 1 when any case is eligible)
            </Fact>
            <Fact k="Eligible">
              Approved or Automated cases with Criticality: Critical
              {policy.eligibility === 'critical_or_high' ? ', or High priority' : ''}
            </Fact>
            <Fact k="Selection">
              {[
                policy.includeFailing && 'previously failing first',
                policy.perFeature && 'at least one per feature',
                policy.includeChanged && 'cases affected by changed files',
                'then High priority',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Fact>
            <Fact k="Due">{policy.dueDays} day(s) after assignment</Fact>
            <Fact k="Evidence">
              {policy.evidenceRequired === 'never'
                ? 'optional'
                : policy.evidenceRequired === 'failed'
                  ? 'required for a failed result'
                  : 'required for every result'}
            </Fact>
          </dl>
        ) : (
          <form
            className="grid gap-3 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="text-sm">
              <span className="mb-1 block text-ink-2">Percent of eligible cases</span>
              <Input
                type="number"
                min={1}
                max={100}
                value={draft.percent}
                onChange={(e) => setDraft({ ...draft, percent: Number(e.target.value) })}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-2">Eligible cases</span>
              <Select
                className="w-full"
                value={draft.eligibility}
                onChange={(e) => setDraft({ ...draft, eligibility: e.target.value as ManualPolicy['eligibility'] })}
              >
                <option value="critical">Criticality: Critical</option>
                <option value="critical_or_high">Critical, or High priority</option>
              </Select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-2">Due after (days)</span>
              <Input
                type="number"
                min={1}
                max={60}
                value={draft.dueDays}
                onChange={(e) => setDraft({ ...draft, dueDays: Number(e.target.value) })}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-2">Evidence</span>
              <Select
                className="w-full"
                value={draft.evidenceRequired}
                onChange={(e) =>
                  setDraft({ ...draft, evidenceRequired: e.target.value as ManualPolicy['evidenceRequired'] })
                }
              >
                <option value="never">Optional</option>
                <option value="failed">Required for a failed result</option>
                <option value="always">Required for every result</option>
              </Select>
            </label>
            <fieldset className="space-y-1 text-sm md:col-span-2">
              {(
                [
                  ['includeFailing', 'Include previously failing cases'],
                  ['perFeature', 'At least one case per feature'],
                  ['includeChanged', 'Prefer cases affected by changed files'],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft[k]}
                    onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <label className="text-sm md:col-span-2">
              <span className="mb-1 block text-ink-2">Reason (required, recorded in the audit)</span>
              <textarea
                className={cn(textArea, 'h-16')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
              />
            </label>
            <div className="flex gap-2 md:col-span-2">
              <Button variant="primary" size="sm" type="submit" disabled={busy || !reason.trim()}>
                Save policy
              </Button>
              <Button size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
            <div className="md:col-span-2">
              <ActionError error={error} />
              <p className="text-xs text-ink-3">
                A new policy applies to samples calculated from now on; existing samples keep the policy they were
                calculated with.
              </p>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}

// --- overview --------------------------------------------------------------------------------------------------------
function OverviewView() {
  const state = useApi<ManualOverview>('/api/manual');
  const suites = useApi<{ features: { feature: string; suites: { suiteId: string; name: string }[] }[] }>(
    '/api/suites',
  );
  const reqs = useApi<{ reqId: string; title: string }[]>('/api/requirements?state=active');
  useManualReload(state.reload);
  useLifecycleReload(state.reload);
  useRunsReload(state.reload);
  const { auth } = useAuth();
  const [pick, setPick] = useState('');
  return (
    <AsyncView state={state}>
      {(o) => (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="My manual validation"
              subtitle={
                auth?.user
                  ? 'Cases assigned to you. Their automation result stays hidden until you submit your own.'
                  : 'Sign in to see the cases assigned to you.'
              }
              actions={<Freshness state={state} />}
            />
            <CardBody>
              {o.myTasks.length ? (
                <TasksTable tasks={o.myTasks} showScope />
              ) : (
                <p className="text-sm text-ink-2">{auth?.user ? 'Nothing assigned to you.' : 'Not signed in.'}</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Release status by scope"
              subtitle="Every requirement or suite with a manual sample. Open a scope to calculate, assign and reconcile."
            />
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-sm">
                  <span className="mb-1 block text-ink-2">Open a scope</span>
                  <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Scope">
                    <option value="">Choose a requirement or a suite…</option>
                    <optgroup label="Requirements">
                      {(reqs.data ?? []).map((r) => (
                        <option key={r.reqId} value={`requirement|${r.reqId}`}>
                          {r.reqId} — {r.title}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Suites">
                      {(suites.data?.features ?? []).flatMap((f) =>
                        f.suites.map((s) => (
                          <option key={s.suiteId} value={`suite|${s.suiteId}`}>
                            {s.suiteId} — {s.name}
                          </option>
                        )),
                      )}
                    </optgroup>
                  </Select>
                </label>
                <a
                  className={cn(
                    'inline-flex h-9 items-center rounded-md border border-border px-3 text-sm',
                    !pick && 'pointer-events-none opacity-50',
                  )}
                  aria-disabled={!pick}
                  href={pick ? scopeHref(pick.split('|')[0], pick.split('|')[1]) : undefined}
                >
                  Open
                </a>
              </div>
              {o.scopes.length ? (
                <Table>
                  <thead>
                    <tr>
                      <Th>Scope</Th>
                      <Th>Sample</Th>
                      <Th>Progress</Th>
                      <Th>Release status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.scopes.map((s) => (
                      <tr key={`${s.scopeKind}|${s.scopeId}`}>
                        <Td>
                          <a className="text-accent hover:underline" href={scopeHref(s.scopeKind, s.scopeId)}>
                            {s.title}
                          </a>
                          <div className="text-xs text-ink-3">{s.scopeKind}</div>
                        </Td>
                        <Td className="text-xs">
                          {s.sample
                            ? `${s.sample.progress.selected} selected of ${s.sample.eligibleCount} eligible (required ${s.sample.requiredCount})`
                            : '—'}
                          {s.populationChanged && (
                            <Badge tone="warning" className="ml-1">
                              eligible cases changed
                            </Badge>
                          )}
                        </Td>
                        <Td className="text-xs">
                          {s.sample &&
                            `${s.sample.progress.withResult} with result · ${s.sample.progress.open} open${s.sample.progress.overdue ? ` · ${s.sample.progress.overdue} overdue` : ''}`}
                        </Td>
                        <Td>
                          <ReleaseBadge r={s.readiness} />
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              ) : (
                <EmptyState title="No manual sample yet">
                  Open a requirement (after its CI execution passed) or a suite to calculate its sample.
                </EmptyState>
              )}
            </CardBody>
          </Card>

          <PolicyCard policy={o.policy} onSaved={state.reload} />

          {o.openTasks.length > 0 && (
            <Card>
              <CardHeader title="All open samples" subtitle={`${o.openTasks.length} selected case(s)`} />
              <CardBody>
                <TasksTable tasks={o.openTasks} showScope />
              </CardBody>
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

// --- one scope -------------------------------------------------------------------------------------------------------
function AssignControl({
  t,
  people,
  onDone,
}: {
  t: ManualTaskInfo;
  people: ManualScopeView['assignees'];
  onDone: () => void;
}) {
  const [userId, setUserId] = useState(t.assignee ? String(t.assignee.userId) : '');
  const [error, setError] = useState<string | null>(null);
  const assign = async () => {
    setError(null);
    try {
      await apiPost(`/api/manual/tasks/${t.taskId}/assign`, { userId: Number(userId) });
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Select
        className="h-8"
        aria-label={`Assignee for ${t.caseId}`}
        value={userId}
        onChange={(e) => setUserId(e.target.value)}
      >
        <option value="">Choose…</option>
        {people.map((p) => (
          <option key={p.userId} value={p.userId}>
            {p.name}
          </option>
        ))}
      </Select>
      <Button size="sm" disabled={!userId || userId === String(t.assignee?.userId ?? '')} onClick={() => void assign()}>
        {t.assignee ? 'Reassign' : 'Assign'}
      </Button>
      <ActionError error={error} />
    </div>
  );
}

function ScopeView({ kind, id }: { kind: string; id: string }) {
  const state = useApi<ManualScopeView>(
    `/api/manual/scope?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`,
  );
  useManualReload(state.reload);
  useRunsReload(state.reload);
  useLifecycleReload(state.reload);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const calculate = async (needsReason: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/manual/samples', { scopeKind: kind, scopeId: id, ...(needsReason ? { reason } : {}) });
      setReason('');
      state.reload();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AsyncView state={state}>
      {(v) => (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title={v.title}
              subtitle={
                <span>
                  {v.scopeKind === 'requirement' ? 'Requirement' : 'Suite'} ·{' '}
                  <a
                    className="text-accent hover:underline"
                    href={
                      v.scopeKind === 'requirement'
                        ? href('/requirements', { id: v.scopeId })
                        : href('/suites', { id: v.scopeId })
                    }
                  >
                    open {v.scopeKind === 'requirement' ? 'in Requirement Studio' : 'in Suite Control Center'}
                  </a>
                </span>
              }
              actions={<Freshness state={state} />}
            />
            <CardBody className="space-y-4">
              <ReleasePanel r={v.readiness} />
              <ReleaseApprovalPanel kind={v.scopeKind} id={v.scopeId} />
            </CardBody>
          </Card>

          {v.sample ? (
            <Card>
              <CardHeader
                title={`Sample ${v.sample.sampleId}`}
                subtitle={`Calculated by ${v.sample.createdBy} on ${formatDateTime(v.sample.createdAt)} · ${v.sample.policy.percent}% of ${v.sample.eligibleCount} eligible → ${v.sample.requiredCount} required, ${v.sample.progress.selected} selected${v.sample.buildNo ? ` · latest build then: #${v.sample.buildNo}` : ''}${v.sample.lockedAt ? ` · validation started ${formatDateTime(v.sample.lockedAt)}` : ''}`}
              />
              <CardBody className="space-y-3">
                {v.populationChanged && (
                  <p
                    role="status"
                    className="flex items-start gap-2 rounded-md border border-warning/50 p-2 text-sm text-warning-ink"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    The eligible cases changed since this sample was calculated ({v.preview.eligible.length} eligible
                    now, {v.preview.requiredCount} required). The sample is not changed by itself: calculate a new one
                    with a reason if it should follow.
                  </p>
                )}
                {v.sample.tasks.length ? (
                  <>
                    <TasksTable tasks={v.sample.tasks} />
                    {v.can.assign &&
                      v.sample.tasks.some((t) => ['pending', 'assigned', 'in_progress'].includes(t.status)) && (
                        <div className="space-y-1">
                          <p className="text-sm font-medium">Assign</p>
                          {v.assignees.length ? (
                            <ul className="space-y-1">
                              {v.sample.tasks
                                .filter((t) => ['pending', 'assigned', 'in_progress'].includes(t.status))
                                .map((t) => (
                                  <li key={t.taskId} className="flex flex-wrap items-center gap-2 text-sm">
                                    <span className="w-24 font-mono text-xs">{t.caseId}</span>
                                    <AssignControl t={t} people={v.assignees} onDone={state.reload} />
                                  </li>
                                ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-ink-2">
                              No account may perform manual validation. Create one with npm run dashboard:users.
                            </p>
                          )}
                        </div>
                      )}
                  </>
                ) : (
                  <p className="text-sm text-ink-2">
                    No eligible critical-flow case when calculated: no manual check is required.
                  </p>
                )}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title={v.sample ? 'If you calculated a new sample now' : 'Sample to calculate'}
              subtitle={`${v.preview.eligible.length} eligible critical-flow case(s) → ${v.preview.requiredCount} required (${v.policy.percent}%, rounded up)`}
            />
            <CardBody className="space-y-3">
              {v.preview.notes.map((n) => (
                <p key={n} className="text-sm text-ink-2">
                  {n}
                </p>
              ))}
              {v.preview.selected.length > 0 && (
                <Table>
                  <thead>
                    <tr>
                      <Th>Case</Th>
                      <Th>Why it would be selected</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.preview.selected.map((s) => (
                      <tr key={s.id}>
                        <Td className="font-mono text-xs">{s.id}</Td>
                        <Td className="text-xs text-ink-2">{s.reasons.join(' · ')}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
              {v.preview.eligible.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-ink-2">
                    All eligible cases ({v.preview.eligible.length})
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {v.preview.eligible.map((c) => (
                      <li key={c.id} className="text-xs">
                        <span className="font-mono">{c.id}</span> {c.title} · {c.priority ?? 'no priority'} ·{' '}
                        {c.criticality ?? 'no criticality'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {v.cannotSample ? (
                <p className="text-sm text-ink-2">{v.cannotSample}</p>
              ) : v.can.sample ? (
                <div className="space-y-2">
                  {v.sample && (
                    <label className="block text-sm">
                      <span className="mb-1 block text-ink-2">
                        Reason for a new sample (required; the current one is kept as superseded
                        {v.sample.lockedAt ? ' — validation has already started' : ''})
                      </span>
                      <textarea
                        className={cn(textArea, 'h-16')}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={1000}
                      />
                    </label>
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy || (!!v.sample && !reason.trim())}
                    onClick={() => void calculate(!!v.sample)}
                  >
                    <ClipboardCheck className="h-4 w-4" aria-hidden />{' '}
                    {v.sample ? 'Calculate a new sample' : 'Calculate sample'}
                  </Button>
                  <ActionError error={error} />
                </div>
              ) : (
                <p className="text-sm text-ink-3">A Test Lead calculates the sample (manual.assign).</p>
              )}
            </CardBody>
          </Card>

          {v.previousSamples.length > 0 && (
            <Card>
              <CardHeader title="Earlier samples" subtitle="Superseded samples and their results are kept." />
              <CardBody>
                <ul className="space-y-1 text-sm">
                  {v.previousSamples.map((s) => (
                    <li key={s.sampleId}>
                      Sample {s.sampleId}: {s.progress.selected} selected, {s.progress.withResult} with result —
                      calculated by {s.createdBy} {formatDateTime(s.createdAt)}; superseded by {s.supersededBy}{' '}
                      {formatDateTime(s.supersededAt)}: {s.supersedeReason}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

// --- one task --------------------------------------------------------------------------------------------------------
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result.replace(/^data:[^,]*,/, '') : '');
    r.onerror = () => reject(r.error ?? new Error('could not read the file'));
    r.readAsDataURL(file);
  });
}

function ResultForm({ t, onDone }: { t: ManualTaskDetail; onDone: () => void }) {
  const [outcome, setOutcome] = useState<'passed' | 'failed' | 'blocked'>('passed');
  const [actual, setActual] = useState('');
  const [notes, setNotes] = useState('');
  const [environment, setEnvironment] = useState('');
  const [defect, setDefect] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/manual/tasks/${t.taskId}/results`, {
        outcome,
        actualResult: actual,
        notes,
        environment,
        defectRef: defect,
      });
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="mb-1 text-ink-2">Result</legend>
        {(['passed', 'failed', 'blocked'] as const).map((o) => (
          <label key={o} className="flex items-center gap-1">
            <input type="radio" name="outcome" checked={outcome === o} onChange={() => setOutcome(o)} />
            {o === 'passed' ? 'Passed' : o === 'failed' ? 'Failed' : 'Blocked (could not execute)'}
          </label>
        ))}
      </fieldset>
      <label className="block text-sm">
        <span className="mb-1 block text-ink-2">Actual result (required)</span>
        <textarea
          className={cn(textArea, 'h-20')}
          value={actual}
          onChange={(e) => setActual(e.target.value)}
          maxLength={5000}
        />
      </label>
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-ink-2">Environment</span>
          <Input
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
            maxLength={300}
            placeholder="e.g. QA, Chrome 131"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-2">Defect raised (Jira key or link)</span>
          <Input value={defect} onChange={(e) => setDefect(e.target.value)} maxLength={300} />
        </label>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block text-ink-2">Notes</span>
        <textarea
          className={cn(textArea, 'h-14')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={5000}
        />
      </label>
      <p className="text-xs text-ink-3">
        Evidence:{' '}
        {t.evidenceRule === 'never'
          ? 'optional.'
          : t.evidenceRule === 'failed'
            ? 'attach at least one file before submitting a failed result.'
            : 'attach at least one file before submitting.'}{' '}
        A submitted result cannot be changed; a retest adds a new one.
      </p>
      <Button variant="primary" size="sm" type="submit" disabled={busy || !actual.trim()}>
        Submit result
      </Button>
      <ActionError error={error} />
    </form>
  );
}

function EvidenceUpload({ taskId, onDone }: { taskId: number; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Evidence must be at most 10 MB.');
      await apiPost(`/api/manual/tasks/${taskId}/evidence`, { name: file.name, contentBase64: await readBase64(file) });
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-accent">
        <Paperclip className="h-4 w-4" aria-hidden /> {busy ? 'Uploading…' : 'Attach evidence'}
        <input
          type="file"
          className="sr-only"
          accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log,.json,.webm,.mp4"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
      </label>
      <p className="text-xs text-ink-3">
        Screenshots, PDF, text or log, JSON, or a short video; up to 10 MB. Kept, never deleted.
      </p>
      <ActionError error={error} />
    </div>
  );
}

function DecisionForm({ t, onDone }: { t: ManualTaskDetail; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [defect, setDefect] = useState('');
  const [authorize, setAuthorize] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const post = async (path: string, body: unknown) => {
    setError(null);
    try {
      await apiPost(path, body);
      setReason('');
      setAuthorize(false);
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };
  return (
    <div className="space-y-2">
      <label className="block text-sm">
        <span className="mb-1 block text-ink-2">Reason (required, recorded in the audit)</span>
        <textarea
          className={cn(textArea, 'h-16')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={2000}
        />
      </label>
      {t.can.resolve && (
        <label className="block text-sm">
          <span className="mb-1 block text-ink-2">Defect (Jira key or link)</span>
          <Input value={defect} onChange={(e) => setDefect(e.target.value)} maxLength={300} />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {t.can.resolve &&
          t.status !== 'blocked' &&
          !(t.status === 'failed' && t.resolution?.kind === 'confirm_failure') && (
            <Button
              size="sm"
              disabled={!reason.trim()}
              onClick={() =>
                void post(`/api/manual/tasks/${t.taskId}/resolve`, {
                  kind: 'confirm_failure',
                  reason,
                  defectRef: defect,
                })
              }
            >
              Confirm the failure
            </Button>
          )}
        {t.can.resolve && (
          <Button
            size="sm"
            disabled={!reason.trim()}
            onClick={() =>
              void post(`/api/manual/tasks/${t.taskId}/resolve`, { kind: 'retest', reason, defectRef: defect })
            }
          >
            Ask for a retest
          </Button>
        )}
      </div>
      {t.can.except && (
        <div className="space-y-1 rounded-md border border-serious/40 p-2">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={authorize} onChange={(e) => setAuthorize(e.target.checked)} />
            <span>
              I authorize releasing despite this {t.status} result. The result stays {t.status}; the exception is
              recorded with my name and cannot be removed.
            </span>
          </label>
          <Button
            size="sm"
            disabled={!authorize || reason.trim().length < 20}
            onClick={() => void post(`/api/manual/tasks/${t.taskId}/exception`, { authorize: true, reason })}
          >
            Authorize exception
          </Button>
          <p className="text-xs text-ink-3">The reason must be at least 20 characters.</p>
        </div>
      )}
      <ActionError error={error} />
    </div>
  );
}

function TaskView({ taskId }: { taskId: string }) {
  const state = useApi<ManualTaskDetail>(`/api/manual/tasks/${encodeURIComponent(taskId)}`);
  useManualReload(state.reload);
  useRunsReload(state.reload);
  const [error, setError] = useState<string | null>(null);
  const start = async (id: number) => {
    setError(null);
    try {
      await apiPost(`/api/manual/tasks/${id}/start`, {});
      state.reload();
    } catch (err) {
      setError(errText(err));
    }
  };
  return (
    <AsyncView state={state}>
      {(t) => (
        <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
          <div className="space-y-4">
            <Card>
              <CardHeader
                title={
                  <span>
                    <span className="font-mono">{t.caseId}</span> — {t.caseTitle}
                  </span>
                }
                subtitle={
                  <span className="flex flex-wrap items-center gap-2">
                    <ManualStatusBadge status={t.status} />
                    <a className="text-accent hover:underline" href={scopeHref(t.scopeKind, t.scopeId)}>
                      {t.scopeId} · sample {t.sampleId}
                    </a>
                  </span>
                }
                actions={<Freshness state={state} />}
              />
              <CardBody className="space-y-3">
                {t.case.missing && (
                  <p role="alert" className="text-sm text-critical-ink">
                    This case is no longer in the case files.
                  </p>
                )}
                {t.caseChanged && (
                  <p role="status" className="text-sm text-warning-ink">
                    The case's steps changed since it was sampled. Follow the steps below (the current file); your
                    result records which version you followed.
                  </p>
                )}
                <dl>
                  <Fact k="Why selected">{t.reasons.join(' · ')}</Fact>
                  <Fact k="Case status">{t.case.status ?? '—'}</Fact>
                  <Fact k="Data impact">{t.case.dataImpact ?? '—'}</Fact>
                  <Fact k="Case file">
                    <span className="font-mono text-xs">{t.case.file ?? '—'}</span>
                  </Fact>
                </dl>
                {t.case.startingPoint && (
                  <div>
                    <p className="text-sm font-medium">Starting point</p>
                    <p className="text-sm text-ink-2">{t.case.startingPoint}</p>
                  </div>
                )}
                <div>
                  <p className="text-sm font-medium">Steps</p>
                  <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                    {t.case.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
                <div>
                  <p className="text-sm font-medium">Expected</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm">
                    {t.case.expected.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
                {t.case.dataImpact && !/read-only/i.test(t.case.dataImpact) && (
                  <p className="flex items-start gap-2 text-sm text-warning-ink">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> This case changes shared demo data
                    ({t.case.dataImpact}): everyone using the demo sees it.
                  </p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Results" subtitle="Append-only: the latest result counts." />
              <CardBody className="space-y-3">
                {t.results.length ? (
                  <ul className="space-y-2">
                    {t.results.map((r) => (
                      <li key={r.resultId} className="rounded-md border border-border p-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <ResultBadge status={r.outcome} /> by {r.tester}, {formatDateTime(r.submittedAt)}
                          {r.environment && <span className="text-ink-2">· {r.environment}</span>}
                          {r.defectRef && <Badge tone="critical">defect {r.defectRef}</Badge>}
                          {r.caseChanged && <Badge tone="warning">followed changed steps</Badge>}
                        </div>
                        <p className="mt-1">{r.actualResult}</p>
                        {r.notes && <p className="mt-1 text-ink-2">{r.notes}</p>}
                        {r.automationAtSubmit && (
                          <p className="mt-1 text-xs text-ink-3">
                            Automation when submitted: {r.automationAtSubmit.status ?? 'no result'}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-2">No result yet.</p>
                )}
                {t.resolutions.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {t.resolutions.map((d) => (
                      <li key={d.resolutionId}>
                        <Badge tone={d.kind === 'retest' ? 'accent' : 'critical'}>
                          {d.kind === 'retest' ? 'Retest requested' : 'Failure confirmed'}
                        </Badge>{' '}
                        by {d.by}, {formatDateTime(d.at)}: {d.reason}
                        {d.defectRef && ` (defect ${d.defectRef})`}
                      </li>
                    ))}
                  </ul>
                )}
                {t.exceptions.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {t.exceptions.map((e) => (
                      <li key={e.exceptionId}>
                        <Badge tone="serious">Exception</Badge> for the {e.blocker} result {e.resultId}, authorized by{' '}
                        {e.by}, {formatDateTime(e.at)}: {e.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Assignment" />
              <CardBody className="space-y-2">
                <dl>
                  <Fact k="Assignee">{t.assignee?.name ?? 'not assigned'}</Fact>
                  <Fact k="Assigned by">{t.assignedBy ? `${t.assignedBy}, ${formatDateTime(t.assignedAt)}` : '—'}</Fact>
                  <Fact k="Due">
                    {t.dueAt ? formatDateTime(t.dueAt) : '—'}
                    {t.overdue && (
                      <Badge tone="critical" className="ml-1">
                        overdue
                      </Badge>
                    )}
                  </Fact>
                  <Fact k="Started">{t.startedAt ? formatDateTime(t.startedAt) : '—'}</Fact>
                </dl>
                {t.can.start && (
                  <Button variant="primary" size="sm" onClick={() => void start(t.taskId)}>
                    Start validation
                  </Button>
                )}
                <ActionError error={error} />
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Automation result" />
              <CardBody className="text-sm">
                {t.automationHidden ? (
                  <p className="flex items-start gap-2 text-ink-2">
                    <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Hidden until a manual result is
                    submitted, so the check stays independent.
                  </p>
                ) : (
                  <AutomationCell t={t} />
                )}
              </CardBody>
            </Card>

            {t.can.submit && (
              <Card>
                <CardHeader title="Record your result" />
                <CardBody>
                  <ResultForm t={t} onDone={state.reload} />
                </CardBody>
              </Card>
            )}

            <Card>
              <CardHeader title="Evidence" subtitle={`${t.evidence.length} file(s)`} />
              <CardBody className="space-y-2">
                {t.evidence.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {t.evidence.map((e) => (
                      <li key={e.evidenceId} className="flex items-center gap-2">
                        <a
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                          href={`/api/manual/evidence/${e.evidenceId}`}
                          download
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden /> {e.fileName}
                        </a>
                        <span className="text-xs text-ink-3">
                          {Math.ceil(e.byteSize / 1024)} KB · {e.uploadedBy} · {formatDateTime(e.uploadedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {t.can.attach && <EvidenceUpload taskId={t.taskId} onDone={state.reload} />}
              </CardBody>
            </Card>

            {(t.can.resolve || t.can.except) && (
              <Card>
                <CardHeader
                  title="Decide on this result"
                  subtitle="A failure cannot be marked passed: confirm it, ask for a retest, or authorize an exception."
                />
                <CardBody>
                  <DecisionForm t={t} onDone={state.reload} />
                </CardBody>
              </Card>
            )}
          </div>
        </div>
      )}
    </AsyncView>
  );
}

export function ManualValidationPage({ params }: { params: URLSearchParams }) {
  const task = params.get('task');
  const kind = params.get('kind');
  const id = params.get('id');
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-lg font-semibold">Manual Validation</h1>
        <p className="text-sm text-ink-2">
          A share of the eligible critical-flow cases (10% unless the Test Lead's policy says otherwise) is checked by
          hand before a release. Testers record independent results with evidence; the dashboard reconciles them with
          automation and shows what blocks the release.{' '}
          {(task || kind) && (
            <a className="text-accent hover:underline" href={href('/manual')}>
              All manual validation
            </a>
          )}
        </p>
      </div>
      {task ? <TaskView taskId={task} /> : kind && id ? <ScopeView kind={kind} id={id} /> : <OverviewView />}
    </div>
  );
}
