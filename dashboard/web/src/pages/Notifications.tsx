// v2 Phase 9: the notification feed, and which events notify on which channels. Each event occurrence is notified once.
// The dashboard feed is on by default; email and Teams are off until a Test Lead turns them on for an event, and work
// only when configured on the server. The server checks who may change a rule (notifications.manage).
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { NotificationChannel, NotificationRuleInfo, NotificationsView } from '@shared/types';
import { AsyncView, EmptyState, Freshness } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Table, Td, Th, type BadgeTone } from '../components/ui/primitives';
import { apiPost, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useNotificationsReload } from '../lib/live';
import { href } from '../lib/router';
import { formatDateTime } from '../lib/utils';

const SEEN_KEY = 'qa-notifications-seen';
const SEVERITY_TONE: Record<string, BadgeTone> = { info: 'neutral', warning: 'warning', critical: 'critical' };
const CHANNEL_LABEL: Record<NotificationChannel, string> = { dashboard: 'Dashboard', email: 'Email', teams: 'Teams' };

/** Header bell: notifications recorded since this browser last opened the feed. */
export function NotificationBell() {
  const state = useApi<NotificationsView>('/api/notifications?limit=50');
  useNotificationsReload(state.reload);
  const seen = localStorage.getItem(SEEN_KEY) ?? '';
  const unseen = state.data?.items.filter((i) => i.createdAt > seen).length ?? 0;
  return (
    <a
      href={href('/notifications')}
      className="relative rounded-md p-1.5 text-ink-2 hover:bg-surface-2"
      aria-label={unseen ? `Notifications: ${unseen} new` : 'Notifications'}
      title="Notifications"
    >
      <Bell className="h-4 w-4" aria-hidden />
      {unseen > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-critical px-1 text-center text-[10px] leading-4 font-semibold text-white">
          {unseen > 9 ? '9+' : unseen}
        </span>
      )}
    </a>
  );
}

function RuleRow({
  r,
  channels,
  canEdit,
  onSaved,
}: {
  r: NotificationRuleInfo;
  channels: NotificationsView['channels'];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (enabled: boolean, list: NotificationChannel[]) => {
    setBusy(true);
    setError(null);
    try {
      await apiPost('/api/notifications/rules', { event: r.event, enabled, channels: list });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  const toggle = (c: NotificationChannel) =>
    save(r.enabled, r.channels.includes(c) ? r.channels.filter((x) => x !== c) : [...r.channels, c]);
  return (
    <tr>
      <Td className="text-sm">
        {r.label}{' '}
        <Badge tone={SEVERITY_TONE[r.severity]} className="ml-1">
          {r.severity}
        </Badge>
        {error && (
          <p role="alert" className="text-xs text-critical-ink">
            {error}
          </p>
        )}
      </Td>
      <Td>
        <input
          type="checkbox"
          aria-label={`${r.label}: on`}
          checked={r.enabled}
          disabled={!canEdit || busy}
          onChange={(e) => void save(e.target.checked, r.channels)}
        />
      </Td>
      {(['email', 'teams'] as const).map((c) => (
        <Td key={c}>
          <input
            type="checkbox"
            aria-label={`${r.label}: ${CHANNEL_LABEL[c]}`}
            checked={r.channels.includes(c)}
            disabled={!canEdit || busy || !r.enabled}
            onChange={() => void toggle(c)}
          />
          {r.channels.includes(c) && !channels[c] && (
            <span className="ml-1 text-[11px] text-warning-ink">not configured</span>
          )}
        </Td>
      ))}
      <Td className="text-xs text-ink-2">
        {r.isDefault ? 'Default' : `${r.changedBy ?? ''} · ${formatDateTime(r.changedAt)}`}
      </Td>
    </tr>
  );
}

export function NotificationsPage() {
  const state = useApi<NotificationsView>('/api/notifications?limit=200');
  useNotificationsReload(state.reload);
  const { auth, can } = useAuth();
  const canEdit = !!auth?.user && can('notifications.manage');
  useEffect(() => {
    // Opening the feed marks what is shown as seen (this browser only).
    if (state.data?.items[0]) localStorage.setItem(SEEN_KEY, state.data.items[0].createdAt);
  }, [state.data]);
  return (
    <div className="mx-auto max-w-[1300px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          Notifications come from what the dashboard records: requirement stages, CI runs, critical cases, manual tasks
          and release decisions. Each occurrence is notified once. Email and Teams are off until a Test Lead turns them
          on for an event.
        </p>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(v) => (
          <>
            <Card role="region" aria-label="Notification feed">
              <CardHeader
                title={`Feed (${v.total})`}
                subtitle={
                  v.since
                    ? `Watching since ${formatDateTime(v.since)}; earlier events are history and are not notified.`
                    : 'Starts at the first scan after the server starts.'
                }
              />
              <CardBody>
                {v.items.length === 0 ? (
                  <EmptyState title="No notifications yet">
                    They appear here when a watched event happens, for example a plan waiting for approval or a failed
                    CI run.
                  </EmptyState>
                ) : (
                  <ul className="divide-y divide-border">
                    {v.items.map((n) => (
                      <li key={n.id} className="flex flex-wrap items-start gap-2 py-2">
                        <Badge tone={SEVERITY_TONE[n.severity]}>{n.label}</Badge>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm">
                            {n.link ? (
                              <a className="text-accent hover:underline" href={`#${n.link}`}>
                                {n.title}
                              </a>
                            ) : (
                              n.title
                            )}
                          </p>
                          {n.body && <p className="text-xs break-words text-ink-2">{n.body}</p>}
                          {n.deliveries.length > 0 && (
                            <p className="text-[11px] text-ink-3">
                              {n.deliveries
                                .map(
                                  (d) => `${CHANNEL_LABEL[d.channel]}: ${d.status}${d.detail ? ` (${d.detail})` : ''}`,
                                )
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        <span className="text-xs text-ink-3">{formatDateTime(n.occurredAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
            <Card role="region" aria-label="Notification rules">
              <CardHeader
                title="Rules"
                subtitle={`Email ${v.channels.email ? 'configured' : 'not configured'} · Teams ${
                  v.channels.teams ? 'configured' : 'not configured'
                }. ${canEdit ? 'Changes are audited.' : 'Only a Test Lead can change these.'}`}
              />
              <CardBody>
                <Table aria-label="Which events notify, and where">
                  <thead>
                    <tr>
                      <Th>Event</Th>
                      <Th>On (dashboard feed)</Th>
                      <Th>Email</Th>
                      <Th>Teams</Th>
                      <Th>Set by</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.rules.map((r) => (
                      <RuleRow key={r.event} r={r} channels={v.channels} canEdit={canEdit} onSaved={state.reload} />
                    ))}
                  </tbody>
                </Table>
              </CardBody>
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}
