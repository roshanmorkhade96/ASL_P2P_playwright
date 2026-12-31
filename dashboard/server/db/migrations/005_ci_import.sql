-- Phase 7: test results imported from GitHub Actions artifacts.
-- One row per workflow run attempt the import looked at, so runs without results are not downloaded again.
-- 'error' outcomes are retried on the next import; the others are final.
CREATE TABLE ci_import (
  ci_run_id   INTEGER NOT NULL,
  run_attempt INTEGER NOT NULL,
  outcome     TEXT NOT NULL,                          -- imported | no-artifacts | expired | no-results | error
  results     INTEGER NOT NULL DEFAULT 0,
  message     TEXT,
  run_id      TEXT,                                   -- test_run.run_id when imported
  imported_at TEXT NOT NULL,
  PRIMARY KEY (ci_run_id, run_attempt)
);
