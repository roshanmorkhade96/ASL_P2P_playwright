-- v2 Phase 6: manual validation. A Test Lead sets the sampling policy; the dashboard calculates the sample of
-- eligible critical-flow cases for a requirement or a suite (required = ceil(eligible × percent / 100)), records why
-- each case was chosen, and the Test Lead assigns the tasks. A tester runs the case by hand and records the result with
-- evidence; the automation result stays hidden from them until they have submitted. Results are reconciled with the
-- latest automation results when read. Results, evidence, resolutions and release exceptions are append-only.

-- The sampling policy: every change is a new row (the newest is in force); nothing is edited or deleted.
CREATE TABLE manual_policy (
  policy_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  percent           INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 100),
  eligibility       TEXT NOT NULL CHECK (eligibility IN ('critical', 'critical_or_high')),
  per_feature       INTEGER NOT NULL CHECK (per_feature IN (0, 1)),    -- at least one case per feature
  include_failing   INTEGER NOT NULL CHECK (include_failing IN (0, 1)),
  include_changed   INTEGER NOT NULL CHECK (include_changed IN (0, 1)),
  due_days          INTEGER NOT NULL CHECK (due_days BETWEEN 1 AND 60),
  evidence_required TEXT NOT NULL CHECK (evidence_required IN ('never', 'failed', 'always')),
  set_by            INTEGER NOT NULL REFERENCES app_user (user_id),
  set_at            TEXT NOT NULL,
  reason            TEXT NOT NULL
);
CREATE TRIGGER manual_policy_no_update BEFORE UPDATE ON manual_policy
BEGIN SELECT RAISE(ABORT, 'a sampling policy cannot be changed; set a new one'); END;
CREATE TRIGGER manual_policy_no_delete BEFORE DELETE ON manual_policy
BEGIN SELECT RAISE(ABORT, 'sampling policies cannot be deleted'); END;

-- One calculated sample for a scope. At most one open sample per scope; a re-sample supersedes the open one (with a
-- reason, audited) and keeps it and its results.
CREATE TABLE manual_sample (
  sample_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_kind       TEXT NOT NULL CHECK (scope_kind IN ('requirement', 'suite')),
  scope_id         TEXT NOT NULL,                     -- REQ-ID or <feature>/<file>
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'superseded')),
  policy_json      TEXT NOT NULL,                     -- the policy as applied (id, percent, rules)
  eligible_count   INTEGER NOT NULL,
  required_count   INTEGER NOT NULL,
  population_json  TEXT NOT NULL,                     -- the eligible cases when calculated: [{id, priority, criticality}]
  build_id         TEXT,                              -- the latest build known when calculated, if any
  created_by       INTEGER REFERENCES app_user (user_id),
  created_at       TEXT NOT NULL,
  locked_at        TEXT,                              -- when validation started (first task started or result)
  superseded_at    TEXT,
  superseded_by    INTEGER REFERENCES app_user (user_id),
  supersede_reason TEXT
);
CREATE UNIQUE INDEX idx_manual_sample_open ON manual_sample (scope_kind, scope_id) WHERE status = 'open';
CREATE TRIGGER manual_sample_no_delete BEFORE DELETE ON manual_sample
BEGIN SELECT RAISE(ABORT, 'manual samples cannot be deleted'); END;
-- What was calculated never changes; a superseded sample is final.
CREATE TRIGGER manual_sample_fixed BEFORE UPDATE ON manual_sample
WHEN OLD.status = 'superseded'
  OR NEW.scope_kind IS NOT OLD.scope_kind OR NEW.scope_id IS NOT OLD.scope_id OR NEW.policy_json IS NOT OLD.policy_json
  OR NEW.eligible_count IS NOT OLD.eligible_count OR NEW.required_count IS NOT OLD.required_count
  OR NEW.population_json IS NOT OLD.population_json OR NEW.created_at IS NOT OLD.created_at
  OR NEW.created_by IS NOT OLD.created_by OR (OLD.locked_at IS NOT NULL AND NEW.locked_at IS NOT OLD.locked_at)
BEGIN SELECT RAISE(ABORT, 'a calculated sample cannot be edited'); END;

-- One selected case of a sample. Its status is derived (assignment, start, latest result, reconciliation); the row
-- keeps only who does it, by when, and when they started.
CREATE TABLE manual_task (
  task_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sample_id        INTEGER NOT NULL REFERENCES manual_sample (sample_id),
  case_id          TEXT NOT NULL,
  case_title       TEXT NOT NULL,
  case_hash        TEXT NOT NULL,                     -- the case's steps as sampled
  feature          TEXT NOT NULL,
  priority         TEXT,
  reasons_json     TEXT NOT NULL,                     -- why it was selected: ["High-priority critical flow", ...]
  assignee_user_id INTEGER REFERENCES app_user (user_id),
  assigned_by      INTEGER REFERENCES app_user (user_id),
  assigned_at      TEXT,
  due_at           TEXT,
  started_at       TEXT,
  UNIQUE (sample_id, case_id)
);
CREATE INDEX idx_manual_task_assignee ON manual_task (assignee_user_id);
CREATE TRIGGER manual_task_no_delete BEFORE DELETE ON manual_task
BEGIN SELECT RAISE(ABORT, 'manual validation tasks cannot be deleted'); END;
CREATE TRIGGER manual_task_fixed BEFORE UPDATE ON manual_task
WHEN NEW.sample_id IS NOT OLD.sample_id OR NEW.case_id IS NOT OLD.case_id OR NEW.case_hash IS NOT OLD.case_hash
  OR NEW.reasons_json IS NOT OLD.reasons_json
BEGIN SELECT RAISE(ABORT, 'a selected case cannot be changed'); END;

-- A tester's result. Append-only: a retest adds a new result, the latest one counts.
CREATE TABLE manual_result (
  result_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id           INTEGER NOT NULL REFERENCES manual_task (task_id),
  tester_user_id    INTEGER NOT NULL REFERENCES app_user (user_id),
  outcome           TEXT NOT NULL CHECK (outcome IN ('passed', 'failed', 'blocked')),
  actual_result     TEXT NOT NULL,
  notes             TEXT,
  environment       TEXT,
  defect_ref        TEXT,                             -- a defect the tester raised (Jira key or URL), when one
  case_hash         TEXT NOT NULL,                    -- the case's steps the tester followed
  automation_json   TEXT,                             -- the automation result at submission, shown only afterwards
  submitted_at      TEXT NOT NULL
);
CREATE INDEX idx_manual_result_task ON manual_result (task_id);
CREATE TRIGGER manual_result_no_update BEFORE UPDATE ON manual_result
BEGIN SELECT RAISE(ABORT, 'manual results cannot be changed; submit a new result'); END;
CREATE TRIGGER manual_result_no_delete BEFORE DELETE ON manual_result
BEGIN SELECT RAISE(ABORT, 'manual results cannot be deleted'); END;

-- Evidence files, kept under .dashboard/evidence/<task_id>/ and served only as downloads.
CREATE TABLE manual_evidence (
  evidence_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id      INTEGER NOT NULL REFERENCES manual_task (task_id),
  file_name    TEXT NOT NULL,
  media_type   TEXT NOT NULL,
  byte_size    INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  stored_path  TEXT NOT NULL,                         -- relative to .dashboard/evidence/
  uploaded_by  INTEGER NOT NULL REFERENCES app_user (user_id),
  uploaded_at  TEXT NOT NULL
);
CREATE INDEX idx_manual_evidence_task ON manual_evidence (task_id);
CREATE TRIGGER manual_evidence_no_update BEFORE UPDATE ON manual_evidence
BEGIN SELECT RAISE(ABORT, 'evidence cannot be changed'); END;
CREATE TRIGGER manual_evidence_no_delete BEFORE DELETE ON manual_evidence
BEGIN SELECT RAISE(ABORT, 'evidence cannot be deleted'); END;

-- A person's decision on a failed or mismatched result: confirm it as a defect, or ask for a retest. Never "pass".
CREATE TABLE manual_resolution (
  resolution_id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id       INTEGER NOT NULL REFERENCES manual_task (task_id),
  result_id     INTEGER NOT NULL REFERENCES manual_result (result_id),  -- the result it was decided against
  kind          TEXT NOT NULL CHECK (kind IN ('confirm_failure', 'retest')),
  reason        TEXT NOT NULL,
  defect_ref    TEXT,
  decided_by    INTEGER NOT NULL REFERENCES app_user (user_id),
  decided_at    TEXT NOT NULL
);
CREATE TRIGGER manual_resolution_no_update BEFORE UPDATE ON manual_resolution
BEGIN SELECT RAISE(ABORT, 'resolutions cannot be changed'); END;
CREATE TRIGGER manual_resolution_no_delete BEFORE DELETE ON manual_resolution
BEGIN SELECT RAISE(ABORT, 'resolutions cannot be deleted'); END;

-- An authorized exception: a named person accepts one blocking result for release, with a reason. The result keeps
-- its status (a failure stays a failure); the exception is shown next to it, and holds only for that result.
CREATE TABLE release_exception (
  exception_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id       INTEGER NOT NULL REFERENCES manual_task (task_id),
  result_id     INTEGER NOT NULL REFERENCES manual_result (result_id),
  blocker       TEXT NOT NULL CHECK (blocker IN ('failed', 'mismatch', 'blocked')),
  reason        TEXT NOT NULL,
  authorized_by INTEGER NOT NULL REFERENCES app_user (user_id),
  authorized_at TEXT NOT NULL
);
CREATE TRIGGER release_exception_no_update BEFORE UPDATE ON release_exception
BEGIN SELECT RAISE(ABORT, 'release exceptions cannot be changed'); END;
CREATE TRIGGER release_exception_no_delete BEFORE DELETE ON release_exception
BEGIN SELECT RAISE(ABORT, 'release exceptions cannot be deleted'); END;
