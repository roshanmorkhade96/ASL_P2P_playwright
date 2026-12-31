-- v2 Phase 8: final release approval. A Test Lead records a decision for a requirement or a suite; an approval is only
-- accepted while the scope's technical readiness (approvals, automation, manual validation, reconciliation) is READY,
-- and it holds for the build it was given on. The readiness, its blockers and exceptions at the time are kept with it.
-- Decisions are append-only: a later decision supersedes an earlier one, nothing is changed or deleted.
CREATE TABLE release_decision (
  decision_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_kind       TEXT NOT NULL CHECK (scope_kind IN ('requirement', 'suite')),
  scope_id         TEXT NOT NULL,
  decision         TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  build_ref        TEXT,                                -- build ID (suite) or build commit (requirement) decided on
  build_no         INTEGER,
  readiness_status TEXT NOT NULL,
  readiness_label  TEXT NOT NULL,
  blockers_json    TEXT NOT NULL,
  exceptions_json  TEXT NOT NULL,
  reason           TEXT,
  decided_by       INTEGER NOT NULL REFERENCES app_user (user_id),
  decided_at       TEXT NOT NULL
);
CREATE INDEX idx_release_decision_scope ON release_decision (scope_kind, scope_id, decision_id);
CREATE TRIGGER release_decision_no_update BEFORE UPDATE ON release_decision
BEGIN SELECT RAISE(ABORT, 'release decisions cannot be changed; record a new decision'); END;
CREATE TRIGGER release_decision_no_delete BEFORE DELETE ON release_decision
BEGIN SELECT RAISE(ABORT, 'release decisions cannot be deleted'); END;
