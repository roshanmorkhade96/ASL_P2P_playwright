// Status badges. Colour never carries meaning alone: every badge has an icon and a text label.
import {
  Archive,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  CircleSlash,
  Bot,
  Cloud,
  FlaskConical,
  MinusCircle,
  Repeat,
  Terminal,
  FileClock,
  Flag,
  GitBranch,
  Hand,
  Hourglass,
  Loader2,
  MessageSquare,
  PenLine,
  ShieldCheck,
  TriangleAlert,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { AutomationState, IntegrationState } from '@shared/types';
import { Badge, type BadgeTone } from './ui/primitives';

const CASE: Record<string, { tone: BadgeTone; icon: LucideIcon }> = {
  Draft: { tone: 'neutral', icon: PenLine },
  Approved: { tone: 'accent', icon: ShieldCheck },
  Automated: { tone: 'good', icon: CheckCircle2 },
  'Needs-update': { tone: 'warning', icon: TriangleAlert },
  Deprecated: { tone: 'muted', icon: Archive },
};

export function CaseStatusBadge({ status }: { status: string | null }) {
  const s = (status && CASE[status]) || { tone: 'critical' as const, icon: CircleHelp };
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {status ?? 'No status'}
    </Badge>
  );
}

export const AUTOMATION_LABEL: Record<AutomationState, string> = {
  automated: 'Automated, test found',
  'automated-missing-test': 'Marked automated, no test found',
  'has-test-not-marked': 'Has a test, not marked automated',
  'not-automated': 'Not automated',
  'automated-unverified': 'Marked automated (tests not listed)',
};

const AUTOMATION: Record<AutomationState, { tone: BadgeTone; icon: LucideIcon; short: string }> = {
  automated: { tone: 'good', icon: CheckCircle2, short: 'Test found' },
  'automated-missing-test': { tone: 'critical', icon: XCircle, short: 'Test missing' },
  'has-test-not-marked': { tone: 'warning', icon: TriangleAlert, short: 'Test, not marked' },
  'not-automated': { tone: 'neutral', icon: CircleSlash, short: 'Manual' },
  'automated-unverified': { tone: 'muted', icon: FileClock, short: 'Unverified' },
};

export function AutomationBadge({ state }: { state: AutomationState }) {
  const a = AUTOMATION[state];
  const Icon = a.icon;
  return (
    <Badge tone={a.tone} title={AUTOMATION_LABEL[state]}>
      <Icon className="h-3 w-3" aria-hidden />
      {a.short}
    </Badge>
  );
}

const INTEGRATION: Record<IntegrationState, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  connected: { tone: 'good', icon: CheckCircle2, label: 'Connected' },
  available: { tone: 'good', icon: CheckCircle2, label: 'Available' },
  configured: { tone: 'accent', icon: CircleDashed, label: 'Configured, not checked' },
  'not-configured': { tone: 'neutral', icon: CircleSlash, label: 'Not configured' },
  error: { tone: 'critical', icon: XCircle, label: 'Error' },
  'not-installed': { tone: 'muted', icon: CircleDashed, label: 'Not installed yet' },
  unverifiable: { tone: 'muted', icon: CircleHelp, label: 'Not verifiable here' },
};

export function IntegrationBadge({ state }: { state: IntegrationState }) {
  const i = INTEGRATION[state];
  const Icon = i.icon;
  return (
    <Badge tone={i.tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {i.label}
    </Badge>
  );
}

const EXEC: Record<string, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  queued: { tone: 'neutral', icon: Hourglass, label: 'Queued' },
  running: { tone: 'accent', icon: Loader2, label: 'Running' },
  completed: { tone: 'good', icon: CheckCircle2, label: 'Completed' },
  failed: { tone: 'critical', icon: XCircle, label: 'Failed' },
  cancelled: { tone: 'muted', icon: CircleSlash, label: 'Cancelled' },
  unknown: { tone: 'warning', icon: CircleHelp, label: 'Unknown' },
  idle: { tone: 'neutral', icon: CircleDashed, label: 'Idle' },
  not_observed: { tone: 'muted', icon: CircleDashed, label: 'No runs recorded' },
};

/** Execution status, or an agent card's status. */
export function ExecutionBadge({ status, title }: { status: string; title?: string | null }) {
  const s = EXEC[status] ?? EXEC.unknown;
  const Icon = s.icon;
  return (
    <Badge tone={s.tone} title={title ?? undefined}>
      <Icon className={status === 'running' ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} aria-hidden />
      {s.label}
    </Badge>
  );
}

const WF: Record<string, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  running: { tone: 'accent', icon: Loader2, label: 'Running' },
  waiting_approval: { tone: 'warning', icon: Hand, label: 'Waiting for approval' },
  waiting_user: { tone: 'neutral', icon: MessageSquare, label: 'Waiting for the user' },
  planned: { tone: 'neutral', icon: Hand, label: 'Wrote an automation plan' },
  ended: { tone: 'muted', icon: Flag, label: 'Ended' },
  unknown: { tone: 'warning', icon: CircleHelp, label: 'Unknown' },
};

export function WorkflowBadge({ status, title }: { status: string; title?: string | null }) {
  const s = WF[status] ?? WF.unknown;
  const Icon = s.icon;
  return (
    <Badge tone={s.tone} title={title ?? undefined}>
      <Icon className={status === 'running' ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} aria-hidden />
      {s.label}
    </Badge>
  );
}

const GIT: Record<string, { tone: BadgeTone; label: string; title: string }> = {
  committed: { tone: 'good', label: 'committed', title: 'Tracked and unchanged since the last commit' },
  staged: { tone: 'accent', label: 'staged', title: 'git add-ed: accepted into the baseline, not committed' },
  modified: { tone: 'warning', label: 'uncommitted', title: 'Changed in the working tree; waiting for review' },
  untracked: { tone: 'warning', label: 'new, uncommitted', title: 'New file, not added to git' },
  deleted: { tone: 'muted', label: 'deleted', title: 'Deleted since' },
  unknown: { tone: 'muted', label: 'git state unknown', title: 'Not in git (ignored?) or git unavailable' },
};

export function GitStateBadge({ state }: { state: string }) {
  const g = GIT[state] ?? GIT.unknown;
  return (
    <Badge tone={g.tone} title={g.title}>
      <GitBranch className="h-3 w-3" aria-hidden />
      {g.label}
    </Badge>
  );
}

const RESULT: Record<string, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  passed: { tone: 'good', icon: CheckCircle2, label: 'Passed' },
  failed: { tone: 'critical', icon: XCircle, label: 'Failed' },
  broken: { tone: 'serious', icon: TriangleAlert, label: 'Broken' },
  skipped: { tone: 'muted', icon: MinusCircle, label: 'Skipped' },
  unknown: { tone: 'muted', icon: CircleHelp, label: 'Unknown' },
};

/** A test result. Skipped also covers tests that did not run because the run stopped early. */
export function ResultBadge({ status, flaky }: { status: string; flaky?: boolean }) {
  const r = RESULT[status] ?? RESULT.unknown;
  const Icon = r.icon;
  return (
    <span className="inline-flex items-center gap-1">
      <Badge tone={r.tone}>
        <Icon className="h-3 w-3" aria-hidden />
        {r.label}
      </Badge>
      {flaky && (
        <Badge tone="warning" title="Passed after a failed attempt">
          <Repeat className="h-3 w-3" aria-hidden />
          Flaky
        </Badge>
      )}
    </span>
  );
}

const TRIGGER: Record<string, { icon: LucideIcon; label: string; title: string }> = {
  dashboard: { icon: FlaskConical, label: 'Dashboard', title: 'Started from the dashboard' },
  agent: { icon: Bot, label: 'Claude Code', title: 'Matched to a Playwright command recorded by the agent event hook' },
  local: { icon: Terminal, label: 'Local', title: 'Started outside the dashboard (terminal, editor, script)' },
  ci: { icon: Cloud, label: 'GitHub Actions', title: 'Imported from a GitHub Actions run' },
};

export function TriggerBadge({ trigger }: { trigger: string }) {
  const t = TRIGGER[trigger] ?? TRIGGER.local;
  const Icon = t.icon;
  return (
    <Badge tone="neutral" title={t.title}>
      <Icon className="h-3 w-3" aria-hidden />
      {t.label}
    </Badge>
  );
}
