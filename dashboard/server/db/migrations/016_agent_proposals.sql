-- Agent proposals: what a dashboard-started generator or healer run wants a person to decide, instead of asking in a
-- chat nobody is watching.
--
--   automation_plan  the Gate 2 automation plan (step 1 of /automate-requirement); approving it lets step 2 build it
--   edit             one exact text replacement in a file under tests/ or src/: a changed existing locator, a healer fix,
--                    a test.fixme / test.fail mark (Gate 4). Approving it makes the dashboard apply it; the file then
--                    goes through Code Changes & Review like any other change
--   case_status      mark an Approved case Automated, with the spec that automates it
--
-- The agent writes them to .dashboard/agent-runs/<agent_run_id>/proposals.json; the dashboard reads and checks that file
-- when the run ends. A proposal is decided once, by a person; rows are never deleted.

CREATE TABLE agent_proposal (
  proposal_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_run_id    TEXT NOT NULL REFERENCES agent_run (agent_run_id),
  req_id          TEXT NOT NULL REFERENCES requirement (req_id),
  seq             INTEGER NOT NULL,                          -- its place in the run's file
  kind            TEXT NOT NULL CHECK (kind IN ('automation_plan', 'edit', 'case_status')),
  title           TEXT NOT NULL,
  category        TEXT,                                      -- edit: locator | test-logic | expected-value | app-defect | fixme | fail | plan
  reason          TEXT,
  evidence        TEXT,
  body            TEXT,                                      -- automation_plan: the plan (Markdown)
  file_path       TEXT,                                      -- edit: the file; case_status: the spec (Automated in)
  old_text        TEXT,
  new_text        TEXT,
  case_id         TEXT,                                      -- case_status
  case_ids_json   TEXT,                                      -- cases the proposal concerns
  affects_json    TEXT,                                      -- other specs or page objects it affects (from the agent)
  content_hash    TEXT NOT NULL,                             -- sha256 of what the person approves
  status          TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'applied', 'rejected', 'changes_requested', 'invalid')),
  status_reason   TEXT,                                      -- invalid: why the dashboard refused it
  created_at      TEXT NOT NULL,
  decided_by      INTEGER REFERENCES app_user (user_id),
  decided_at      TEXT,
  decision_comment TEXT,
  applied_hash    TEXT,                                      -- edit / case_status: sha256 of the file after applying
  UNIQUE (agent_run_id, seq)
);
CREATE INDEX idx_agent_proposal_req ON agent_proposal (req_id, status);

CREATE TRIGGER agent_proposal_no_delete BEFORE DELETE ON agent_proposal
BEGIN SELECT RAISE(ABORT, 'agent proposals cannot be deleted'); END;

-- Decided once: a decision is never rewritten.
CREATE TRIGGER agent_proposal_final BEFORE UPDATE ON agent_proposal
WHEN OLD.status <> 'pending'
BEGIN SELECT RAISE(ABORT, 'a decided agent proposal cannot change'); END;

-- Which step of a command a dashboard run was, and for a build, the automation plan it built.
ALTER TABLE agent_run ADD COLUMN phase TEXT CHECK (phase IN ('plan', 'build', 'heal'));
ALTER TABLE agent_run ADD COLUMN plan_proposal_id INTEGER REFERENCES agent_proposal (proposal_id);
ALTER TABLE agent_run ADD COLUMN proposals_json TEXT;        -- { written, pending, invalid } counts when it ended
