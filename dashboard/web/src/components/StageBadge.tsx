// Lifecycle stage status: icon and text label, never colour alone.
import { Ban, CheckCircle2, CircleDashed, Hand, Loader2, XCircle, type LucideIcon } from 'lucide-react';
import type { StageStatus } from '@shared/types';
import { Badge, type BadgeTone } from './ui/primitives';

const STAGE: Record<StageStatus, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  pending: { tone: 'muted', icon: CircleDashed, label: 'Pending' },
  running: { tone: 'accent', icon: Loader2, label: 'Running' },
  waiting_approval: { tone: 'warning', icon: Hand, label: 'Waiting for approval' },
  completed: { tone: 'good', icon: CheckCircle2, label: 'Completed' },
  failed: { tone: 'critical', icon: XCircle, label: 'Failed' },
  blocked: { tone: 'critical', icon: Ban, label: 'Blocked' },
  skipped: { tone: 'muted', icon: CircleDashed, label: 'Skipped' },
};

export function StageBadge({ status, label }: { status: StageStatus; label?: string }) {
  const s = STAGE[status];
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {label ?? s.label}
    </Badge>
  );
}
