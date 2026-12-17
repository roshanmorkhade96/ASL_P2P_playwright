-- Phase 5: GitHub and Jira caches. Filled only by an explicit sync that succeeded against the real API;
-- nothing here is ever derived or estimated. Local git history is read live and is not cached.

ALTER TABLE pull_request ADD COLUMN draft INTEGER;
ALTER TABLE pull_request ADD COLUMN merged_at TEXT;
ALTER TABLE pull_request ADD COLUMN closed_at TEXT;
ALTER TABLE pull_request ADD COLUMN merge_commit_sha TEXT;
ALTER TABLE pull_request ADD COLUMN head_sha TEXT;
ALTER TABLE pull_request ADD COLUMN reviews_json TEXT;        -- [{ "user", "state", "submittedAt" }] from the reviews API
CREATE INDEX idx_pull_request_merge_sha ON pull_request (merge_commit_sha);

-- GitHub Actions workflow runs (metadata only: the test results stay in the CI artifacts).
CREATE TABLE ci_run (
  ci_run_id     INTEGER PRIMARY KEY,                    -- GitHub's run id
  name          TEXT,
  workflow_path TEXT,                                   -- .github/workflows/<file>.yml
  event         TEXT,                                   -- push | pull_request | schedule | workflow_dispatch | ...
  status        TEXT,                                   -- queued | in_progress | completed | ...
  conclusion    TEXT,                                   -- success | failure | cancelled | skipped | ... (NULL while running)
  head_branch   TEXT,
  head_sha      TEXT,
  run_attempt   INTEGER,
  actor         TEXT,
  url           TEXT,
  created_at    TEXT,
  updated_at    TEXT,
  artifacts_json TEXT,                                  -- [{ "name", "sizeBytes", "expired", "expiresAt" }] when fetched
  synced_at     TEXT NOT NULL
);
CREATE INDEX idx_ci_run_created ON ci_run (created_at);
CREATE INDEX idx_ci_run_sha ON ci_run (head_sha);

ALTER TABLE jira_issue ADD COLUMN labels_json TEXT;
ALTER TABLE jira_issue ADD COLUMN links_json TEXT;           -- [{ "key", "type", "direction", "status", "issueType" }]
ALTER TABLE jira_issue ADD COLUMN parent_key TEXT;
ALTER TABLE jira_issue ADD COLUMN found_by TEXT;             -- project-search | reference (named in the repo)
