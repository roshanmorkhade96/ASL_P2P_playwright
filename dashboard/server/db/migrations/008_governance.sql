-- v2 Phase 3: governance. Configurable role permissions, change requests on approved artifacts, and the marker that
-- says a requirement's cases were written from a plan that has since changed.

-- A Test Lead's change to what a role may do, on top of the built-in defaults (server/auth/permissions.ts).
-- One row per role and permission: the current override. Its history is in permission_change.
CREATE TABLE role_permission (
  role        TEXT NOT NULL CHECK (role IN ('senior_qa', 'tester')),  -- a Test Lead always has every permission
  permission  TEXT NOT NULL,
  granted     INTEGER NOT NULL CHECK (granted IN (0, 1)),
  changed_by  INTEGER NOT NULL REFERENCES app_user (user_id),
  changed_at  TEXT NOT NULL,
  reason      TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

-- Every permission change, append-only.
CREATE TABLE permission_change (
  change_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  role        TEXT NOT NULL,
  permission  TEXT NOT NULL,
  granted     INTEGER NOT NULL CHECK (granted IN (0, 1)),
  was_granted INTEGER NOT NULL CHECK (was_granted IN (0, 1)),
  changed_by  INTEGER NOT NULL REFERENCES app_user (user_id),
  changed_at  TEXT NOT NULL,
  reason      TEXT NOT NULL
);
CREATE TRIGGER permission_change_no_update BEFORE UPDATE ON permission_change
BEGIN SELECT RAISE(ABORT, 'permission changes cannot be changed'); END;
CREATE TRIGGER permission_change_no_delete BEFORE DELETE ON permission_change
BEGIN SELECT RAISE(ABORT, 'permission changes cannot be deleted'); END;

-- A request to change a test plan or a test case. Anyone with change.request may raise one; a person with
-- change.decide approves or rejects it. Approving writes a new version of the artifact (old versions stay in
-- plan_version / case_version), and that new version goes through approval again.
CREATE TABLE change_request (
  cr_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id           TEXT NOT NULL REFERENCES requirement (req_id),
  artifact_kind    TEXT NOT NULL CHECK (artifact_kind IN ('plan', 'case')),
  artifact_id      TEXT NOT NULL,                     -- REQ-ID for the plan; the case ID for a case
  base_version     INTEGER NOT NULL,                  -- the version the requester looked at
  base_hash        TEXT NOT NULL,
  reason           TEXT NOT NULL,
  proposed_content TEXT,                              -- the full new text (without Status / Approved), or none
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected', 'withdrawn')),
  requested_by     INTEGER NOT NULL REFERENCES app_user (user_id),
  requested_at     TEXT NOT NULL,
  decided_by       INTEGER REFERENCES app_user (user_id),
  decided_at       TEXT,
  decision_comment TEXT,
  result_version   INTEGER                            -- the new version the approval wrote, when it wrote one
);
CREATE INDEX idx_change_request_req ON change_request (req_id, status);
CREATE TRIGGER change_request_no_delete BEFORE DELETE ON change_request
BEGIN SELECT RAISE(ABORT, 'change requests cannot be deleted'); END;
-- What was asked never changes, and a decided request is final.
CREATE TRIGGER change_request_fixed BEFORE UPDATE ON change_request
WHEN OLD.status != 'open'
  OR NEW.req_id IS NOT OLD.req_id OR NEW.artifact_kind IS NOT OLD.artifact_kind OR NEW.artifact_id IS NOT OLD.artifact_id
  OR NEW.base_version IS NOT OLD.base_version OR NEW.base_hash IS NOT OLD.base_hash OR NEW.reason IS NOT OLD.reason
  OR NEW.proposed_content IS NOT OLD.proposed_content OR NEW.requested_by IS NOT OLD.requested_by
  OR NEW.requested_at IS NOT OLD.requested_at
BEGIN SELECT RAISE(ABORT, 'a change request cannot be edited, and a decided one is final'); END;

-- Set when an approved change to the plan is applied after cases were written: case generation then waits for a
-- new /write-cases run (or new case versions) before it can complete again.
ALTER TABLE requirement ADD COLUMN cases_stale_since TEXT;
