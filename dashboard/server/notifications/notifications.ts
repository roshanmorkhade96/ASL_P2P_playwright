// Notifications (v2 Phase 9). Events are read from what the dashboard already records (lifecycle stages, runs, manual
// tasks, release decisions); each occurrence becomes one notification, kept once by its dedupe key, so a second scan
// never repeats it. The dashboard feed is on for every event by default; email and Teams are off until a Test Lead turns
// them on for an event, and are used only when configured (SMTP_*, TEAMS_WEBHOOK_URL). Each channel is tried once per
// notification; the attempt is recorded and never retried, so nothing is sent twice.
// Events from before the first scan (notifications_since) are history, not news, and are not notified.
import { createRequire } from 'node:module';
import path from 'node:path';
import type {
  NotificationChannel,
  NotificationEvent,
  NotificationItem,
  NotificationRuleInfo,
  NotificationsView,
} from '../../shared/types.ts';
import type { SessionUser } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { redact } from '../integrations.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : null);

export const NOTIFY_EVENTS: { key: NotificationEvent; label: string; severity: NotificationItem['severity'] }[] = [
  { key: 'requirement_submitted', label: 'Requirement submitted', severity: 'info' },
  { key: 'planner_completed', label: 'Planner completed', severity: 'info' },
  { key: 'plan_approval_pending', label: 'Test plan approval pending', severity: 'warning' },
  { key: 'case_approval_pending', label: 'Test case approval pending', severity: 'warning' },
  { key: 'automation_completed', label: 'Automation generation completed', severity: 'info' },
  { key: 'code_review_pending', label: 'Code review pending', severity: 'warning' },
  { key: 'ci_failed', label: 'CI failed', severity: 'critical' },
  { key: 'critical_test_failed', label: 'Critical test failed', severity: 'critical' },
  { key: 'manual_assigned', label: 'Manual validation assigned', severity: 'info' },
  { key: 'manual_overdue', label: 'Manual validation overdue', severity: 'warning' },
  { key: 'release_blocked', label: 'Release blocked', severity: 'critical' },
  { key: 'release_approval_pending', label: 'Release approval pending', severity: 'warning' },
];
const EVENT_KEYS = new Set<string>(NOTIFY_EVENTS.map((e) => e.key));
export const CHANNELS: NotificationChannel[] = ['dashboard', 'email', 'teams'];

export interface Outgoing {
  title: string;
  body: string | null;
  link: string | null;
  severity: NotificationItem['severity'];
  event: NotificationEvent;
}
/** Channel senders. A missing sender means the channel is not configured. */
export interface NotificationSenders {
  email?: (n: Outgoing) => Promise<void>;
  teams?: (n: Outgoing) => Promise<void>;
}

/** Real senders from the environment: only the configured channels get one. */
export function defaultSenders(root: string, env: NodeJS.ProcessEnv, dashboardUrl: string | null): NotificationSenders {
  const out: NotificationSenders = {};
  const linkOf = (n: Outgoing) => (dashboardUrl && n.link ? `${dashboardUrl}/#${n.link}` : null);
  const to = env.NOTIFY_EMAIL_TO || env.REPORT_EMAIL_TO;
  if (env.SMTP_USER && env.SMTP_PASS && to) {
    out.email = async (n) => {
      const require = createRequire(path.join(root, 'package.json'));
      const nodemailer = require('nodemailer') as {
        createTransport: (o: object) => { sendMail: (m: object) => Promise<unknown>; close: () => void };
      };
      const port = Number(env.SMTP_PORT || 587);
      const t = nodemailer.createTransport({
        host: env.SMTP_HOST || 'smtp.office365.com',
        port,
        secure: port === 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
        connectionTimeout: 10_000,
      });
      try {
        const link = linkOf(n);
        await t.sendMail({
          from: env.SMTP_FROM || env.SMTP_USER,
          to,
          subject: `[QA Command Center] ${n.title}`,
          text: [n.body ?? '', link ? `Open: ${link}` : ''].filter(Boolean).join('\n\n'),
        });
      } finally {
        t.close();
      }
    };
  }
  const webhook = env.TEAMS_WEBHOOK_URL;
  if (webhook) {
    out.teams = async (n) => {
      const link = linkOf(n);
      const card = {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.4',
        body: [
          { type: 'TextBlock', text: n.title, weight: 'Bolder', size: 'Medium', wrap: true },
          ...(n.body ? [{ type: 'TextBlock', text: n.body, wrap: true }] : []),
        ],
        ...(link ? { actions: [{ type: 'Action.OpenUrl', title: 'Open in the dashboard', url: link }] } : {}),
      };
      const res = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'message',
          attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }],
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Teams answered ${res.status}`);
    };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Rules and settings

const DEFAULT_RULE = { enabled: true, channels: ['dashboard'] as NotificationChannel[] };

function ruleRows(db: Db) {
  return new Map(
    (
      db
        .prepare(`SELECT r.*, u.display_name FROM notification_rule r JOIN app_user u ON u.user_id = r.changed_by`)
        .all() as Row[]
    ).map((r) => [String(r.event), r]),
  );
}

export function rules(db: Db, senders: NotificationSenders): NotificationRuleInfo[] {
  const rows = ruleRows(db);
  return NOTIFY_EVENTS.map((e) => {
    const r = rows.get(e.key);
    const channels = r ? (JSON.parse(String(r.channels_json)) as NotificationChannel[]) : DEFAULT_RULE.channels;
    return {
      event: e.key,
      label: e.label,
      severity: e.severity,
      enabled: r ? Number(r.enabled) === 1 : DEFAULT_RULE.enabled,
      channels,
      isDefault: !r,
      changedBy: r ? s(r.display_name) : null,
      changedAt: r ? s(r.changed_at) : null,
      unavailable: channels.filter((c) => c !== 'dashboard' && !senders[c]),
    };
  });
}

export function setting(db: Db, key: string): string | null {
  return s((db.prepare('SELECT value FROM dashboard_setting WHERE key = ?').get(key) as Row | undefined)?.value);
}

/** Change one event's rule. Test Lead only (checked by the route); audited. */
export function setRule(db: Db, user: SessionUser, body: Record<string, unknown>): NotificationRuleInfo['event'] {
  const event = body.event;
  if (typeof event !== 'string' || !EVENT_KEYS.has(event)) throw new HttpError(400, 'unknown event');
  if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'enabled must be true or false');
  const list = body.channels;
  if (!Array.isArray(list) || list.some((c) => !CHANNELS.includes(c as NotificationChannel)))
    throw new HttpError(400, `channels must be a list of ${CHANNELS.join(', ')}`);
  const channels = CHANNELS.filter((c) => c === 'dashboard' || list.includes(c));
  const at = new Date().toISOString();
  const before = rules(db, {}).find((r) => r.event === event)!;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO notification_rule (event, enabled, channels_json, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (event) DO UPDATE SET enabled = excluded.enabled, channels_json = excluded.channels_json,
         changed_by = excluded.changed_by, changed_at = excluded.changed_at`,
    ).run(event, body.enabled ? 1 : 0, JSON.stringify(channels), user.userId, at);
    db.prepare(
      `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state, actor_user_id)
       VALUES (?, 'notification.rule', ?, 'human', 'dashboard', ?, ?, ?, ?)`,
    ).run(
      at,
      user.displayName,
      event,
      `${before.enabled ? 'on' : 'off'}: ${before.channels.join(', ')}`,
      `${body.enabled ? 'on' : 'off'}: ${channels.join(', ')}`,
      user.userId,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return event as NotificationEvent;
}

// ---------------------------------------------------------------------------------------------------------------------
// Detection

export interface Candidate {
  event: NotificationEvent;
  dedupeKey: string;
  occurredAt: string;
  title: string;
  body: string | null;
  link: string | null;
  subject: string | null;
}

const STAGE_EVENTS: { stage: string; status: string[]; event: NotificationEvent; text: (req: string) => string }[] = [
  { stage: 'planning', status: ['completed'], event: 'planner_completed', text: (r) => `Test plan written for ${r}` },
  {
    stage: 'plan_approval',
    status: ['waiting_approval'],
    event: 'plan_approval_pending',
    text: (r) => `Test plan of ${r} waits for approval`,
  },
  {
    stage: 'case_approval',
    status: ['waiting_approval'],
    event: 'case_approval_pending',
    text: (r) => `Test cases of ${r} wait for approval`,
  },
  {
    stage: 'automation',
    status: ['completed'],
    event: 'automation_completed',
    text: (r) => `Automation written for ${r}`,
  },
  {
    stage: 'code_review',
    status: ['waiting_approval'],
    event: 'code_review_pending',
    text: (r) => `Code changes of ${r} wait for review`,
  },
  {
    stage: 'release',
    status: ['waiting_approval'],
    event: 'release_approval_pending',
    text: (r) => `${r} is ready: the final release approval is pending`,
  },
  {
    stage: 'release',
    status: ['blocked', 'failed'],
    event: 'release_blocked',
    text: (r) => `Release of ${r} is blocked`,
  },
  {
    stage: 'reconciliation',
    status: ['blocked', 'failed'],
    event: 'release_blocked',
    text: (r) => `Release of ${r} is blocked at result reconciliation`,
  },
];

/** Every event occurrence the records show. `critical` = case IDs with Criticality: Critical. */
export function detectEvents(db: Db, critical: Set<string>, now = new Date()): Candidate[] {
  const out: Candidate[] = [];
  for (const r of db
    .prepare(
      `SELECT r.req_id, r.title, r.created_at, u.display_name FROM requirement r
         LEFT JOIN app_user u ON u.user_id = r.created_by`,
    )
    .all() as Row[]) {
    const id = String(r.req_id);
    out.push({
      event: 'requirement_submitted',
      dedupeKey: `requirement_submitted:${id}`,
      occurredAt: String(r.created_at),
      title: `Requirement ${id} submitted: ${String(r.title)}`,
      body: s(r.display_name) ? `Added by ${s(r.display_name)}.` : null,
      link: `/requirements?id=${id}`,
      subject: id,
    });
  }

  for (const st of db
    .prepare(
      `SELECT l.req_id, l.stage_key, l.status, l.started_at, l.completed_at, l.updated_at, l.note, q.state
         FROM lifecycle_stage l JOIN requirement q ON q.req_id = l.req_id`,
    )
    .all() as Row[]) {
    if (st.state === 'cancelled') continue;
    for (const e of STAGE_EVENTS) {
      if (e.stage !== st.stage_key || !e.status.includes(String(st.status))) continue;
      const id = String(st.req_id);
      // The start of this attempt identifies it: sending work back clears it, so a new attempt notifies again.
      const at = s(st.completed_at) ?? s(st.started_at) ?? String(st.updated_at);
      out.push({
        event: e.event,
        dedupeKey: `${e.event}:${id}:${String(st.stage_key)}:${String(st.status)}:${at}`,
        occurredAt: s(st.status === 'completed' ? st.completed_at : st.updated_at) ?? at,
        title: e.text(id),
        body: s(st.note),
        link: `/requirements?id=${id}`,
        subject: id,
      });
    }
  }

  for (const r of db
    .prepare(
      `SELECT run_id, started_at, ingested_at, branch, failed, broken, total, ci_run_url FROM test_run
        WHERE source = 'github-actions' AND (failed + broken) > 0`,
    )
    .all() as Row[]) {
    const id = String(r.run_id);
    out.push({
      event: 'ci_failed',
      dedupeKey: `ci_failed:${id}`,
      occurredAt: s(r.started_at) ?? String(r.ingested_at),
      title: `CI run failed: ${Number(r.failed) + Number(r.broken)} of ${Number(r.total)} tests${s(r.branch) ? ` on ${s(r.branch)}` : ''}`,
      body: s(r.ci_run_url),
      link: `/runs?run=${encodeURIComponent(id)}`,
      subject: id,
    });
  }

  if (critical.size) {
    const byRun = new Map<string, { at: string; cases: Set<string> }>();
    for (const r of db
      .prepare(
        `SELECT t.run_id, t.case_id, COALESCE(r.started_at, r.ingested_at) AS at FROM test_result t
           JOIN test_run r ON r.run_id = t.run_id WHERE t.status IN ('failed','broken') AND t.case_id IS NOT NULL`,
      )
      .all() as Row[]) {
      if (!critical.has(String(r.case_id))) continue;
      const k = String(r.run_id);
      const e = byRun.get(k) ?? { at: String(r.at), cases: new Set<string>() };
      e.cases.add(String(r.case_id));
      byRun.set(k, e);
    }
    for (const [runId, e] of byRun) {
      const ids = [...e.cases].sort();
      out.push({
        event: 'critical_test_failed',
        dedupeKey: `critical_test_failed:${runId}`,
        occurredAt: e.at,
        title: `Critical test${ids.length > 1 ? 's' : ''} failed: ${ids.join(', ')}`,
        body: `Run ${runId}`,
        link: `/runs?run=${encodeURIComponent(runId)}`,
        subject: runId,
      });
    }
  }

  const nowIso = now.toISOString();
  for (const t of db
    .prepare(
      `SELECT t.task_id, t.case_id, t.assigned_at, t.due_at, u.display_name,
              (SELECT COUNT(*) FROM manual_result m WHERE m.task_id = t.task_id) AS results
         FROM manual_task t LEFT JOIN app_user u ON u.user_id = t.assignee_user_id
        WHERE t.assigned_at IS NOT NULL`,
    )
    .all() as Row[]) {
    const id = Number(t.task_id);
    const who = s(t.display_name) ?? 'someone';
    const due = s(t.due_at);
    out.push({
      event: 'manual_assigned',
      dedupeKey: `manual_assigned:${id}:${String(t.assigned_at)}`,
      occurredAt: String(t.assigned_at),
      title: `Manual validation of ${String(t.case_id)} assigned to ${who}`,
      body: due ? `Due ${due.slice(0, 10)}.` : null,
      link: `/manual?task=${id}`,
      subject: String(t.case_id),
    });
    if (due && due < nowIso && Number(t.results) === 0)
      out.push({
        event: 'manual_overdue',
        dedupeKey: `manual_overdue:${id}:${due}`,
        occurredAt: due,
        title: `Manual validation of ${String(t.case_id)} is overdue (${who})`,
        body: `It was due ${due.slice(0, 10)} and has no result yet.`,
        link: `/manual?task=${id}`,
        subject: String(t.case_id),
      });
  }

  for (const d of db
    .prepare(
      `SELECT d.decision_id, d.scope_kind, d.scope_id, d.reason, d.decided_at, u.display_name
         FROM release_decision d JOIN app_user u ON u.user_id = d.decided_by WHERE d.decision = 'rejected'`,
    )
    .all() as Row[]) {
    const scope = String(d.scope_id);
    out.push({
      event: 'release_blocked',
      dedupeKey: `release_rejected:${Number(d.decision_id)}`,
      occurredAt: String(d.decided_at),
      title: `Release of ${scope} rejected by ${String(d.display_name)}`,
      body: s(d.reason),
      link: d.scope_kind === 'suite' ? `/suites?id=${encodeURIComponent(scope)}` : `/requirements?id=${scope}`,
      subject: scope,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Scan and delivery

export interface ScanResult {
  created: number;
  deliveries: { channel: 'email' | 'teams'; status: 'sent' | 'failed' | 'skipped' }[];
}

/**
 * Record new occurrences and deliver them. The first scan only sets notifications_since. Events turned off record
 * nothing; turning an event on later does not notify what happened while it was off.
 */
export async function scanNotifications(
  db: Db,
  critical: Set<string>,
  senders: NotificationSenders,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<ScanResult> {
  const nowIso = now.toISOString();
  let since = setting(db, 'notifications_since');
  if (!since) {
    db.prepare('INSERT OR IGNORE INTO dashboard_setting (key, value, set_at) VALUES (?, ?, ?)').run(
      'notifications_since',
      nowIso,
      nowIso,
    );
    return { created: 0, deliveries: [] };
  }
  const ruleList = rules(db, senders);
  const ruleOf = new Map(ruleList.map((r) => [r.event, r]));
  const fresh: { id: number; c: Candidate }[] = [];
  const insert = db.prepare(
    `INSERT OR IGNORE INTO notification (event, dedupe_key, severity, title, body, link, subject, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const c of detectEvents(db, critical, now)) {
    const rule = ruleOf.get(c.event)!;
    if (!rule.enabled) continue;
    const cutoff = !rule.isDefault && rule.changedAt && rule.changedAt > since ? rule.changedAt : since;
    if (c.occurredAt < cutoff) continue;
    const r = insert.run(
      c.event,
      c.dedupeKey,
      NOTIFY_EVENTS.find((e) => e.key === c.event)!.severity,
      c.title.slice(0, 300),
      c.body?.slice(0, 2000) ?? null,
      c.link,
      c.subject,
      c.occurredAt,
      nowIso,
    );
    if (r.changes) fresh.push({ id: Number(r.lastInsertRowid), c });
  }

  const deliveries: ScanResult['deliveries'] = [];
  const record = db.prepare(
    `INSERT OR IGNORE INTO notification_delivery (notification_id, channel, status, detail, attempted_at)
     VALUES (?, ?, ?, ?, ?)`,
  );
  for (const { id, c } of fresh) {
    const rule = ruleOf.get(c.event)!;
    for (const channel of rule.channels) {
      if (channel === 'dashboard') continue;
      // Claim the attempt first, so a concurrent scan can never send the same notification twice.
      const claim = record.run(id, channel, 'skipped', 'sending', new Date().toISOString());
      if (!claim.changes) continue;
      const send = senders[channel];
      let status: 'sent' | 'failed' | 'skipped' = 'skipped';
      let detail: string | null = 'channel not configured';
      if (send) {
        try {
          await send({ title: c.title, body: c.body, link: c.link, severity: rule.severity, event: c.event });
          status = 'sent';
          detail = null;
        } catch (err) {
          status = 'failed';
          detail = redact(err instanceof Error ? err.message.split('\n')[0] : String(err), env).slice(0, 300);
        }
      }
      db.prepare(
        `UPDATE notification_delivery SET status = ?, detail = ?, attempted_at = ? WHERE notification_id = ? AND channel = ?`,
      ).run(status, detail, new Date().toISOString(), id, channel);
      deliveries.push({ channel, status });
    }
  }
  return { created: fresh.length, deliveries };
}

export function notificationsView(db: Db, senders: NotificationSenders, limit = 100): NotificationsView {
  const items = db
    .prepare('SELECT * FROM notification ORDER BY occurred_at DESC, notification_id DESC LIMIT ?')
    .all(limit) as Row[];
  const ids = items.map((i) => Number(i.notification_id));
  const del = ids.length
    ? (db
        .prepare(
          `SELECT notification_id, channel, status, detail, attempted_at FROM notification_delivery
            WHERE notification_id IN (${ids.map(() => '?').join(',')})`,
        )
        .all(...ids) as Row[])
    : [];
  return {
    since: setting(db, 'notifications_since'),
    total: Number((db.prepare('SELECT COUNT(*) AS n FROM notification').get() as Row).n),
    channels: {
      dashboard: true,
      email: !!senders.email,
      teams: !!senders.teams,
    },
    items: items.map((i) => ({
      id: Number(i.notification_id),
      event: String(i.event) as NotificationEvent,
      label: NOTIFY_EVENTS.find((e) => e.key === i.event)?.label ?? String(i.event),
      severity: String(i.severity) as NotificationItem['severity'],
      title: String(i.title),
      body: s(i.body),
      link: s(i.link),
      subject: s(i.subject),
      occurredAt: String(i.occurred_at),
      createdAt: String(i.created_at),
      deliveries: del
        .filter((d) => Number(d.notification_id) === Number(i.notification_id))
        .map((d) => ({
          channel: String(d.channel) as 'email' | 'teams',
          status: String(d.status) as 'sent' | 'failed' | 'skipped',
          detail: s(d.detail),
          at: String(d.attempted_at),
        })),
    })),
    rules: rules(db, senders),
  };
}
