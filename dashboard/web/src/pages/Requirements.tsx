// Requirement Studio (v2 Phase 1): add a requirement from a document, pasted text or a Jira issue, read its extracted
// text, keep versions, and follow the 14 lifecycle stages it starts. Changes need a signed-in Test Lead (the server
// checks; the buttons below only hide what a person cannot do).
import {
  ArrowLeft,
  Ban,
  Clock,
  Download,
  FilePlus2,
  FileText,
  Pause,
  Pencil,
  Play,
  Search,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type {
  LifecycleStage,
  PersonRef,
  RequirementDetail,
  RequirementState,
  RequirementSummary,
  RequirementVersionText,
} from '@shared/types';
import { StageBadge } from '../components/StageBadge';
import { AnalysisPanel, CasesPanel, PlanPanel, TimelinePanel } from './RequirementLifecycle';
import { ChangesPanel } from './ChangeRequests';
import { AutomationPanel } from './CodeChanges';
import { AsyncView, EmptyState, ErrorState, Freshness, Loading } from '../components/states';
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
import { useLifecycleReload } from '../lib/live';
import { href, navigate } from '../lib/router';
import { cn, formatDateTime, timeAgo } from '../lib/utils';

// --- badges ------------------------------------------------------------------------------------------------------------
const STATE: Record<RequirementState, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  active: { tone: 'accent', icon: Play, label: 'Active' },
  paused: { tone: 'warning', icon: Pause, label: 'Paused' },
  cancelled: { tone: 'muted', icon: Ban, label: 'Cancelled' },
};

function StateBadge({ state }: { state: RequirementState }) {
  const s = STATE[state];
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {s.label}
    </Badge>
  );
}

// --- small helpers -----------------------------------------------------------------------------------------------------
async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const errText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

const textArea = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3';

type SourceKind = 'file' | 'text' | 'jira';

/** File, pasted text or Jira key; returns the `source` object the API expects (or an error to show). */
function SourcePicker({ onChange }: { onChange: (get: () => Promise<unknown>) => void }) {
  const [kind, setKind] = useState<SourceKind>('file');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [key, setKey] = useState('');
  const build = (k: SourceKind, f: File | null, t: string, j: string) => async () => {
    if (k === 'file') {
      if (!f) throw new Error('Choose a file.');
      if (f.size > 10 * 1024 * 1024) throw new Error('The file is larger than 10 MB.');
      return { kind: 'file', name: f.name, contentBase64: await fileToBase64(f) };
    }
    if (k === 'text') return { kind: 'text', text: t };
    return { kind: 'jira', key: j.trim() };
  };
  const update = (k: SourceKind, f: File | null, t: string, j: string) => onChange(build(k, f, t, j));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm text-ink-2">Source</legend>
      <div className="flex flex-wrap gap-3 text-sm">
        {(
          [
            ['file', 'Document (PDF, Word, text)'],
            ['text', 'Paste text'],
            ['jira', 'Jira issue'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="inline-flex items-center gap-1.5">
            <input
              type="radio"
              name="source-kind"
              checked={kind === k}
              onChange={() => {
                setKind(k);
                update(k, file, text, key);
              }}
            />
            {label}
          </label>
        ))}
      </div>
      {kind === 'file' && (
        <Field label="File" hint=".pdf, .docx, .txt or .md, up to 10 MB. Scanned PDFs have no text and are refused.">
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="block text-sm"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              update(kind, f, text, key);
            }}
          />
        </Field>
      )}
      {kind === 'text' && (
        <Field label="Requirement text" hint="User story, acceptance criteria or any plain-text requirement.">
          <textarea
            className={cn(textArea, 'h-40')}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              update(kind, file, e.target.value, key);
            }}
          />
        </Field>
      )}
      {kind === 'jira' && (
        <Field
          label="Jira key"
          hint="Reads the issue's summary and description (read-only). Needs Jira set up in .env."
        >
          <Input
            value={key}
            placeholder="P2P-12"
            onChange={(e) => {
              setKey(e.target.value);
              update(kind, file, text, e.target.value);
            }}
          />
        </Field>
      )}
    </fieldset>
  );
}

function TestLeadSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useApi<PersonRef[]>('/api/people?role=test_lead');
  return (
    <Select className="w-full" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Me (if I am a Test Lead)</option>
      {(data ?? []).map((p) => (
        <option key={p.userId} value={String(p.userId)}>
          {p.displayName}
        </option>
      ))}
    </Select>
  );
}

function FeatureList() {
  const { data } = useApi<{ cases: { feature: string }[] }>('/api/test-cases');
  const features = [...new Set((data?.cases ?? []).map((c) => c.feature))].sort();
  return (
    <datalist id="feature-options">
      {features.map((f) => (
        <option key={f} value={f} />
      ))}
    </datalist>
  );
}

const APP_URL_HINT =
  'The build this requirement is tested against. Agent and test runs started here use it instead of BASE_URL in .env.';

// --- new requirement -------------------------------------------------------------------------------------------------
function NewRequirement({ onCancel }: { onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [feature, setFeature] = useState('');
  const [project, setProject] = useState('ASL P2P');
  const [jiraKey, setJiraKey] = useState('');
  const [appUrl, setAppUrl] = useState('');
  const [lead, setLead] = useState('');
  const [getSource, setGetSource] = useState<() => Promise<unknown>>(
    () => () => Promise.reject(new Error('Choose a file.')),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const source = await getSource();
      const d = await apiPost<RequirementDetail>('/api/requirements', {
        title,
        feature: feature || undefined,
        project,
        jiraKey: jiraKey || undefined,
        appUrl: appUrl.trim() || undefined,
        testLeadUserId: lead ? Number(lead) : undefined,
        source,
      });
      navigate('/requirements', { id: d.reqId });
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="New requirement"
        subtitle="Creates a requirement ID (REQ-year-number). It is also the workflow ID every later step links to."
      />
      <CardBody>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => void submit(e)}>
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
          </Field>
          <Field label="Feature" hint="Pick a feature from test-cases/ or type a new one.">
            <Input value={feature} onChange={(e) => setFeature(e.target.value)} list="feature-options" maxLength={80} />
            <FeatureList />
          </Field>
          <Field label="Project">
            <Input value={project} onChange={(e) => setProject(e.target.value)} required maxLength={80} />
          </Field>
          <Field label="Jira key (optional)">
            <Input value={jiraKey} onChange={(e) => setJiraKey(e.target.value)} placeholder="P2P-12" maxLength={20} />
          </Field>
          <Field label="Assigned Test Lead">
            <TestLeadSelect value={lead} onChange={setLead} />
          </Field>
          <Field label="Application URL (optional)" hint={APP_URL_HINT}>
            <Input
              type="url"
              value={appUrl}
              onChange={(e) => setAppUrl(e.target.value)}
              placeholder="https://build.example.com"
              maxLength={300}
            />
          </Field>
          <div className="md:col-span-2">
            <SourcePicker onChange={(g) => setGetSource(() => g)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-critical-ink md:col-span-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>
              <Upload className="h-4 w-4" aria-hidden /> {busy ? 'Uploading…' : 'Create requirement'}
            </Button>
            <Button onClick={onCancel}>Cancel</Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

// --- list --------------------------------------------------------------------------------------------------------------
function RequirementList({ params }: { params: URLSearchParams }) {
  const { auth, can } = useAuth();
  const [adding, setAdding] = useState(params.get('new') === '1');
  const qs = new URLSearchParams();
  if (params.get('q')) qs.set('q', params.get('q')!);
  if (params.get('state')) qs.set('state', params.get('state')!);
  const state = useApi<RequirementSummary[]>(`/api/requirements${qs.size ? `?${qs}` : ''}`);
  useLifecycleReload(state.reload);
  const setParam = (k: string, v: string) =>
    navigate('/requirements', { q: params.get('q'), state: params.get('state'), [k]: v || null }, true);

  return (
    <div className="space-y-4 p-4 md:p-6">
      {adding && can('requirement.create') ? <NewRequirement onCancel={() => setAdding(false)} /> : null}
      <Card>
        <CardHeader
          title="Requirements"
          subtitle="Each requirement starts one lifecycle: analysis, plan, cases, automation, review, build, runs, manual check, release."
          actions={
            <>
              <Freshness state={state} />
              {can('requirement.create') ? (
                <Button variant="primary" size="sm" onClick={() => setAdding(true)} disabled={adding}>
                  <FilePlus2 className="h-4 w-4" aria-hidden /> New requirement
                </Button>
              ) : (
                <span className="text-xs text-ink-2">
                  {auth?.user
                    ? `${auth.user.roleLabel}s can read requirements; a Test Lead adds them.`
                    : 'Sign in as a Test Lead to add requirements.'}
                </span>
              )}
            </>
          }
        />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-ink-3" aria-hidden />
              <Input
                aria-label="Search requirements"
                placeholder="Search ID, title, feature or Jira key"
                className="pl-8"
                defaultValue={params.get('q') ?? ''}
                onKeyDown={(e) => e.key === 'Enter' && setParam('q', (e.target as HTMLInputElement).value)}
              />
            </div>
            <Select
              aria-label="State"
              value={params.get('state') ?? ''}
              onChange={(e) => setParam('state', e.target.value)}
            >
              <option value="">All states</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
          <AsyncView state={state}>
            {(rows) =>
              rows.length === 0 ? (
                <EmptyState title={qs.size ? 'No requirement matches' : 'No requirements yet'}>
                  {qs.size
                    ? 'Clear the search or the state filter.'
                    : 'A Test Lead adds the first one with "New requirement".'}
                </EmptyState>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>ID</Th>
                      <Th>Title</Th>
                      <Th>Feature</Th>
                      <Th>Version</Th>
                      <Th>State</Th>
                      <Th>Current stage</Th>
                      <Th>Test Lead</Th>
                      <Th>Updated</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.reqId} className="hover:bg-surface-2">
                        <Td className="font-mono text-xs whitespace-nowrap">
                          <a className="text-accent hover:underline" href={href('/requirements', { id: r.reqId })}>
                            {r.reqId}
                          </a>
                        </Td>
                        <Td>
                          {r.title}
                          {r.jiraKey && <span className="ml-1.5 text-xs text-ink-3">{r.jiraKey}</span>}
                        </Td>
                        <Td>{r.feature ?? '—'}</Td>
                        <Td>v{r.currentVersion}</Td>
                        <Td>
                          <StateBadge state={r.state} />
                        </Td>
                        <Td>
                          {r.currentStage ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>{r.currentStage.label}</span>
                              <StageBadge status={r.currentStage.status} />
                              <span className="text-xs text-ink-3">
                                {r.stagesDone}/{r.stagesTotal}
                              </span>
                            </span>
                          ) : (
                            'All stages finished'
                          )}
                        </Td>
                        <Td>{r.testLead?.displayName ?? '—'}</Td>
                        <Td className="whitespace-nowrap" title={formatDateTime(r.updatedAt)}>
                          {timeAgo(r.updatedAt)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )
            }
          </AsyncView>
        </CardBody>
      </Card>
    </div>
  );
}

// --- detail ------------------------------------------------------------------------------------------------------------
function Lifecycle({ stages }: { stages: LifecycleStage[] }) {
  const current = stages.find((s) => s.status !== 'completed' && s.status !== 'skipped');
  return (
    <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7" aria-label="Lifecycle stages">
      {stages.map((s) => {
        const isCurrent = s === current;
        return (
          <li
            key={s.key}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'rounded-md border p-2.5 text-xs',
              isCurrent ? 'border-accent bg-accent/5' : 'border-border bg-surface',
            )}
          >
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-ink-3">{s.ordinal}</span>
              <span className="font-medium text-ink">{s.label}</span>
            </div>
            <div className="mt-1.5">
              <StageBadge status={s.status} />
            </div>
            <p className="mt-1.5 truncate text-ink-2" title={s.owner ?? undefined}>
              {s.ownerKind === 'agent' ? 'Agent: ' : s.ownerKind === 'system' ? '' : 'Owner: '}
              {s.owner ?? '—'}
            </p>
            {s.completedAt ? (
              <p className="text-ink-3" title={formatDateTime(s.completedAt)}>
                Done {timeAgo(s.completedAt)}
              </p>
            ) : s.startedAt ? (
              <p className="text-ink-3">Started {timeAgo(s.startedAt)}</p>
            ) : null}
            {s.note && <p className="mt-1 text-ink-2">{s.note}</p>}
          </li>
        );
      })}
    </ol>
  );
}

function DocumentView({ detail }: { detail: RequirementDetail }) {
  const [version, setVersion] = useState(detail.currentVersion);
  const v = Math.min(version, detail.currentVersion);
  const text = useApi<RequirementVersionText>(`/api/requirements/${detail.reqId}/versions/${v}`);
  const info = detail.versions.find((x) => x.version === v);
  return (
    <Card>
      <CardHeader
        title="Document"
        subtitle="The text as it was extracted. Analysis and planning (Phase 2) read exactly this."
        actions={
          <>
            <Select aria-label="Version" value={String(v)} onChange={(e) => setVersion(Number(e.target.value))}>
              {detail.versions.map((x) => (
                <option key={x.version} value={x.version}>
                  Version {x.version}
                  {x.version === detail.currentVersion ? ' (current)' : ''}
                </option>
              ))}
            </Select>
            {info?.hasOriginal && (
              <a
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm hover:bg-surface-2"
                href={`/api/requirements/${detail.reqId}/versions/${v}/original`}
                download
              >
                <Download className="h-4 w-4" aria-hidden /> Original
              </a>
            )}
          </>
        }
      />
      <CardBody>
        {info && (
          <p className="mb-2 text-xs text-ink-2">
            {info.docName} · {(info.byteSize / 1024).toFixed(1)} KB · {info.textChars.toLocaleString()} characters ·
            uploaded by {info.uploadedBy.displayName} {timeAgo(info.uploadedAt)}
          </p>
        )}
        {text.error ? (
          <ErrorState message={text.error.message} onRetry={text.reload} />
        ) : !text.data ? (
          <Loading />
        ) : (
          <>
            {text.data.textNote && <p className="mb-2 text-xs text-warning-ink">{text.data.textNote}</p>}
            <pre className="max-h-[28rem] overflow-auto rounded-md bg-surface-2 p-3 text-sm whitespace-pre-wrap text-ink">
              {text.data.text}
            </pre>
          </>
        )}
      </CardBody>
    </Card>
  );
}

type Panel = null | 'version' | 'edit' | 'pause' | 'resume' | 'cancel';

function Actions({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const { can } = useAuth();
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [getSource, setGetSource] = useState<() => Promise<unknown>>(
    () => () => Promise.reject(new Error('Choose a file.')),
  );
  const [edit, setEdit] = useState({
    title: detail.title,
    feature: detail.feature ?? '',
    project: detail.project,
    jiraKey: detail.jiraKey ?? '',
    appUrl: detail.appUrl ?? '',
    lead: detail.testLead ? String(detail.testLead.userId) : '',
  });

  const open = (p: Panel) => {
    setPanel(p);
    setError(null);
    setReason('');
  };

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setPanel(null);
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  const cancelled = detail.state === 'cancelled';
  const any = can('requirement.version') || can('requirement.edit') || can('requirement.state');
  if (!any || cancelled) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const base = `/api/requirements/${detail.reqId}`;
    if (panel === 'version')
      void run(async () => apiPost(`${base}/versions`, { changeNote: reason, source: await getSource() }));
    else if (panel === 'edit')
      void run(() =>
        apiPost(`${base}/details`, {
          title: edit.title,
          feature: edit.feature || null,
          project: edit.project,
          jiraKey: edit.jiraKey || null,
          appUrl: edit.appUrl.trim() || null,
          testLeadUserId: edit.lead ? Number(edit.lead) : null,
          reason,
        }),
      );
    else if (panel) void run(() => apiPost(`${base}/state`, { action: panel, reason }));
  };

  return (
    <Card>
      <CardHeader
        title="Test Lead actions"
        subtitle="Every action needs a reason and is kept in the audit trail."
        actions={
          <>
            {can('requirement.version') && detail.state === 'active' && (
              <Button size="sm" onClick={() => open('version')}>
                <Upload className="h-4 w-4" aria-hidden /> New version
              </Button>
            )}
            {can('requirement.edit') && (
              <Button size="sm" onClick={() => open('edit')}>
                <Pencil className="h-4 w-4" aria-hidden /> Edit details
              </Button>
            )}
            {can('requirement.state') && detail.state === 'active' && (
              <Button size="sm" onClick={() => open('pause')}>
                <Pause className="h-4 w-4" aria-hidden /> Pause
              </Button>
            )}
            {can('requirement.state') && detail.state === 'paused' && (
              <Button size="sm" onClick={() => open('resume')}>
                <Play className="h-4 w-4" aria-hidden /> Resume
              </Button>
            )}
            {can('requirement.state') && (
              <Button size="sm" onClick={() => open('cancel')}>
                <Ban className="h-4 w-4" aria-hidden /> Cancel requirement
              </Button>
            )}
          </>
        }
      />
      {panel && (
        <CardBody>
          <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
            {panel === 'version' && (
              <div className="md:col-span-2">
                <p className="mb-2 text-xs text-ink-2">
                  Only possible until planning starts. The new version goes back to "Requirement analysis"; earlier
                  versions stay readable.
                </p>
                <SourcePicker onChange={(g) => setGetSource(() => g)} />
              </div>
            )}
            {panel === 'edit' && (
              <>
                <Field label="Title">
                  <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required />
                </Field>
                <Field label="Feature">
                  <Input
                    value={edit.feature}
                    onChange={(e) => setEdit({ ...edit, feature: e.target.value })}
                    list="feature-options"
                  />
                  <FeatureList />
                </Field>
                <Field label="Project">
                  <Input
                    value={edit.project}
                    onChange={(e) => setEdit({ ...edit, project: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Jira key">
                  <Input value={edit.jiraKey} onChange={(e) => setEdit({ ...edit, jiraKey: e.target.value })} />
                </Field>
                <Field label="Assigned Test Lead">
                  <TestLeadSelect value={edit.lead} onChange={(v) => setEdit({ ...edit, lead: v })} />
                </Field>
                <Field label="Application URL" hint={APP_URL_HINT}>
                  <Input
                    type="url"
                    value={edit.appUrl}
                    onChange={(e) => setEdit({ ...edit, appUrl: e.target.value })}
                    placeholder="https://build.example.com"
                    maxLength={300}
                  />
                </Field>
              </>
            )}
            {panel === 'cancel' && (
              <p className="text-sm text-ink-2 md:col-span-2">
                Cancelling stops further work on {detail.reqId}. Its versions, files and history are kept. It cannot be
                resumed.
              </p>
            )}
            <div className="md:col-span-2">
              <Field label={panel === 'version' ? 'What changed (required)' : 'Reason (required)'}>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} />
              </Field>
            </div>
            {error && (
              <p role="alert" className="text-sm text-critical-ink md:col-span-2">
                {error}
              </p>
            )}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy
                  ? 'Saving…'
                  : panel === 'version'
                    ? 'Upload version'
                    : panel === 'edit'
                      ? 'Save details'
                      : panel === 'cancel'
                        ? 'Cancel requirement'
                        : panel === 'pause'
                          ? 'Pause'
                          : 'Resume'}
              </Button>
              <Button onClick={() => setPanel(null)}>Close</Button>
            </div>
          </form>
        </CardBody>
      )}
    </Card>
  );
}

const TABS = [
  ['overview', 'Overview'],
  ['analysis', 'Analysis'],
  ['plan', 'Test plan'],
  ['cases', 'Test cases'],
  ['changes', 'Change requests'],
  ['automation', 'Automation'],
  ['timeline', 'Timeline'],
] as const;
type Tab = (typeof TABS)[number][0];

function RequirementView({ reqId, tab }: { reqId: string; tab: Tab }) {
  const state = useApi<RequirementDetail>(`/api/requirements/${encodeURIComponent(reqId)}`);
  useLifecycleReload(state.reload, reqId);
  return (
    <div className="space-y-4 p-4 md:p-6">
      <a className="inline-flex items-center gap-1 text-sm text-accent hover:underline" href={href('/requirements')}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> All requirements
      </a>
      <AsyncView state={state}>
        {(d) => (
          <>
            <Card>
              <CardBody className="pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <FileText className="h-5 w-5 text-accent" aria-hidden />
                  <span className="font-mono text-sm text-ink-2">{d.reqId}</span>
                  <h2 className="text-lg font-semibold">{d.title}</h2>
                  <StateBadge state={d.state} />
                  <Badge>v{d.currentVersion}</Badge>
                  <span className="ml-auto">
                    <Freshness state={state} />
                  </span>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  {(
                    [
                      ['Project', d.project],
                      ['Feature', d.feature ?? '—'],
                      ['Jira', d.jiraKey ?? '—'],
                      ['Application URL', d.appUrl ?? 'BASE_URL from .env'],
                      ['Test Lead', d.testLead?.displayName ?? 'Not assigned'],
                      ['Created by', d.createdBy.displayName],
                      ['Created', formatDateTime(d.createdAt)],
                      ['Workflow ID', d.reqId],
                      ['Stages finished', `${d.stagesDone} of ${d.stagesTotal}`],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <dt className="text-ink-2">{k}</dt>
                      <dd className="text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            </Card>

            <nav className="flex gap-1 border-b border-border" aria-label="Requirement sections">
              {TABS.map(([key, label]) => (
                <a
                  key={key}
                  href={href('/requirements', { id: d.reqId, tab: key === 'overview' ? null : key })}
                  aria-current={tab === key ? 'page' : undefined}
                  className={cn(
                    '-mb-px border-b-2 px-3 py-2 text-sm',
                    tab === key
                      ? 'border-accent font-medium text-accent'
                      : 'border-transparent text-ink-2 hover:text-ink',
                  )}
                >
                  {label}
                </a>
              ))}
            </nav>

            {tab === 'analysis' && <AnalysisPanel detail={d} onDone={state.reload} />}
            {tab === 'plan' && <PlanPanel detail={d} onDone={state.reload} />}
            {tab === 'cases' && <CasesPanel detail={d} onDone={state.reload} />}
            {tab === 'changes' && <ChangesPanel detail={d} onDone={state.reload} />}
            {tab === 'automation' && <AutomationPanel detail={d} />}
            {tab === 'timeline' && <TimelinePanel detail={d} />}
            {tab === 'overview' && (
              <>
                <Actions detail={d} onDone={state.reload} />

                <Card>
                  <CardHeader
                    title="Lifecycle"
                    subtitle="Stages finish in order; the highlighted one is next. Phase 1 records the upload; later phases move the others."
                  />
                  <CardBody>
                    <Lifecycle stages={d.stages} />
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader
                    title="Playwright MCP activity"
                    subtitle="Live-app tool calls recorded by the event hook for each agent. Zero on the planner means the plan was written without exploring the real UI — check the plan carefully."
                  />
                  <CardBody>
                    <div className="grid gap-3 sm:grid-cols-4">
                      {[
                        {
                          label: 'Planner',
                          n: d.mcpCalls.planner,
                          tone: d.mcpCalls.planner === 0 ? 'warning' : 'good',
                        },
                        {
                          label: 'Case writer',
                          n: d.mcpCalls.caseWriter,
                          tone: d.mcpCalls.caseWriter === 0 ? 'warning' : 'good',
                        },
                        { label: 'Generator', n: d.mcpCalls.generator, tone: 'neutral' as const },
                        { label: 'Healer', n: d.mcpCalls.healer, tone: 'neutral' as const },
                      ].map((m) => (
                        <div key={m.label} className="rounded-md border border-border p-3">
                          <p className="text-xs text-ink-3">{m.label}</p>
                          <p className="mt-1 text-2xl font-semibold text-ink">{m.n}</p>
                          <p className="text-xs text-ink-2">
                            {m.n === 0 ? 'No live-app calls' : `MCP tool call${m.n === 1 ? '' : 's'}`}
                          </p>
                        </div>
                      ))}
                    </div>
                  </CardBody>
                </Card>

                <DocumentView key={d.currentVersion} detail={d} />

                <div className="grid gap-4 xl:grid-cols-2">
                  <Card>
                    <CardHeader title="Versions" subtitle="Every upload is kept." />
                    <CardBody>
                      <Table>
                        <thead>
                          <tr>
                            <Th>Version</Th>
                            <Th>Document</Th>
                            <Th>Uploaded</Th>
                            <Th>What changed</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.versions.map((v) => (
                            <tr key={v.version}>
                              <Td>v{v.version}</Td>
                              <Td>
                                {v.docName}
                                <span className="block font-mono text-xs text-ink-3" title={v.sha256}>
                                  sha256 {v.sha256.slice(0, 12)}
                                </span>
                              </Td>
                              <Td className="whitespace-nowrap">
                                {v.uploadedBy.displayName}
                                <span className="block text-xs text-ink-3">{formatDateTime(v.uploadedAt)}</span>
                              </Td>
                              <Td>{v.changeNote ?? (v.version === 1 ? 'First upload' : '—')}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </CardBody>
                  </Card>
                  <Card>
                    <CardHeader
                      title="Activity"
                      subtitle="Audit records for this workflow ID. They cannot be changed."
                    />
                    <CardBody>
                      {d.activity.length === 0 ? (
                        <EmptyState title="No activity yet" />
                      ) : (
                        <ul className="space-y-2 text-sm">
                          {d.activity.map((a) => (
                            <li key={a.auditId} className="flex gap-2 border-b border-border pb-2 last:border-0">
                              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
                              <div className="min-w-0">
                                <p>
                                  <span className="font-medium">{a.actor}</span>{' '}
                                  <span className="font-mono text-xs text-ink-2">{a.action}</span>
                                  {(a.prevState || a.newState) && (
                                    <span className="text-ink-2">
                                      {' '}
                                      {a.prevState ?? '—'} → {a.newState ?? '—'}
                                    </span>
                                  )}
                                </p>
                                {a.reason && <p className="text-ink-2">Reason: {a.reason}</p>}
                                {a.detail && <p className="text-xs text-ink-3">{a.detail}</p>}
                                <p className="text-xs text-ink-3">{formatDateTime(a.ts)}</p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </CardBody>
                  </Card>
                </div>
              </>
            )}
          </>
        )}
      </AsyncView>
    </div>
  );
}

export function RequirementsPage({ params }: { params: URLSearchParams }) {
  const id = params.get('id');
  const t = params.get('tab');
  const tab: Tab = TABS.some(([k]) => k === t) ? (t as Tab) : 'overview';
  return id ? <RequirementView reqId={id} tab={tab} /> : <RequirementList params={params} />;
}
