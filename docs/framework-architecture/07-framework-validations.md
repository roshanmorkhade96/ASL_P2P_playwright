# 07 — Framework validations and quality checks

Every check listed here was found in the repository. Each row gives the file that implements it. Where a rule exists
only as an instruction to an AI agent (in `.claude/agents/*.md` or `.claude/commands/*.md`) and no code enforces it,
the row says **Partially implemented (agent instruction only)**: the agent is told to do it, but nothing fails if it
does not.

**Status key**

| Status | Meaning |
|---|---|
| Implemented | Code enforces the check; a violation produces an error, a refusal or a prompt |
| Partially implemented | Enforced in some paths only, or only instructed to an agent, or only reported (not blocking) |
| Not implemented | No implementation found |
| Cannot be verified | Depends on something outside the repository (GitHub settings, a person's practice) |

## Where the checks run

```mermaid
flowchart LR
  subgraph Local["On the tester's machine"]
    H1["require-approved-cases.mjs<br/>(Write/Edit hook)"]
    H2["guard-shell-writes.mjs<br/>(Bash/PowerShell hook)"]
    PC[".githooks/pre-commit<br/>typecheck · lint · format · cases:check"]
  end
  subgraph CI["GitHub Actions"]
    QG["quality-gates.yml<br/>same four gates on push / PR"]
  end
  subgraph Run["During a test run"]
    PW["playwright.config.ts<br/>retries · timeouts · trace · screenshot · video"]
    REP["reporters: list/github, html, junit,<br/>traceability-reporter, allure"]
  end
  subgraph Dash["QA Command Center (dashboard/server)"]
    D1["permissions.ts · reviews.ts · changes.ts"]
    D2["quality.ts · review.ts · stages.ts"]
    D3["manual.ts · release.ts · classify.ts"]
  end
  H1 --> PC --> QG --> PW --> REP --> Dash
```

The shared parser behind most case checks is [scripts/case-catalog.mjs](../../scripts/case-catalog.mjs):

```js
export const AUTOMATABLE = new Set(['Approved', 'Automated']);
export const STATUSES = new Set(['Draft', 'Approved', 'Automated', 'Needs-update', 'Deprecated']);
export const ID_PATTERN = /\b([A-Z][A-Z0-9]{1,9}-\d{2,})\b/g;
```

- `AUTOMATABLE`: the only statuses a spec may reference.
- `STATUSES`: the five allowed values of a case's `Status` line.
- `ID_PATTERN`: what counts as a case ID, e.g. `AUTH-01` or `REQN-104`.

`loadCatalog()` reads every `test-cases/**/*.md` file except `README.md`. It reports three problems: a case with no
`Status` line, an unknown status, and the same ID defined twice.

---

## 1. Requirement-level checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Requirement ID format (dashboard) | [requirements/store.ts](../../dashboard/server/requirements/store.ts) (`REQ_ID = /^REQ-\d{4}-\d{3,6}$/`), also in [agent-runs/commands.ts](../../dashboard/server/agent-runs/commands.ts) | Every route and agent run that takes a REQ-ID tests it against the pattern | IDs like `REQ-2026-001` are accepted | HTTP 400 "invalid requirement ID"; an agent run is refused | Implemented |
| Requirement ID format (commands) | [.claude/commands/plan-requirement.md](../../.claude/commands/plan-requirement.md), `write-cases.md`, `automate-requirement.md` | Step 1 of each command: "`$ARGUMENTS` must look like `REQ-2026-001`. Otherwise stop" | The agent stops on a bad ID | Agent reports and stops | Partially implemented (agent instruction only) |
| Uploaded document type and size | [requirements/extract.ts](../../dashboard/server/requirements/extract.ts) | Accepts only .pdf, .docx, .txt and .md. The bytes must match the extension. 10 MB cap; text is extracted without running anything in the file | A valid document is stored | HTTP 415 for a wrong type, 400 for a bad file name | Implemented |
| Duplicate requirement document | [requirements/store.ts](../../dashboard/server/requirements/store.ts) (sha256 lookup in `requirement_version`) | Hashes the uploaded bytes and looks for an existing version with the same hash | A new document gets a new version | HTTP 409 "This document is already REQ-… version N" | Implemented |
| Requirement changed after work started | [requirements/store.ts](../../dashboard/server/requirements/store.ts) | A new version is refused once a later lifecycle stage has started | Changes go through a change request | HTTP 409 "… has started; a changed requirement now needs a change request" | Implemented |
| Requirement snapshot is locked | [.claude/hooks/require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) rule 5 | Any edit to `requirements/REQ-YYYY-NNN.md` makes Claude Code ask the user | Only the dashboard writes snapshots (on analysis approval) | Claude Code asks for confirmation | Implemented (for Claude Code edits; a plain editor is not hooked) |
| Requirement completeness / clarity | [.claude/commands/new-requirement.md](../../.claude/commands/new-requirement.md) ("If it is too vague to test … ask the user to clarify"), plan template section **Missing information** ([lifecycle/files.ts](../../dashboard/server/lifecycle/files.ts) lists it as a plan section) | The planner lists gaps; a person reads them at plan approval | Gaps are visible before cases are written | Nothing blocks automatically | Partially implemented |
| Acceptance criteria present | Planner template ([plan-requirement.md](../../.claude/commands/plan-requirement.md)); example: [test-plans/REQ-2026-001.md](../../test-plans/REQ-2026-001.md) says "No explicit acceptance criteria are stated. They are derived…" | The agent derives ACs and says so | ACs exist in the plan | Not enforced in code | Partially implemented (agent instruction only) |
| Requirement traceability (case → requirement) | `Requirement` field parsed by [case-catalog.mjs](../../scripts/case-catalog.mjs); matrix in [traceability-reporter.mjs](../../scripts/traceability-reporter.mjs) → `reports/traceability.md` | Each case carries `- **Requirement:**`; the reporter groups results by it | requirement → case → test → result table after each run | A case without a requirement shows "—"; nothing fails | Partially implemented (reported, not required) |

## 2. Test planning checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Every requirement rule maps to a scenario | [plan-requirement.md](../../.claude/commands/plan-requirement.md) ("Check the result yourself before writing it: every requirement rule maps to at least one scenario") | The main Claude thread checks the "Requirement ref" column before writing the plan | Full coverage table in the plan | Agent instruction; no code check | Partially implemented (agent instruction only) |
| Positive / negative / boundary / edge scenarios | [playwright-test-planner.md](../../.claude/agents/playwright-test-planner.md) (lines on edge cases, boundary conditions, negative testing), plan template column "positive / negative / boundary / edge" | The planner labels each scenario's type | Mixed scenario types | Not enforced in code | Partially implemented (agent instruction only) |
| Missing information / dependencies listed | Plan sections "Missing information", "Dependencies" (template in plan-requirement.md; parsed by `parsePlan()` in [lifecycle/files.ts](../../dashboard/server/lifecycle/files.ts)) | The dashboard shows the sections to the reviewer | Reviewer sees open questions | Not blocking | Partially implemented |
| Plan must be approved before cases | [write-cases.md](../../.claude/commands/write-cases.md) ("header must say `- **Status:** Approved` … If not, stop"); [agent-runs/commands.ts](../../dashboard/server/agent-runs/commands.ts) `eligibility()` (a run may only start when its stage is next and the approval before it was given) | Command checks the plan header; the dashboard refuses to start `/write-cases` early | Cases are written only from an approved plan | Dashboard: run refused (HTTP 409). CLI: agent stops | Implemented (dashboard), agent instruction (CLI) |
| Approved plan is locked | [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) rule 4; [lifecycle/changes.ts](../../dashboard/server/lifecycle/changes.ts) | Editing a plan whose Status is Approved asks the user; the dashboard changes it only through an approved change request | Approved text stays as approved | Prompt in Claude Code; HTTP 409 in the dashboard | Implemented |
| Plan decision names the version reviewed | [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts) | A decision carries the content hash the reviewer saw; a changed file is refused | The decision applies to exactly what was read | HTTP 409 | Implemented |

## 3. Test case checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Case ID uniqueness | `loadCatalog()` in [case-catalog.mjs](../../scripts/case-catalog.mjs); `duplicateFindings()` in [automation/quality.ts](../../dashboard/server/automation/quality.ts) | Reports "ID is also defined in …" | Each ID defined once | `cases:check` exits 1 (pre-commit and CI fail) | Implemented |
| Case ID format | `HEADING` regex in case-catalog.mjs (`### ABC-01 — Title`) | Only headings in this format are cases | Parsable cases | A badly formatted heading is not seen as a case at all (silently skipped) | Partially implemented |
| Status present and valid | `loadCatalog()` (`STATUSES`) | Missing or unknown Status is a problem | One of the five statuses | `cases:check` exits 1 | Implemented |
| Preconditions, steps, expected results present | Format in [test-cases/README.md](../../test-cases/README.md) (`**Starting point:**`, `**Steps:**`, `**Expected:**`) and test-case-writer agent | Written by convention and by the agent | Every case has the three parts | No parser checks these sections | Partially implemented (convention only) |
| Requirement mapping | `Requirement` field (case-catalog.mjs); `/write-cases` requires `- **Requirement:** $ARGUMENTS` on every case | The dashboard collects a requirement's cases by this field (`ingestCases()` in [lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts)) | Cases appear under their requirement | A case without the field simply is not linked | Partially implemented |
| Duplicate / overlapping scenarios (by meaning) | — | — | — | No similarity check | Not implemented |
| Missing scenarios against the plan | Instruction in write-cases.md ("one or more cases per plan scenario") | Agent maps scenarios to cases | Every scenario has a case | No code compares plan scenarios with cases | Partially implemented (agent instruction only) |
| Only a person approves, retires or deletes a case | [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) rule 2 | Any move into Approved/Automated/Deprecated, or deleting an Approved/Automated case, makes Claude Code ask | Agents cannot approve their own cases | Prompt; refused outright in dashboard-started runs (`dontAsk` mode) | Implemented |
| Approved case text is locked | Same hook (`caseBodies()` compares the case without its Status/Approved/Automated-in lines) | A text change to an Approved/Automated case asks | Changes go through a change request | Prompt | Implemented |
| Status consistency with tests | [check-cases.mjs](../../scripts/check-cases.mjs) | "Automated" without a test = error; "Deprecated" with a test = error; "Approved" with a test = warning; Automated-in pointing to the wrong file = warning | Status matches reality | Exit 1 for errors | Implemented |

## 4. Approval checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Who can approve (role-based) | [auth/permissions.ts](../../dashboard/server/auth/permissions.ts) | Permissions such as `plan.decide`, `case.decide`, `code.review`, `release.approve`. Defaults go to Test Lead; some can be granted to Senior QA, never to Tester (`grantable`). Checked on the server (`requirePermission`) | Only allowed roles decide | HTTP 401 (signed out) / 403 (wrong role) | Implemented |
| Final release and exceptions: Test Lead only | `release.approve`, `release.exception`, `manual.policy` have `grantable: []` | Cannot be delegated | Test Lead decides | 403 | Implemented |
| Sign-in protection | [auth/users.ts](../../dashboard/server/auth/users.ts) | scrypt password hashes; 5 failed sign-ins lock the username for 5 minutes; 12-hour sessions | Accounts protected | HTTP 401 / 429 | Implemented |
| Approval history (append-only) | `review_decision`, `audit_event` tables (migrations 006–014); [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts); plan `## Review history` lines | Each decision is stored with person and time; the audit log is append-only | Full history in Audit & Approvals | — | Implemented |
| Version tracking | `requirement_version`, `plan_version`, `case_version` (via [lifecycle/changes.ts](../../dashboard/server/lifecycle/changes.ts)); content hashes | Every approved change writes a new version; the old one stays readable | Versions are kept | — | Implemented |
| Preventing unauthorised updates to approved artefacts | Hooks (rules 2, 4, 5); change requests; `/write-cases` "Never change the text of an Approved or Automated case" | Locked unless a change request is approved | Approved content stays put | Prompt / HTTP 409 | Implemented |
| Re-approval after a change | [lifecycle/changes.ts](../../dashboard/server/lifecycle/changes.ts) | An approved change request writes a new version that is not approved: a case becomes Needs-update, a plan becomes Draft; the lifecycle goes back to that approval | Changed content is approved again | — | Implemented |
| Lifecycle cannot skip ahead | `advanceStage()` and the `NEXT` table in [lifecycle/stages.ts](../../dashboard/server/lifecycle/stages.ts) | Allowed status moves are listed; finished stages never move again | Stages in order | HTTP 409 | Implemented |
| Agents never approve (dashboard runs) | [agent-runs/manager.ts](../../dashboard/server/agent-runs/manager.ts) (`--permission-mode dontAsk`, per-command allow-list); [agent-runs/proposals.ts](../../dashboard/server/agent-runs/proposals.ts) | Every "ask" from a hook is refused, not answered. Gate decisions become proposals that a person approves | No self-approval | Run ends "Needs a person" | Implemented |
| Branch protection / required reviewers on GitHub | — | Would be set in GitHub settings | — | — | Cannot be verified |

## 5. Automation checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Only approved cases get automated (at write time) | [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) rule 1 | A spec edit is denied unless the file names at least one case ID and every ID is Approved or Automated | Specs only for approved cases | **deny** (the edit does not happen) | Implemented (Claude Code edits) |
| Every test maps to an approved case (at commit / CI time) | [check-cases.mjs](../../scripts/check-cases.mjs) via [.githooks/pre-commit](../../.githooks/pre-commit) and [quality-gates.yml](../../.github/workflows/quality-gates.yml) | Lists real test titles with `playwright test --list --reporter=json --project=chromium`; each title must start with a known case ID whose status is Approved/Automated | "OK: every test maps to an approved case." | Exit 1: commit refused / CI job red. Needs-update = warning only | Implemented |
| TypeScript compilation | `npm run typecheck` (`tsc --noEmit`, [tsconfig.json](../../tsconfig.json)); pre-commit; CI; dashboard quality run | Type errors fail | Clean compile | Commit refused / CI red | Implemented |
| Lint: Playwright rules | [.oxlintrc.json](../../.oxlintrc.json) | `no-wait-for-timeout`, `no-networkidle`, `missing-playwright-await`, `no-page-pause`, `no-focused-test`, `no-element-handle`, `no-force-option`, `prefer-web-first-assertions`, `no-floating-promises`, … all `error`; run with `--deny-warnings` | No banned patterns | Commit refused / CI red | Implemented |
| POM compliance in specs | [lint/pom-rules.mjs](../../lint/pom-rules.mjs) `no-raw-page-in-spec`; `no-restricted-imports` for `@playwright/test` in `tests/**` | Reports `new XxxPage(...)` / `new XxxComponent(...)` and `page.locator / getBy* / $` in specs; specs must import from `@fixtures` | Specs use fixtures and page-object locators | Lint error | Implemented |
| Locator strategy in page objects | `pom/no-css-or-xpath-locator` (pom-rules.mjs) on `src/pages/**` | Any `.locator()`, `$`, `$$`, `$eval` call is an error, so only `getBy*` remains | Role/label/test-id/text locators only | Lint error | Implemented |
| Changing an existing locator needs approval | require-approved-cases.mjs rule 3 | Compares locator lines before/after an edit in `src/pages/**`; removed or changed lines ask | New locators free; changed ones approved | Prompt | Implemented |
| Shell commands that could bypass the hooks | [guard-shell-writes.mjs](../../.claude/hooks/guard-shell-writes.mjs) | Heuristic: a command naming a guarded path and doing something writable (redirect, `sed -i`, `cp/mv/rm`, `git checkout`, `Set-Content`, inline scripts …) asks | Guarded files changed only through Edit/Write | Prompt. The file itself says it is "a heuristic, not a sandbox" | Partially implemented |
| Formatting | `prettier --check .` (`format:check`); `.prettierignore` excludes `*.md`, `test-cases/`, `requirements/` | Unformatted code fails | Consistent formatting | Commit refused / CI red | Implemented |
| Duplicate test titles | `duplicateFindings()` in [automation/quality.ts](../../dashboard/server/automation/quality.ts) | Same title twice in one file is a finding | Unique titles | Quality run fails (dashboard only) | Partially implemented (dashboard quality run only) |
| Framework rules scan | `frameworkFindings()` in quality.ts | Line scan: specs import from `@fixtures`, no raw selectors / `new XxxPage` in specs, no `waitForTimeout` / `networkidle`, titles start with a case ID, no XPath in page objects | Same rules as lint, shown per file | Quality run fails | Implemented (dashboard) |
| Code approval tied to a passing quality run | [automation/review.ts](../../dashboard/server/automation/review.ts) (`passingRunFor()`); quality runs record file hashes and fail if a file changes during the run | "approve" stages the exact reviewed content with `git add`, only if that content passed a quality run | Git index = last approved state | HTTP 409; nothing staged | Implemented |
| Unreviewed code cannot be run from the dashboard | [routes/runs.ts](../../dashboard/server/routes/runs.ts) ("unreviewed code does not run once accounts exist") | Once accounts exist, runs of unreviewed `tests/` or `src/` code are refused | Only reviewed code runs | HTTP 409 | Implemented |
| Duplicate automation of the same case | check-cases.mjs collects all files per ID but does not flag two tests with one ID | — | — | Several tests may share an ID (allowed) | Not implemented (by design) |

Known inconsistency: a comment in [quality-gates.yml](../../.github/workflows/quality-gates.yml) mentions a `setup`
project and `tests/auth.setup.ts`. Neither exists any more: sign-in is done per test by the `loggedIn` fixture. The
comment is stale but harmless.

## 6. Execution checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Browser availability | `npx playwright install --with-deps` in CI workflows; dashboard failure rule `environment` ([failures/classify.ts](../../dashboard/server/failures/classify.ts): "Executable doesn't exist", "Failed to launch") | CI installs browsers; a missing browser is classified afterwards | Browsers present | Test errors; categorised "environment" | Partially implemented (no pre-flight check) |
| Test setup / clean results folder | [src/config/global-setup.ts](../../src/config/global-setup.ts) | Deletes `allure-results/` once per run | Report shows only this run | — | Implemented |
| Environment selection | [src/config/env.ts](../../src/config/env.ts) imported by playwright.config.ts (`TEST_ENV=qa` reads `.env.qa` before `.env`) | Loads env files | Right base URL | Defaults to `https://p2p.dnt.publicvm.com` | Implemented |
| Focused tests blocked in CI | `forbidOnly: CI` in [playwright.config.ts](../../playwright.config.ts); lint `no-focused-test` | `test.only` fails the CI run | No accidental `.only` | Run fails | Implemented |
| Retries | `retries: CI ? 2 : 0` | CI retries a failed test twice | Flaky failures recover | Final status = last attempt | Implemented |
| Timeouts | `timeout: 30_000`, `expect.timeout: 5_000`, `actionTimeout: 10_000`, `navigationTimeout: 15_000`; CI jobs `timeout-minutes` | Bounded waits at every level | No hung runs | Timeout error | Implemented |
| Screenshot capture | `screenshot: 'only-on-failure'` | Saved for failed tests | Evidence for failures | — | Implemented |
| Trace capture | `trace: CI ? 'on-first-retry' : 'retain-on-failure'` | CI records the retry; local keeps failed traces | Debuggable failures | — | Implemented |
| Video capture | `video: CI ? 'on-first-retry' : 'retain-on-failure'` | Same policy as trace | — | — | Implemented |
| Shared-data isolation | Projects in playwright.config.ts: `@creates-data` tests run in Chromium only; `@isolated` tests in `chromium-isolated` (teardown of `chromium`, not parallel) | Tags route tests to projects | Shared demo data not changed in parallel by several browsers | — | Implemented |
| Dashboard run safety | [runs/runner.ts](../../dashboard/server/runs/runner.ts) | Only Approved/Automated cases; fixed argument list; `@creates-data`/`@isolated` excluded unless confirmed; one run at a time | Safe runs | HTTP 409 / 400 | Implemented |
| Failure classification (Allure) | `categories` in playwright.config.ts (assertion failures, timeouts, broken tests) | Allure groups failures by message regex | Categories in the report | — | Implemented |
| Failure classification (dashboard) | [failures/classify.ts](../../dashboard/server/failures/classify.ts) | Ordered regex rules: network, environment, locator, timeout, automation, test-data, assertion; else unknown. "product" is never chosen by a rule. `fingerprint()` groups similar failures into signatures | Failures grouped by likely cause, with the matched evidence | — | Implemented |

## 7. Reporting checks

| Validation | Where Implemented | How It Works | Expected Result | Failure Behaviour | Status |
|---|---|---|---|---|---|
| Passed / failed / skipped / broken counts | [dashboard/server/runs/ingest.ts](../../dashboard/server/runs/ingest.ts), [scripts/run-summary.mjs](../../scripts/run-summary.mjs) | Read `allure-results/*-result.json`; one final result per test and project | Counts per run | — | Implemented |
| Flaky detection | `groupAttempts()` in [runs/allure.ts](../../dashboard/server/runs/allure.ts) ("passing after a failure is flaky"); run-summary.mjs; Teams card "Flaky (passed on retry)"; jira-sync treats flaky as FAIL | Attempts of one test compared | Flaky counted separately | — | Implemented |
| Execution history | Dashboard SQLite `test_run` and results; CI import (`gha:<id>:<attempt>`); Google Sheets "Run history" ([sheets-sync.mjs](../../scripts/sheets-sync.mjs)) | Each run stored | Trend over time | — | Implemented |
| Requirement-level coverage | [traceability-reporter.mjs](../../scripts/traceability-reporter.mjs) → `reports/traceability.md` and `reports/jira-results.json`; dashboard Traceability page; lifecycle note "CI has not run N case(s) yet" ([lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts)) | Groups cases and results by requirement | Requirement → case → test → result | — | Implemented |
| Build-level results | [builds/builds.ts](../../dashboard/server/builds/builds.ts) `assignBuilds()` | Runs attached to the commit/code state they ran on | Results per build | — | Implemented |
| Release readiness | [release/release.ts](../../dashboard/server/release/release.ts), [manual/manual.ts](../../dashboard/server/manual/manual.ts) | Readiness computed from approvals, automation, manual validation and reconciliation; approval accepted only while READY FOR RELEASE and only for that build | A green CI run alone is never an approval | HTTP 409; decision becomes "outdated" on a newer build | Implemented |
| Manual vs. automation reconciliation | manual.ts | A tester's result is compared with the latest automation result: passed vs failed = **mismatch**. Nobody can turn a failure into a pass; an exception only lets release proceed past one result | Disagreements surface | Blocks release until resolved or excepted | Implemented |
| Secrets kept out of reports and errors | [dashboard/server/integrations.ts](../../dashboard/server/integrations.ts) `redact()` | Values of secret-named variables are replaced in every stored or returned error | No tokens in UI or DB | — | Implemented |

---

## Summary

**Enforced in code:**
- Only approved cases can be automated: the hook at write time, then `cases:check` at commit and in CI.
- Agents cannot approve, retire or delete cases, or change approved text.
- POM rules and Playwright anti-patterns are lint errors.
- Every gate runs in both places: TypeScript, lint, format and case mapping in the pre-commit hook and in CI.
- Role-based approvals, append-only history, versions and re-approval after change live in the dashboard.
- Code is staged only after a passing quality run on exactly that content.
- Release is approved only when the server computes READY FOR RELEASE.

**Only instructed to agents (not enforced):**
- Requirement coverage by scenarios.
- Positive, negative and boundary mix.
- Acceptance criteria.
- One case per scenario.
- Preconditions, steps and expected results present.

**Not implemented:**
- Semantic duplicate-case detection.
- A pre-flight browser check.
- A check that a case's `Requirement` field is filled in.
