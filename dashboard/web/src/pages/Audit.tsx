import { AlertTriangle, CheckCircle2, CircleDashed, CircleSlash, Search } from 'lucide-react';
import { useState } from 'react';
import type { Approvals, AuditEvents, CaseApproval, GateApproval, GovernanceDecision } from '@shared/types';
import { CaseStatusBadge } from '../components/badges';
import { AsyncView, Freshness, NotAvailable } from '../components/states';
import { Badge, Button, Card, CardHeader, Input, Select, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useLifecycleReload, useLiveReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { formatDateTime } from '../lib/utils';
import { Tile } from './Overview';

const GATE_STATE: Record<
  GateApproval['state'],
  { tone: 'good' | 'warning' | 'muted'; icon: typeof CheckCircle2; label: string }
> = {
  answered: { tone: 'good', icon: CheckCircle2, label: 'Answered' },
  pending: { tone: 'warning', icon: CircleDashed, label: 'Waiting' },
  'no-answer': { tone: 'muted', icon: CircleSlash, label: 'No answer' },
};

function GateTable({ gates }: { gates: GateApproval[] }) {
  return (
    <Table aria-label="Gate questions and answers">
      <thead>
        <tr>
          <Th>Asked</Th>
          <Th>Gate</Th>
          <Th>Question</Th>
          <Th>Answer</Th>
          <Th>Answered</Th>
        </tr>
      </thead>
      <tbody>
        {gates.map((g) => {
          const st = GATE_STATE[g.state];
          const Icon = st.icon;
          return (
            <tr key={g.approvalId}>
              <Td className="text-xs whitespace-nowrap">
                {formatDateTime(g.requestedAt)}
                {g.workflowId && (
                  <div>
                    <a className="text-accent hover:underline" href={href('/workflows', { id: g.workflowId })}>
                      {g.command ?? 'workflow'}
                    </a>
                  </div>
                )}
              </Td>
              <Td className="text-xs">{g.gate ?? g.header ?? '—'}</Td>
              <Td className="max-w-md text-sm">
                {g.question ?? '—'}
                {g.options.length > 0 && <div className="text-xs text-ink-3">Options: {g.options.join(' · ')}</div>}
              </Td>
              <Td className="text-sm">
                <Badge tone={st.tone}>
                  <Icon className="h-3 w-3" aria-hidden />
                  {st.label}
                </Badge>{' '}
                {g.decision}
                {g.actor && <div className="text-xs text-ink-3">by {g.actor}</div>}
              </Td>
              <Td className="text-xs whitespace-nowrap">{formatDateTime(g.decidedAt)}</Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

type CaseScope = 'issues' | 'approved' | 'recorded' | 'all';

function CaseApprovals({ data }: { data: Approvals }) {
  const [scope, setScope] = useState<CaseScope>(data.cases.some((c) => c.issues.length) ? 'issues' : 'approved');
  const [text, setText] = useState('');
  const t = text.trim().toLowerCase();
  const rows = data.cases.filter(
    (c: CaseApproval) =>
      (scope === 'all' ||
        (scope === 'issues' && c.issues.length > 0) ||
        (scope === 'approved' && (c.status === 'Approved' || c.status === 'Automated')) ||
        (scope === 'recorded' && c.approver !== null)) &&
      (!t ||
        c.caseId.toLowerCase().includes(t) ||
        c.title.toLowerCase().includes(t) ||
        c.approvedField?.toLowerCase().includes(t)),
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Select aria-label="Which cases" value={scope} onChange={(e) => setScope(e.target.value as CaseScope)}>
          <option value="issues">With an approval issue ({data.cases.filter((c) => c.issues.length).length})</option>
          <option value="approved">Status Approved or Automated ({data.caseCounts.approvedStatus})</option>
          <option value="recorded">Approval recorded ({data.caseCounts.recorded})</option>
          <option value="all">All cases ({data.cases.length})</option>
        </Select>
        <Input
          className="max-w-xs"
          aria-label="Filter cases"
          placeholder="Case ID, title or approver"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      {rows.length ? (
        <Table aria-label="Case approvals">
          <thead>
            <tr>
              <Th>Case</Th>
              <Th>Status</Th>
              <Th>Approved field, as written</Th>
              <Th>Issues</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 400).map((c) => (
              <tr key={c.caseId}>
                <Td className="text-sm">
                  <a className="font-mono text-xs text-accent hover:underline" href={href('/cases', { id: c.caseId })}>
                    {c.caseId}
                  </a>{' '}
                  {c.title}
                  <div className="font-mono text-[11px] text-ink-3">
                    {c.file}:{c.line}
                    {c.fileUncommitted && <span className="ml-1 text-warning-ink">(uncommitted changes)</span>}
                  </div>
                </Td>
                <Td>
                  <CaseStatusBadge status={c.status} />
                </Td>
                <Td className="text-sm">
                  <span className="font-mono text-xs">{c.approvedField ?? '(no Approved line)'}</span>
                </Td>
                <Td className="text-xs">
                  {c.issues.length ? (
                    <ul className="space-y-0.5">
                      {c.issues.map((i) => (
                        <li key={i} className="flex items-start gap-1 text-warning-ink">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                          {i}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-ink-3">none</span>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <p className="px-4 py-3 text-sm text-ink-2">No case matches.</p>
      )}
      {rows.length > 400 && <p className="px-4 py-2 text-xs text-ink-3">Showing 400 of {rows.length}.</p>}
      <p className="px-4 py-2 text-xs text-ink-3">
        Read from the case files now. The approver and date are the person's own entry at Gate 1; the dashboard never
        fills them in. Uncommitted changes are not approved yet until they are reviewed in git.
      </p>
    </>
  );
}

function Actions({ params }: { params: URLSearchParams }) {
  const [text, setText] = useState(params.get('q') ?? '');
  const query = new URLSearchParams();
  for (const k of ['action', 'source', 'q']) if (params.get(k)) query.set(k, params.get(k)!);
  const state = useApi<AuditEvents>(`/api/audit/events${query.size ? `?${query}` : ''}`);
  useLiveReload(state.reload);
  const set = (key: string, value: string | null) => {
    const next = Object.fromEntries(params.entries());
    if (value) next[key] = value;
    else delete next[key];
    navigate('/audit', next, true);
  };
  return (
    <Card>
      <CardHeader title="Dashboard actions" subtitle="Everything the dashboard did on someone's request" />
      <AsyncView state={state}>
        {(d) => (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
              <Select
                aria-label="Action"
                value={params.get('action') ?? ''}
                onChange={(e) => set('action', e.target.value || null)}
              >
                <option value="">All actions</option>
                {d.actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Source"
                value={params.get('source') ?? ''}
                onChange={(e) => set('source', e.target.value || null)}
              >
                <option value="">All sources</option>
                {d.sources.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  set('q', text.trim() || null);
                }}
              >
                <Input
                  aria-label="Search actions"
                  placeholder="Subject or detail"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <Button size="sm" variant="ghost" type="submit" aria-label="Search">
                  <Search className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </form>
              <span className="ml-auto text-xs text-ink-3">
                {d.events.length} of {d.total}
              </span>
            </div>
            {d.events.length ? (
              <Table aria-label="Dashboard actions">
                <thead>
                  <tr>
                    <Th>When</Th>
                    <Th>Action</Th>
                    <Th>Who</Th>
                    <Th>Subject</Th>
                    <Th>Outcome</Th>
                  </tr>
                </thead>
                <tbody>
                  {d.events.map((e) => (
                    <tr key={e.auditId}>
                      <Td className="text-xs whitespace-nowrap">{formatDateTime(e.ts)}</Td>
                      <Td className="font-mono text-xs">{e.action}</Td>
                      <Td className="text-xs" title={`${e.actorKind}, via ${e.source}`}>
                        {e.actor}
                      </Td>
                      <Td className="max-w-xs text-xs break-words">{e.subject ?? '—'}</Td>
                      <Td className="max-w-md text-xs break-words">
                        {e.newState && <span className="font-medium">{e.newState}</span>}
                        {e.detail && <span className="text-ink-2"> {e.detail}</span>}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <p className="px-4 py-3 text-sm text-ink-2">
                {d.total === 0 && !query.size
                  ? 'No dashboard action recorded yet. Connection checks, Refresh of GitHub or Jira and test runs started here are recorded.'
                  : 'No action matches the filter.'}
              </p>
            )}
            <p className="px-4 py-2 text-xs text-ink-3">
              The dashboard has no sign-in, so the person is recorded as "dashboard-user". Nothing on this page can
              approve, change or delete anything.
            </p>
          </>
        )}
      </AsyncView>
    </Card>
  );
}

const ROLE_LABEL: Record<string, string> = { test_lead: 'Test Lead', senior_qa: 'Senior QA', tester: 'Tester' };
const KIND_LABEL: Record<GovernanceDecision['kind'], string> = {
  review: 'Review',
  change_request: 'Change request',
  permission: 'Permission',
};

/** v2 decisions by signed-in people: reviews, change requests and permission changes (append-only records). */
function StudioDecisions() {
  const state = useApi<GovernanceDecision[]>('/api/governance/approvals?limit=200');
  useLifecycleReload(state.reload);
  return (
    <Card>
      <CardHeader
        title="Requirement Studio decisions"
        subtitle="Approvals, rejections, change requests and permission changes by signed-in people. These records cannot be changed or deleted."
        actions={<Freshness state={state} />}
      />
      <AsyncView state={state}>
        {(rows) =>
          rows.length ? (
            <Table aria-label="Requirement Studio decisions">
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Who</Th>
                  <Th>Kind</Th>
                  <Th>Decision</Th>
                  <Th>Subject</Th>
                  <Th>Comment or reason</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.kind}-${r.at}-${i}`}>
                    <Td className="text-xs whitespace-nowrap">{formatDateTime(r.at)}</Td>
                    <Td>
                      {r.by}
                      {r.byRole && <span className="block text-xs text-ink-3">{ROLE_LABEL[r.byRole]}</span>}
                    </Td>
                    <Td>{KIND_LABEL[r.kind]}</Td>
                    <Td>{r.action}</Td>
                    <Td className="text-xs">
                      {r.reqId && (
                        <a className="text-accent" href={href('/requirements', { id: r.reqId })}>
                          {r.reqId}
                        </a>
                      )}{' '}
                      {r.subject !== r.reqId ? r.subject : ''}
                      {r.version ? ` · v${r.version}` : ''}
                    </Td>
                    <Td className="max-w-md text-xs text-ink-2">{r.comment ?? '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="px-4 py-3 text-sm text-ink-2">
              No decision yet. They appear here when people approve, reject or request changes in Requirement Studio.
            </p>
          )
        }
      </AsyncView>
    </Card>
  );
}

export function AuditPage({ params }: { params: URLSearchParams }) {
  const state = useApi<Approvals>('/api/approvals');
  useLiveReload(state.reload);
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Who approved what, from where it was recorded: gate questions answered in Claude Code (recorded by the event
          hook), case approvals written in the case files, and actions taken in this dashboard.
        </p>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(d) => (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Tile
                label="Gate questions"
                value={d.gates.length}
                sub={`${d.gateCounts.answered} answered · ${d.gateCounts.pending} waiting`}
              />
              <Tile
                label="Case approvals recorded"
                value={d.caseCounts.recorded}
                sub={`${d.caseCounts.approvedStatus} cases are Approved or Automated`}
              />
              <Tile
                label="Approved without a record"
                value={d.caseCounts.missingApproval}
                sub="status says approved, no name and date"
              />
              <Tile
                label="Other approval issues"
                value={d.caseCounts.otherIssues}
                sub="form, date or status mismatch"
              />
            </div>
            <Card>
              <CardHeader
                title="Gate questions and answers"
                subtitle="Asked in Claude Code sessions, recorded by the hook"
              />
              {!d.hookInstalled ? (
                <div className="p-4">
                  <NotAvailable title="The agent event hook is not installed">
                    Gate questions are recorded only by .claude/hooks/agent-events.mjs (see dashboard/README.md).
                  </NotAvailable>
                </div>
              ) : d.gates.length ? (
                <GateTable gates={d.gates} />
              ) : (
                <p className="px-4 py-3 text-sm text-ink-2">
                  No gate question recorded yet. Questions are recorded from when the hook was installed; earlier
                  sessions are not read back.
                </p>
              )}
            </Card>
            <Card>
              <CardHeader title="Case approvals" subtitle="The Approved field of each case file (Gate 1)" />
              <CaseApprovals data={d} />
            </Card>
          </>
        )}
      </AsyncView>
      <StudioDecisions />
      <Actions params={params} />
    </div>
  );
}
