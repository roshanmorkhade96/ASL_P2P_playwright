-- v2 Phase 2: the requirement's test plan, its test cases, and the people's decisions on them.
--
-- The files stay the source of truth (test-plans/<REQ-ID>.md, test-cases/**). The dashboard keeps a snapshot of every
-- distinct content it has seen, so earlier versions stay readable and a change after approval is visible.

-- Agent runs started with /plan-requirement <REQ-ID> or /write-cases <REQ-ID> (from the event hook).
ALTER TABLE workflow ADD COLUMN req_id TEXT;
CREATE INDEX idx_workflow_req ON workflow (req_id);

CREATE TABLE plan_version (
  req_id        TEXT NOT NULL REFERENCES requirement (req_id),
  version       INTEGER NOT NULL,
  content_hash  TEXT NOT NULL,                          -- of the plan without its Status / Approved lines and Review history
  content       TEXT NOT NULL,
  file_path     TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  PRIMARY KEY (req_id, version),
  UNIQUE (req_id, content_hash)
);

CREATE TABLE case_version (
  case_id       TEXT NOT NULL,
  version       INTEGER NOT NULL,
  req_id        TEXT NOT NULL REFERENCES requirement (req_id),
  content_hash  TEXT NOT NULL,                          -- of the case block without its Status / Approved lines
  content       TEXT NOT NULL,
  file_path     TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  PRIMARY KEY (case_id, version),
  UNIQUE (case_id, content_hash)
);
CREATE INDEX idx_case_version_req ON case_version (req_id);

-- Every review action by a person: approve, reject, request changes or comment, on one version of one artifact.
CREATE TABLE review_decision (
  decision_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id           TEXT NOT NULL REFERENCES requirement (req_id),
  artifact_kind    TEXT NOT NULL CHECK (artifact_kind IN ('analysis', 'plan', 'case')),
  artifact_id      TEXT NOT NULL,                      -- REQ-ID for analysis and plan; the case ID for a case
  artifact_version INTEGER NOT NULL,
  content_hash     TEXT,
  decision         TEXT NOT NULL CHECK (decision IN ('approve', 'reject', 'request_changes', 'comment')),
  comment          TEXT,
  user_id          INTEGER NOT NULL REFERENCES app_user (user_id),
  decided_at       TEXT NOT NULL
);
CREATE INDEX idx_review_decision_req ON review_decision (req_id, decided_at);
CREATE INDEX idx_review_decision_artifact ON review_decision (artifact_kind, artifact_id);
CREATE TRIGGER review_decision_no_update BEFORE UPDATE ON review_decision
BEGIN SELECT RAISE(ABORT, 'review decisions cannot be changed'); END;
CREATE TRIGGER review_decision_no_delete BEFORE DELETE ON review_decision
BEGIN SELECT RAISE(ABORT, 'review decisions cannot be deleted'); END;
