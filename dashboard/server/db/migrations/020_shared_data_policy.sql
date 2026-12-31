-- Shared-data policy per requirement: some tests save or submit records on the demo app, which everyone
-- uses. An unattended agent run can't decide whether those tests may run, so a Test Lead sets the policy
-- once per requirement. The dashboard passes the current value in the /automate-requirement prompt so the
-- generator knows whether to include data-mutating specs or skip them.
--
-- NULL = not decided (agent will stop and ask); 'allow' = runs may create/submit; 'deny' = read-only only.
ALTER TABLE requirement ADD COLUMN shared_data_policy TEXT
  CHECK (shared_data_policy IN ('allow', 'deny'));
ALTER TABLE requirement ADD COLUMN shared_data_policy_at TEXT;
ALTER TABLE requirement ADD COLUMN shared_data_policy_by INTEGER REFERENCES app_user (user_id);
