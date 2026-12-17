-- Phase 4: run history from allure-results/ (snapshotted, because every `playwright test` clears that folder),
-- and runs started from the dashboard.

ALTER TABLE test_run ADD COLUMN status TEXT;                -- complete | interrupted (cancelled from the dashboard)
ALTER TABLE test_run ADD COLUMN projects_json TEXT;         -- ["chromium", ...] seen in the results
ALTER TABLE test_run ADD COLUMN context_note TEXT;          -- where branch / commit / trigger came from
ALTER TABLE test_run ADD COLUMN workflow_id TEXT;           -- agent workflow whose recorded test command matches
ALTER TABLE test_run ADD COLUMN dashboard_run_id TEXT;      -- dashboard_run that started it
ALTER TABLE test_run ADD COLUMN attempts_hash TEXT;         -- hash of the attempt ids: unchanged input is not re-ingested

ALTER TABLE test_result ADD COLUMN history_key TEXT;        -- Allure historyId (stable per test and project)
ALTER TABLE test_result ADD COLUMN started_at TEXT;
ALTER TABLE test_result ADD COLUMN tags_json TEXT;
CREATE INDEX idx_test_result_run ON test_result (run_id, status);
CREATE INDEX idx_test_result_history ON test_result (history_key);

-- Every attempt Allure recorded (retries included). uuid = the Allure result file's uuid.
CREATE TABLE test_attempt (
  uuid         TEXT PRIMARY KEY,
  run_id       TEXT NOT NULL REFERENCES test_run (run_id) ON DELETE CASCADE,
  result_id    INTEGER REFERENCES test_result (result_id) ON DELETE CASCADE,
  status       TEXT NOT NULL,
  started_at   TEXT,
  ended_at     TEXT,
  duration_ms  INTEGER,
  error_message TEXT
);
CREATE INDEX idx_test_attempt_run ON test_attempt (run_id);

-- Runs started from the dashboard's guarded run control (one at a time).
CREATE TABLE dashboard_run (
  dashboard_run_id TEXT PRIMARY KEY,
  requested_at     TEXT NOT NULL,
  started_at       TEXT,
  ended_at         TEXT,
  status           TEXT NOT NULL,                     -- running | finished | failed-to-start | cancelled
  exit_code        INTEGER,
  project          TEXT NOT NULL,
  case_ids_json    TEXT NOT NULL,
  allow_data       INTEGER NOT NULL DEFAULT 0,
  args_json        TEXT NOT NULL,                     -- the exact argument list (no shell)
  branch           TEXT,
  commit_sha       TEXT,
  run_id           TEXT,                              -- test_run ingested afterwards
  output_tail      TEXT,                              -- last lines of output, redacted
  error            TEXT
);
