-- v2 Phase 1: people, requirements and the lifecycle each requirement starts.
--
-- Accounts are created on the command line (npm run dashboard:users), never by the web app, and never seeded: the
-- dashboard does not invent names. Passwords are stored as scrypt hashes; sessions as SHA-256 hashes of the cookie.
CREATE TABLE app_user (
  user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('test_lead', 'senior_qa', 'tester')),
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  disabled_at   TEXT
);

CREATE TABLE user_session (
  session_hash TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES app_user (user_id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);
CREATE INDEX idx_user_session_user ON user_session (user_id);

-- One row per requirement. Its ID (REQ-<year>-<nnn>) is also its workflow ID: every later artifact links to it.
CREATE TABLE requirement (
  req_id            TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  project           TEXT NOT NULL,
  feature           TEXT,
  jira_key          TEXT,
  state             TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'paused', 'cancelled')),
  test_lead_user_id INTEGER REFERENCES app_user (user_id),
  created_by        INTEGER NOT NULL REFERENCES app_user (user_id),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  current_version   INTEGER NOT NULL
);
CREATE INDEX idx_requirement_updated ON requirement (updated_at);

-- Every upload is a new version; earlier versions and their original files are kept.
CREATE TABLE requirement_version (
  req_id       TEXT NOT NULL REFERENCES requirement (req_id),
  version      INTEGER NOT NULL,
  source_kind  TEXT NOT NULL CHECK (source_kind IN ('file', 'text', 'jira')),
  doc_name     TEXT NOT NULL,
  media_type   TEXT NOT NULL,
  byte_size    INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  stored_path  TEXT,                                   -- under .dashboard/requirements/, relative to it
  text         TEXT NOT NULL,                          -- extracted text, as the reviewer sees it
  text_note    TEXT,                                   -- e.g. "no text found: scanned PDF?"
  change_note  TEXT,
  uploaded_by  INTEGER NOT NULL REFERENCES app_user (user_id),
  uploaded_at  TEXT NOT NULL,
  PRIMARY KEY (req_id, version)
);
-- The same document cannot start a second workflow or be uploaded twice.
CREATE UNIQUE INDEX idx_requirement_version_sha ON requirement_version (sha256);

-- The 14 lifecycle stages of a requirement (server/lifecycle/stages.ts defines their order and owners).
CREATE TABLE lifecycle_stage (
  req_id       TEXT NOT NULL REFERENCES requirement (req_id),
  stage_key    TEXT NOT NULL,
  ordinal      INTEGER NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending', 'running', 'waiting_approval', 'completed', 'failed', 'blocked', 'skipped')),
  owner_kind   TEXT NOT NULL CHECK (owner_kind IN ('human', 'agent', 'system')),
  owner        TEXT,                                   -- user display name, agent type or "system"
  started_at   TEXT,
  completed_at TEXT,
  note         TEXT,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (req_id, stage_key)
);

-- Audit: who (signed-in user), why, and which workflow. Records cannot be changed or removed.
ALTER TABLE audit_event ADD COLUMN actor_user_id INTEGER;
ALTER TABLE audit_event ADD COLUMN reason TEXT;
CREATE INDEX idx_audit_workflow ON audit_event (workflow_id, ts);
CREATE TRIGGER audit_event_no_update BEFORE UPDATE ON audit_event
BEGIN SELECT RAISE(ABORT, 'audit records cannot be changed'); END;
CREATE TRIGGER audit_event_no_delete BEFORE DELETE ON audit_event
BEGIN SELECT RAISE(ABORT, 'audit records cannot be deleted'); END;
