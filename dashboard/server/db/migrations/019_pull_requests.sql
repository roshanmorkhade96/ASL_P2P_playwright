-- Pull requests the dashboard opened for a requirement's reviewed code (distinct from the GitHub-sync
-- `pull_request` table, which mirrors every PR on GitHub). A Test Lead (or Senior QA with pr.create) picks
-- a target branch from the Pending Push view, which lists every file whose last code_review_decision is
-- 'approve' on its current content. The dashboard runs `gh pr create` and records the PR here so the same
-- push is not raised twice and the team can see what is in flight. Authoritative open/merged/closed state
-- lives on GitHub; the status here is the dashboard's last known snapshot.
CREATE TABLE opened_pr (
  opened_pr_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id         TEXT NOT NULL REFERENCES requirement (req_id),
  source_branch  TEXT NOT NULL,                      -- the branch that holds the reviewed code
  target_branch  TEXT NOT NULL,                      -- the branch PRs are opened against (defaults to master)
  head_sha       TEXT,                               -- commit SHA on source_branch when PR was opened
  pr_number      INTEGER,                            -- GitHub PR number returned by `gh pr create`
  pr_url         TEXT,                               -- full URL
  title          TEXT NOT NULL,
  body           TEXT,
  files_json     TEXT NOT NULL,                      -- JSON array of file paths included at open time
  status         TEXT NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open', 'merged', 'closed', 'draft')),
  created_by     INTEGER NOT NULL REFERENCES app_user (user_id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX idx_opened_pr_req ON opened_pr (req_id);
CREATE INDEX idx_opened_pr_status ON opened_pr (status, created_at);
