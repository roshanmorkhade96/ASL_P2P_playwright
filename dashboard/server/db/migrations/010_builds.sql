-- v2 Phase 5: builds and execution metadata.
-- A build is the code a run executed: a commit, plus (for a dashboard run started with uncommitted code changes) the
-- fingerprint of those changes. Several executions (CI runs, local runs) can share one build. A run whose commit was
-- never recorded has no build: it is shown as "not identifiable", never guessed.
CREATE TABLE build (
  build_id         TEXT PRIMARY KEY,                     -- <commit sha> or <commit sha>+wip-<fingerprint>
  build_no         INTEGER NOT NULL UNIQUE,              -- assigned by the dashboard, in the order builds were first seen
  commit_sha       TEXT NOT NULL,
  code_state       TEXT NOT NULL CHECK (code_state IN ('committed', 'uncommitted')),
  code_fingerprint TEXT,                                 -- sha256 of the changed code files (uncommitted builds only)
  changed_files_json TEXT,                               -- the uncommitted code files, for uncommitted builds
  branch           TEXT,                                 -- branch of the first execution seen
  commit_subject   TEXT,                                 -- from local git, when the commit exists locally
  commit_author    TEXT,
  committed_at     TEXT,
  app_version      TEXT,                                 -- application release, once a run records it (Phase 7)
  first_seen_at    TEXT NOT NULL
);
CREATE INDEX idx_build_commit ON build (commit_sha);

ALTER TABLE test_run ADD COLUMN build_id TEXT REFERENCES build (build_id);
CREATE INDEX idx_test_run_build ON test_run (build_id);

-- Dashboard runs: who asked, and the code state when the run started.
ALTER TABLE dashboard_run ADD COLUMN requested_by_user_id INTEGER REFERENCES app_user (user_id);
ALTER TABLE dashboard_run ADD COLUMN code_state TEXT;          -- committed | uncommitted
ALTER TABLE dashboard_run ADD COLUMN code_fingerprint TEXT;
ALTER TABLE dashboard_run ADD COLUMN changed_files_json TEXT;
ALTER TABLE dashboard_run ADD COLUMN suite_id TEXT;            -- set when started from the Suite Control Center

-- The commit a requirement's reviewed code was committed in (lifecycle stage "Build"), recorded when observed.
ALTER TABLE requirement ADD COLUMN build_commit TEXT;
ALTER TABLE requirement ADD COLUMN build_branch TEXT;
