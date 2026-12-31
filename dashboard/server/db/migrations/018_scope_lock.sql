-- v2 Phase 2 follow-up: a Test Lead can lock the current Approved set as the scope for automation,
-- so /automate-requirement can start even while some cases are still Draft.
--
-- Rationale: without this, case_approval only completes when every case is Approved or Deprecated
-- (sync.ts), which forces reviewers to Deprecate cases they want to keep for a later cycle. Locking
-- the scope lets Drafts stay Draft and only the Approved-at-lock-time set is passed to the generator.
--
-- One-shot per cycle: once locked, scope cannot be extended. A new scope needs a new requirement
-- cycle (or an explicit unlock, which this migration does not provide).
ALTER TABLE requirement ADD COLUMN scope_locked_at TEXT;
ALTER TABLE requirement ADD COLUMN scope_locked_by INTEGER REFERENCES app_user (user_id);
