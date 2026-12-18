-- v2 Phase 9: defect links and notifications.

-- A person links a failure (by its signature fingerprint) or a case to a defect (a Jira key or a URL), or removes such a
-- link. Append-only: the current links are the latest action per (target, defect). Nothing is created in Jira.
CREATE TABLE defect_link (
  link_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('signature', 'case')),
  target_id   TEXT NOT NULL,                          -- failure_signature.fingerprint, or a case ID
  defect_ref  TEXT NOT NULL,                          -- Jira key (ABC-123) or an http(s) URL
  action      TEXT NOT NULL CHECK (action IN ('link', 'unlink')),
  note        TEXT,
  user_id     INTEGER NOT NULL REFERENCES app_user (user_id),
  at          TEXT NOT NULL
);
CREATE INDEX idx_defect_link_target ON defect_link (target_kind, target_id, link_id);
CREATE TRIGGER defect_link_no_update BEFORE UPDATE ON defect_link
BEGIN SELECT RAISE(ABORT, 'defect links cannot be changed; record a new link or unlink'); END;
CREATE TRIGGER defect_link_no_delete BEFORE DELETE ON defect_link
BEGIN SELECT RAISE(ABORT, 'defect links cannot be deleted; record an unlink'); END;

-- Which events notify, and on which channels. No row = the default (dashboard feed only). Set by a Test Lead.
CREATE TABLE notification_rule (
  event         TEXT PRIMARY KEY,
  enabled       INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  channels_json TEXT NOT NULL,                        -- ["dashboard","email","teams"]
  changed_by    INTEGER NOT NULL REFERENCES app_user (user_id),
  changed_at    TEXT NOT NULL
);

-- One notification per event occurrence; dedupe_key makes a second scan of the same occurrence a no-op.
CREATE TABLE notification (
  notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
  event           TEXT NOT NULL,
  dedupe_key      TEXT NOT NULL UNIQUE,
  severity        TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title           TEXT NOT NULL,
  body            TEXT,
  link            TEXT,                               -- dashboard route, e.g. /requirements?id=REQ-2026-001
  subject         TEXT,                               -- requirement, run, task or scope it is about
  occurred_at     TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_notification_created ON notification (created_at);

-- One delivery attempt per notification and channel (email, teams); never repeated.
CREATE TABLE notification_delivery (
  delivery_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  notification_id INTEGER NOT NULL REFERENCES notification (notification_id),
  channel         TEXT NOT NULL CHECK (channel IN ('email', 'teams')),
  status          TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  detail          TEXT,
  attempted_at    TEXT NOT NULL,
  UNIQUE (notification_id, channel)
);

-- Small key/value settings kept by the dashboard (e.g. notifications_since: events before it are history, not news).
CREATE TABLE dashboard_setting (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL,
  set_at TEXT NOT NULL
);
