# 09 · GitHub and CI/CD integration

This document explains how code moves from a tester's machine (or an AI agent's output) into GitHub, and what GitHub
Actions does with it. Everything here was checked against the files in [`.github/workflows/`](../../.github/workflows/),
[`.githooks/pre-commit`](../../.githooks/pre-commit), [`scripts/`](../../scripts/) and the repository's git history.

> Status legend: **Implemented** = present and wired · **Partially implemented** = present with a known gap ·
> **Not implemented** = absent.

---

## 1. The big picture

```mermaid
flowchart LR
  subgraph Local["Tester's machine"]
    A[Agent or person writes code] --> B[Hooks: require-approved-cases / guard-shell-writes]
    B --> C[Person reviews: git diff]
    C --> D[git add = approval]
    D --> E[git commit -> .githooks/pre-commit<br/>typecheck · lint · format · cases:check]
  end
  E --> F[git push branch]
  F --> G[Pull request into main]
  G --> QG[quality-gates.yml<br/>gates job]
  G --> JP[jira-pr-status.yml<br/>card -> In Review]
  G --> M[Merge by a person]
  M --> QG2[quality-gates.yml on push to main]
  M --> DR[daily-regression.yml on push to main<br/>tests + Sheets, no email]
  M --> JD[jira-pr-status.yml<br/>card -> Done]
  S((08:42 IST cron)) --> DR2[daily-regression.yml<br/>tests + Allure + email + Pages + Teams + Sheets]
  H((Actions tab, by hand)) --> MAN[runSmokeSuite · runByFeature ·<br/>runspecifictest · cron-release-checker]
  DR & DR2 & MAN --> R[_run-playwright.yml<br/>one job per browser]
```

---

## 2. Every workflow

| Workflow | Trigger | What it does | Notifies? | Status |
|---|---|---|---|---|
| [`_run-playwright.yml`](../../.github/workflows/_run-playwright.yml) | `workflow_call` only (reusable) | One matrix job per browser project: `npm ci`, install browsers, validate inputs, run Playwright, write the traceability summary to the job summary, upload `daily-*`/`smoke-*`/… artifacts (`playwright-report/`, `reports/`, `test-results/`, `allure-results/`, 14 days). Optional `jira-sync` job afterwards. | No | Implemented |
| [`daily-regression.yml`](../../.github/workflows/daily-regression.yml) | `schedule` `12 3 * * *` (08:42 IST), `push` to `main`, `workflow_dispatch` | All tests on `chromium`, `firefox`, `webkit` → merge Allure results → Allure HTML + single-file report → email → Google Sheets → publish to GitHub Pages → Teams card. | Email, Pages and Teams **only** for schedule and manual runs (`github.event_name != 'push'`); Sheets on every run | Implemented |
| [`quality-gates.yml`](../../.github/workflows/quality-gates.yml) | `push` to `main`, every `pull_request`, `workflow_dispatch` | `gates` job: typecheck, lint, format check, `cases:check`. `e2e` job (all 4 browser projects) **only** on manual dispatch. | No | Implemented |
| [`runSmokeSuite.yml`](../../.github/workflows/runSmokeSuite.yml) | `workflow_dispatch` | Priority-filtered run (`High`, `High,Medium`, …) via [`scripts/run-by-priority.mjs`](../../scripts/run-by-priority.mjs), which reads priorities from `test-cases/`. | No | Implemented |
| [`runByFeature.yml`](../../.github/workflows/runByFeature.yml) | `workflow_dispatch` | Runs one folder under `tests/`; optional Jira update. | No | **Partially implemented**: the feature choice list is `[auth, workspace]`, but `tests/workspace/` does not exist and `access`, `approvals`, `finance`, `requisitions`, `sourcing`, `supplier` are missing from the list. |
| [`runspecifictest.yml`](../../.github/workflows/runspecifictest.yml) | `workflow_dispatch` | By case IDs (validated `^[A-Z]+-[0-9]+$`), spec path (must be under `tests/`) or title grep; refuses an empty selection. | No | Implemented |
| [`cron-release-checker.yml`](../../.github/workflows/cron-release-checker.yml) | `workflow_dispatch` only (the cron is commented out) | Full regression on all 4 projects incl. `mobile-chrome`, artifacts named `nightly-*`. | No | Implemented (manual only, despite the file name) |
| [`jira-pr-status.yml`](../../.github/workflows/jira-pr-status.yml) | `pull_request` into `main`: opened, reopened, ready_for_review, closed | Finds the Jira key in the branch name or PR title and runs [`scripts/jira-move.mjs`](../../scripts/jira-move.mjs): **In Review** on open, **Done** on merge, nothing on close-without-merge. Does nothing until the repo variable `JIRA_PROJECT` is set; missing secrets fail the job on purpose. | Jira only | Implemented (inactive until configured) |

### Notable details in the reusable runner

- **Input validation (shell)**: spec paths must match `^tests/[A-Za-z0-9_./-]*$` and contain no `..`; case IDs must match
  `^[A-Z]+-[0-9]+$`. A bad value fails the job with `::error::` and exit code 2. This keeps free text from the
  Actions form out of the command line.
- **`fail-fast: false`**: one browser failing does not cancel the others.
- **`if: !cancelled()`** on the summary, upload, report and Jira steps: failures still produce reports (that is when
  they matter most), a cancelled run does not.
- **Jira sync job**: downloads every browser's artifacts and runs [`scripts/jira-sync.mjs`](../../scripts/jira-sync.mjs).
  It comments, and moves to `JIRA_PASS_STATUS` / `JIRA_FAIL_STATUS` only if those variables are set. It never moves a
  card to Done (only a merged PR does).

### Notable details in the daily regression

| Step | Purpose |
|---|---|
| Merge Allure results | Copies `all-reports/*/allure-results` from the three browser artifacts into one folder. |
| Restore / save Allure history | `actions/cache` keeps `allure-report/history`, so Allure trend charts span runs. |
| `npm run allure:generate` + `allure:single` | [`scripts/allure-enrich.mjs`](../../scripts/allure-enrich.mjs) adds labels (severity, requirement, feature, case ID) from `test-cases/**` before Allure builds. |
| Upload `allure-report` artifact (30 days) | Download link is also the Teams card's fallback if Pages fails. |
| `npm run report:email` | [`scripts/send-report-email.mjs`](../../scripts/send-report-email.mjs), SMTP settings from secrets/variables. The workflow defaults to Microsoft 365 (`smtp.office365.com`), but `SMTP_HOST` can override it. |
| `scripts/sheets-sync.mjs` | Updates the Google Sheets tabs (Dashboard, Run history, Case status). Skips quietly when not configured. |
| `publish` job | `actions/deploy-pages@v4` with `continue-on-error: true`; a failure becomes a warning, not a red run. |
| `teams` job | [`scripts/notify-teams.mjs`](../../scripts/notify-teams.mjs) posts a card with "Open Allure report" (Pages URL, or the artifact download link as fallback). |

`concurrency: daily-regression` with `cancel-in-progress: false` queues overlapping runs instead of cancelling them.

---

## 3. Branch strategy as actually used

From `git branch -a` and `git log --merges`:

- `main` is the protected integration branch (Pages and `jira-pr-status.yml` target it).
- Work happens on short-lived branches named `feat/...` and `fix/...` (`feat/login-sign-in`, `feat/teams-sheets-reporting`,
  `feat/sheets-dashboard`, `fix/schedule-time`, `feat/high-priority-batch`) and is merged by **pull request**
  (PR #1 – #6 in the history).
- The current dashboard work lives on a branch named `dashbaord` (typo in the original) and is not merged yet.
- Jira-driven runs are expected to use a branch containing the key (`p2p-5-...`) or a PR title starting with it
  (`P2P-5: ...`) so `jira-pr-status.yml` can find the card. No such branch exists yet, because no Jira project is
  connected.

There is **no** release branch, tag-based release or environment promotion flow in the repository (**Not implemented**).

---

## 4. How locally generated code reaches GitHub

The repository treats **the git index as the last approved state** (CLAUDE.md, `.claude/workflow/gated-automation.md`).

```mermaid
sequenceDiagram
  autonumber
  participant Ag as Agent (generator / healer)
  participant Hk as Claude Code hooks
  participant P as Person (tester / Test Lead)
  participant G as git (local)
  participant GH as GitHub
  Ag->>Hk: Write tests/x.spec.ts
  Hk-->>Ag: DENY unless every case ID is Approved/Automated
  Ag->>G: file changed in working tree (not staged)
  P->>G: git diff (review, Gate 3)
  P->>G: git add (accept = approval)
  P->>G: git commit
  G->>G: .githooks/pre-commit: typecheck, lint, format:check, cases:check
  P->>GH: git push + open PR (Gate 5 for a Jira-key run)
  GH->>GH: quality-gates.yml (gates) + jira-pr-status.yml (In Review)
  P->>GH: Merge after checks pass (Gate 6)
  GH->>GH: daily-regression on push to main, card -> Done
```

Two routes produce the "approved" staging:

1. **Claude Code in the terminal** (`/new-requirement`, `/agentic-test`, `/heal-tests`): the person reviews with
   `git diff` and stages with `git add`. Claude never commits unless asked; for a Jira-key run, Gate 5 ("Open PR") is
   that ask and Gate 6 approves the merge ([gated-automation.md](../../.claude/workflow/gated-automation.md)).
2. **QA Command Center** (Code Changes & Review page): approving a file after a passing quality run stages exactly
   the reviewed content (sha256 per file) with git ([`dashboard/server/automation/review.ts`](../../dashboard/server/automation/review.ts)).
   The dashboard never commits; the requirement's *Build* stage waits until a person commits.

---

## 5. Automated vs human steps

| Step | Who | Where enforced |
|---|---|---|
| Write cases, plans, specs, page objects | Agent or person | Claude Code + hooks |
| Approve cases / plan / code / fixes | **Person** | Hooks ask; dashboard records decisions with role checks |
| Stage (`git add`) | **Person** (or dashboard on a person's approval) | git index |
| Commit | **Person** | `.githooks/pre-commit` runs the gates (bypass `--no-verify` exists; CI still re-runs them) |
| Push, open PR | **Person** (Claude only at Gate 5 when asked) | — |
| Gates on PR / push | Automated | `quality-gates.yml` |
| Merge | **Person** | GitHub (Gate 6) |
| Regression, reports, email, Teams, Sheets, Pages | Automated | `daily-regression.yml` |
| Jira card In Review / Done | Automated from PR events | `jira-pr-status.yml` |
| CI results into the dashboard | Automated hourly while the dashboard runs, or on click | `dashboard/server/ci/auto-sync.ts`, `dashboard/server/ci/import.ts` |

---

## 6. Secrets and variables (names only)

| Name | Kind | Used by |
|---|---|---|
| `SMTP_USER`, `SMTP_PASS` (+ optional `SMTP_HOST`, `SMTP_PORT`, `REPORT_EMAIL_FROM`) | secrets | email step |
| `REPORT_EMAIL_TO` | variable | email step |
| `TEAMS_WEBHOOK_URL` | secret | teams job |
| `GOOGLE_SHEET_ID` / `GOOGLE_SERVICE_ACCOUNT_JSON` | variable / secret | Sheets step |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | secrets | Jira jobs |
| `JIRA_PROJECT`, `JIRA_PASS_STATUS`, `JIRA_FAIL_STATUS` | variables | Jira jobs |

Every workflow sets `permissions: contents: read`; only `publish` adds `pages: write` and `id-token: write`.

---

## 7. Gaps found (facts, not recommendations)

| Finding | File |
|---|---|
| Comments in `_run-playwright.yml` and `quality-gates.yml` say a `setup` project (`tests/auth.setup.ts`) needs Chromium; that project no longer exists (sign-in happens in the `loggedIn` fixture, see `playwright.config.ts`). Installing Chromium for every job is harmless but the reason is outdated. | `_run-playwright.yml`, `quality-gates.yml` |
| `runSmokeSuite.yml` comment says quality-gates "runs the full suite on every push and PR"; it runs only the gates (e2e is manual). | `runSmokeSuite.yml` |
| `runByFeature.yml` offers `auth` and `workspace` only; `workspace` has no test folder and six real folders are missing. | `runByFeature.yml` |
| Quality gates do not run the dashboard's own typecheck/lint/tests (`dashboard/` is excluded from root lint). | `quality-gates.yml`, `.oxlintrc.json` |
| No branch protection rules are stored in the repo (they live in GitHub settings and cannot be verified from here). | — |

Recommendations for these gaps are in [12-architecture-decisions.md](12-architecture-decisions.md).
