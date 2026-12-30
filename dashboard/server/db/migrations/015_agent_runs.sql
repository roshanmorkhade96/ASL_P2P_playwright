-- Agent Execution Manager: Claude Code runs started from the dashboard.
--
-- One row per run of a fixed command (/plan-requirement, /write-cases, /automate-requirement, /heal-tests) for one
-- requirement. The run is linked to what the event hook records through its Claude Code session ID (workflow.session_id),
-- so agents, tool calls and written files keep coming from the existing projections; this table holds what only the
-- dashboard knows: who started it, its process outcome, the permission requests it was refused, and the files it changed.

CREATE TABLE agent_run (
  agent_run_id      TEXT PRIMARY KEY,                       -- ar-<uuid>
  session_id        TEXT NOT NULL UNIQUE,                   -- the Claude Code session (--session-id)
  req_id            TEXT NOT NULL REFERENCES requirement (req_id),
  command           TEXT NOT NULL CHECK (command IN ('/plan-requirement', '/write-cases', '/automate-requirement', '/heal-tests')),
  status            TEXT NOT NULL CHECK (status IN ('running', 'completed', 'needs_human', 'failed', 'cancelled', 'interrupted')),
  requested_by      INTEGER NOT NULL REFERENCES app_user (user_id),
  requested_at      TEXT NOT NULL,
  started_at        TEXT,
  ended_at          TEXT,
  duration_ms       INTEGER,
  pid               INTEGER,
  exit_code         INTEGER,
  stage_key         TEXT NOT NULL,                          -- the lifecycle stage the run works on
  stage_status      TEXT,                                   -- that stage's status when the run started
  rerun_of          TEXT REFERENCES agent_run (agent_run_id),
  -- From Claude Code's own report (stream-json), never estimated:
  model             TEXT,
  num_turns         INTEGER,
  cost_usd          REAL,
  input_tokens      INTEGER,
  output_tokens     INTEGER,
  result_subtype    TEXT,                                   -- success | error_max_turns | error_during_execution | ...
  result_text       TEXT,                                   -- the final message, redacted and clipped
  error             TEXT,
  permission_denials_json TEXT,                             -- [{ tool, target, reason }]: what needed a person
  -- Files: dirty files (path -> content hash) when it started, and what differed when it ended.
  git_head          TEXT,
  git_branch        TEXT,
  files_before_json TEXT,
  files_changed_json TEXT,                                  -- [{ path, change, area }]
  log_json          TEXT,                                   -- the last lines of its activity log, redacted
  cancelled_by      INTEGER REFERENCES app_user (user_id),
  cancelled_at      TEXT
);
CREATE INDEX idx_agent_run_req ON agent_run (req_id, requested_at);
CREATE INDEX idx_agent_run_status ON agent_run (status);

-- The run history is kept: rows are never deleted.
CREATE TRIGGER agent_run_no_delete BEFORE DELETE ON agent_run
BEGIN SELECT RAISE(ABORT, 'agent runs cannot be deleted'); END;

-- A finished run's outcome is not rewritten (an interrupted run may still learn how its session ended).
CREATE TRIGGER agent_run_final BEFORE UPDATE OF status ON agent_run
WHEN OLD.status IN ('completed', 'needs_human', 'failed', 'cancelled')
BEGIN SELECT RAISE(ABORT, 'a finished agent run cannot change status'); END;
