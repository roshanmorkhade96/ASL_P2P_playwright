-- QA Command Center schema, version 1.
-- Test cases are NOT stored here: test-cases/**/*.md stays the source of truth and is read live.
-- All timestamps are ISO-8601 UTC strings ('2026-12-16T09:00:00.000Z').

-- ---------------------------------------------------------------------------
-- Agent events (Phase 3). agent_event is the raw, append-only log; the other
-- agent tables are projections rebuilt from it, so they can be recomputed.
-- ---------------------------------------------------------------------------
CREATE TABLE agent_event (
  event_id            TEXT PRIMARY KEY,               -- producer-generated; duplicates are ignored
  workflow_id         TEXT,
  execution_id        TEXT,
  parent_execution_id TEXT,
  agent_name          TEXT,                           -- real subagent type, e.g. playwright-test-planner
  event_type          TEXT NOT NULL,
  status              TEXT,
  ts                  TEXT NOT NULL,                  -- when it happened (producer clock, UTC)
  received_at         TEXT NOT NULL,                  -- when the dashboard stored it
  duration_ms         INTEGER,
  jira_issue_id       TEXT,
  tool_name           TEXT,
  input_summary       TEXT,                           -- redacted, truncated; never prompt text
  output_summary      TEXT,
  artifact_path       TEXT,
  error_message       TEXT,
  git_commit_sha      TEXT,
  pull_request_url    TEXT,
  source              TEXT NOT NULL DEFAULT 'hook'    -- hook | backfill
);
CREATE INDEX idx_agent_event_workflow ON agent_event (workflow_id, ts);
CREATE INDEX idx_agent_event_execution ON agent_event (execution_id, ts);
CREATE INDEX idx_agent_event_type_ts ON agent_event (event_type, ts);

CREATE TABLE workflow (
  workflow_id   TEXT PRIMARY KEY,
  command       TEXT,                                 -- e.g. /new-requirement
  jira_issue_id TEXT,
  branch        TEXT,
  status        TEXT NOT NULL,                        -- running | waiting_approval | completed | failed | cancelled | unknown
  current_stage TEXT,
  started_at    TEXT,
  ended_at      TEXT,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_workflow_started ON workflow (started_at);
CREATE INDEX idx_workflow_jira ON workflow (jira_issue_id);

CREATE TABLE agent_execution (
  execution_id        TEXT PRIMARY KEY,
  workflow_id         TEXT REFERENCES workflow (workflow_id) ON DELETE CASCADE,
  parent_execution_id TEXT,
  agent_name          TEXT NOT NULL,
  status              TEXT NOT NULL,
  task_summary        TEXT,
  started_at          TEXT,
  ended_at            TEXT,
  duration_ms         INTEGER,
  tool_calls          INTEGER NOT NULL DEFAULT 0,
  tool_failures       INTEGER NOT NULL DEFAULT 0,
  retries             INTEGER NOT NULL DEFAULT 0,
  input_tokens        INTEGER,                        -- NULL = not known; never estimated
  output_tokens       INTEGER,
  last_error          TEXT
);
CREATE INDEX idx_agent_execution_agent ON agent_execution (agent_name, started_at);
CREATE INDEX idx_agent_execution_workflow ON agent_execution (workflow_id);

CREATE TABLE tool_execution (
  tool_execution_id TEXT PRIMARY KEY,
  execution_id      TEXT REFERENCES agent_execution (execution_id) ON DELETE CASCADE,
  workflow_id       TEXT,
  tool_name         TEXT NOT NULL,
  status            TEXT NOT NULL,                    -- started | completed | failed
  started_at        TEXT,
  ended_at          TEXT,
  duration_ms       INTEGER,
  error_message     TEXT
);
CREATE INDEX idx_tool_execution_execution ON tool_execution (execution_id);
CREATE INDEX idx_tool_execution_tool ON tool_execution (tool_name, started_at);

CREATE TABLE artifact (
  artifact_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  execution_id   TEXT REFERENCES agent_execution (execution_id) ON DELETE CASCADE,
  workflow_id    TEXT,
  path           TEXT NOT NULL,                       -- repo-relative
  kind           TEXT,                                -- spec | page-object | test-case | plan | other
  state          TEXT NOT NULL,                       -- generated | validated | submitted | approved | rejected | committed | in_pr (only when observed)
  observed_at    TEXT NOT NULL,
  git_commit_sha TEXT,
  pull_request_url TEXT
);
CREATE INDEX idx_artifact_workflow ON artifact (workflow_id);
CREATE INDEX idx_artifact_path ON artifact (path);

CREATE TABLE approval (
  approval_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id  TEXT,
  gate         TEXT,                                  -- Gate 1..6, or case-file
  subject      TEXT,                                  -- case ID, file or question
  question     TEXT,
  decision     TEXT,                                  -- the answer as given; NULL while pending
  actor        TEXT,                                  -- human name only when recorded; never an agent
  requested_at TEXT,
  decided_at   TEXT,
  source       TEXT NOT NULL                          -- hook | case-file
);
CREATE INDEX idx_approval_workflow ON approval (workflow_id);

-- ---------------------------------------------------------------------------
-- Test execution history (Phase 4). Survives local report cleanup and CI artifact expiry.
-- ---------------------------------------------------------------------------
CREATE TABLE test_run (
  run_id          TEXT PRIMARY KEY,                   -- local:<hash> or gha:<run id>:<attempt>
  source          TEXT NOT NULL,                      -- local | github-actions
  started_at      TEXT,
  ended_at        TEXT,
  duration_ms     INTEGER,
  environment     TEXT,
  base_url        TEXT,
  branch          TEXT,
  commit_sha      TEXT,
  trigger         TEXT,                               -- manual | schedule | push | workflow_dispatch | local | dashboard
  ci_run_url      TEXT,
  total           INTEGER NOT NULL DEFAULT 0,
  passed          INTEGER NOT NULL DEFAULT 0,
  failed          INTEGER NOT NULL DEFAULT 0,
  broken          INTEGER NOT NULL DEFAULT 0,
  skipped         INTEGER NOT NULL DEFAULT 0,
  flaky           INTEGER NOT NULL DEFAULT 0,
  ingested_at     TEXT NOT NULL
);
CREATE INDEX idx_test_run_started ON test_run (started_at);
CREATE INDEX idx_test_run_branch ON test_run (branch, started_at);

CREATE TABLE test_result (
  result_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id         TEXT NOT NULL REFERENCES test_run (run_id) ON DELETE CASCADE,
  case_id        TEXT,                                -- leading ID of the title, NULL if none
  title          TEXT NOT NULL,
  spec_file      TEXT,
  project        TEXT NOT NULL,
  status         TEXT NOT NULL,                       -- passed | failed | broken | skipped
  attempts       INTEGER NOT NULL DEFAULT 1,
  duration_ms    INTEGER,
  error_message  TEXT,
  error_stack    TEXT,
  signature_id   INTEGER REFERENCES failure_signature (signature_id),
  UNIQUE (run_id, title, project)
);
CREATE INDEX idx_test_result_case ON test_result (case_id);
CREATE INDEX idx_test_result_status ON test_result (status);

CREATE TABLE report_artifact (
  report_artifact_id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id      TEXT NOT NULL REFERENCES test_run (run_id) ON DELETE CASCADE,
  result_id   INTEGER REFERENCES test_result (result_id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,                          -- html | junit | allure | traceability | trace | screenshot | video | gha-artifact
  location    TEXT NOT NULL,                          -- repo-relative path or URL (a reference, never a copy)
  expires_at  TEXT,
  available   INTEGER NOT NULL DEFAULT 1,             -- re-checked; 0 once the file or artifact is gone
  checked_at  TEXT NOT NULL
);
CREATE INDEX idx_report_artifact_run ON report_artifact (run_id);

CREATE TABLE failure_signature (
  signature_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  fingerprint    TEXT NOT NULL UNIQUE,                -- normalised error text
  category       TEXT NOT NULL,                       -- product | automation | locator | assertion | timeout | environment | network | unknown
  rule           TEXT NOT NULL,                       -- which rule chose the category (explainability)
  sample_message TEXT,
  first_seen     TEXT NOT NULL,
  last_seen      TEXT NOT NULL,
  occurrences    INTEGER NOT NULL DEFAULT 1
);

-- ---------------------------------------------------------------------------
-- External caches (Phase 5). Re-fetchable; synced_at says how fresh they are.
-- ---------------------------------------------------------------------------
CREATE TABLE git_commit (
  sha          TEXT PRIMARY KEY,
  author_name  TEXT,
  authored_at  TEXT,
  message      TEXT,
  branch       TEXT,
  files_json   TEXT,                                  -- JSON array of changed paths
  source       TEXT NOT NULL,                         -- local-git | github-api
  synced_at    TEXT NOT NULL
);
CREATE INDEX idx_git_commit_authored ON git_commit (authored_at);

CREATE TABLE pull_request (
  number         INTEGER PRIMARY KEY,
  title          TEXT,
  author         TEXT,
  state          TEXT,
  merged         INTEGER,
  head_branch    TEXT,
  base_branch    TEXT,
  url            TEXT,
  reviewers_json TEXT,
  created_at     TEXT,
  updated_at     TEXT,
  synced_at      TEXT NOT NULL
);

CREATE TABLE jira_issue (
  issue_key     TEXT PRIMARY KEY,
  project_key   TEXT,
  summary       TEXT,
  issue_type    TEXT,
  status        TEXT,
  priority      TEXT,
  assignee      TEXT,
  url           TEXT,
  updated_at    TEXT,
  synced_at     TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Audit and integration health (used from Phase 2).
-- ---------------------------------------------------------------------------
CREATE TABLE audit_event (
  audit_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts            TEXT NOT NULL,
  action        TEXT NOT NULL,                        -- e.g. integration.check
  actor         TEXT NOT NULL,                        -- 'dashboard-user' (local, unauthenticated) | agent:<type> | human name when known
  actor_kind    TEXT NOT NULL,                        -- human | agent | system
  source        TEXT NOT NULL,                        -- dashboard | hook | case-file | ci
  workflow_id   TEXT,
  subject       TEXT,
  prev_state    TEXT,
  new_state     TEXT,
  detail        TEXT
);
CREATE INDEX idx_audit_ts ON audit_event (ts);

CREATE TABLE integration_status (
  integration_id TEXT PRIMARY KEY,
  last_checked_at TEXT,
  last_success_at TEXT,
  last_result     TEXT,                               -- ok | error | skipped
  last_error      TEXT                                -- redacted
);
