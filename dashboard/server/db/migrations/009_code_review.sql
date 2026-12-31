-- v2 Phase 4: quality checks and code review for automation the agents wrote.
--
-- Files stay in the repository; the git index stays the "last approved" state. A person's approval of a file is
-- recorded here with the exact content they saw (sha256), and the dashboard stages exactly that content.

-- One run of the quality checks (typecheck, lint, test discovery, case mapping, duplicate IDs, framework rules).
CREATE TABLE quality_run (
  run_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id      TEXT REFERENCES requirement (req_id),   -- the requirement it was started for, if any
  status      TEXT NOT NULL CHECK (status IN ('running', 'passed', 'failed', 'error')),
  note        TEXT,                                   -- e.g. "files changed during the run"
  head_sha    TEXT,
  started_by  INTEGER REFERENCES app_user (user_id),  -- NULL while no account exists (single-user mode)
  started_at  TEXT NOT NULL,
  ended_at    TEXT
);

CREATE TABLE quality_check (
  run_id      INTEGER NOT NULL REFERENCES quality_run (run_id) ON DELETE CASCADE,
  check_key   TEXT NOT NULL,
  label       TEXT NOT NULL,
  ordinal     INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('pending', 'running', 'passed', 'failed', 'warning', 'error', 'skipped')),
  summary     TEXT,
  output      TEXT,                                   -- redacted, truncated
  findings    TEXT,                                   -- JSON [{ file, line, message }]
  duration_ms INTEGER,
  PRIMARY KEY (run_id, check_key)
);

-- The code files (tests/, src/) that differed from HEAD when the run started, with the content it checked.
CREATE TABLE quality_run_file (
  run_id       INTEGER NOT NULL REFERENCES quality_run (run_id) ON DELETE CASCADE,
  path         TEXT NOT NULL,
  content_hash TEXT NOT NULL,                         -- sha256 of the file, or 'deleted'
  PRIMARY KEY (run_id, path)
);

-- A person's review of one file's content: approve (staged with git), reject, request changes or comment.
CREATE TABLE code_review_decision (
  review_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id       TEXT REFERENCES requirement (req_id),
  path         TEXT NOT NULL,
  change_type  TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'deleted')),
  content_hash TEXT NOT NULL,                         -- sha256 of what the reviewer saw, or 'deleted'
  head_blob    TEXT,                                  -- the HEAD version it was compared with
  decision     TEXT NOT NULL CHECK (decision IN ('approve', 'reject', 'request_changes', 'comment')),
  comment      TEXT,
  quality_run  INTEGER REFERENCES quality_run (run_id), -- the passing run that covered this content (approve)
  user_id      INTEGER NOT NULL REFERENCES app_user (user_id),
  decided_at   TEXT NOT NULL
);
CREATE INDEX idx_code_review_path ON code_review_decision (path, content_hash);
CREATE INDEX idx_code_review_req ON code_review_decision (req_id);
CREATE TRIGGER code_review_no_update BEFORE UPDATE ON code_review_decision
BEGIN SELECT RAISE(ABORT, 'code reviews cannot be changed'); END;
CREATE TRIGGER code_review_no_delete BEFORE DELETE ON code_review_decision
BEGIN SELECT RAISE(ABORT, 'code reviews cannot be deleted'); END;
