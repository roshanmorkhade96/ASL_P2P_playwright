# 08 — Requirement to release: one real requirement, end to end

This document follows a real requirement through the framework: **REQ-2026-001 — "Requirment-2" (M1 Spend request and
business case)**. Its title is spelled that way in the repository.

- Requirement snapshot: [requirements/REQ-2026-001.md](../../requirements/REQ-2026-001.md)
- Test plan: [test-plans/REQ-2026-001.md](../../test-plans/REQ-2026-001.md)
- Test cases: [test-cases/spend-request/](../../test-cases/spend-request/), 7 files and 51 cases

Most of the suite's other cases come from an earlier requirement source,
[requirements/REQ-01-p2p-manual-test-pack.md](../../requirements/REQ-01-p2p-manual-test-pack.md), and its open
questions file [REQ-01-open-questions.md](../../requirements/REQ-01-open-questions.md). Those cases were written
through the original command-line workflow (`/new-requirement`, `/agentic-test`), not through the dashboard. All 33
cases that are Automated today belong to that older route.

## Where REQ-2026-001 actually is

These are the dashboard's lifecycle stages for the requirement, read from the running dashboard
(`GET /api/requirements/REQ-2026-001`) on 30 December 2026:

| # | Stage | Owner | Status | Evidence |
|---|---|---|---|---|
| 1 | Requirement upload | Test Lead | **completed** 24 Dec | Version 1, `pasted-text.txt`, sha256 `6de3ec24…` |
| 2 | Requirement analysis | Test Lead | **completed** 24 Dec | "Version 1 approved for planning"; snapshot file written |
| 3 | Planner execution | playwright-test-planner | **completed** 24 Dec | `test-plans/REQ-2026-001.md` written |
| 4 | Test plan approval | Test Lead | **completed** 24 Dec | Plan `Status: Approved`; review history "approved plan version 1" |
| 5 | Test case generation | test-case-writer | **completed** 24 Dec | "51 case(s) name REQ-2026-001" |
| 6 | Test case approval | Test Lead | **waiting_approval** | "51 of 51 case(s) to review": every case is `Draft` |
| 7–14 | Automation → code review → quality → build → CI → manual validation → reconciliation → release | various | **pending** | No spec in `tests/` names these case IDs |

So stages 1–6 below describe what really happened. Stages 7–15 are described **from the code path only**, as they
would run once the cases are approved. The plan itself notes a product gap: the live app (release 0.1.3) has no tier
display, no contract-length field and no total-commitment calculation, so many of these cases cannot be automated
until the product is built.

```mermaid
flowchart LR
  A[Upload<br/>done] --> B[Analysis approved<br/>done] --> C[Plan written<br/>done] --> D[Plan approved<br/>done] --> E[51 Draft cases<br/>done]
  E --> F{{Case approval<br/>WAITING}}
  F -.-> G[Automation] -.-> H[Code review] -.-> I[Quality run] -.-> J[Build] -.-> K[CI] -.-> L[Manual validation] -.-> M[Release decision]
  classDef done fill:#d1fae5,stroke:#047857;
  classDef wait fill:#fef3c7,stroke:#b45309;
  class A,B,C,D,E done;
  class F wait;
```

---

## The 15 stages

### 1. How the requirement enters the framework (done)

The Test Lead adds it in **Requirement Studio**. The route calls `createRequirement()` in
[dashboard/server/requirements/store.ts](../../dashboard/server/requirements/store.ts):

- The `requirement.create` permission is checked first ([auth/permissions.ts](../../dashboard/server/auth/permissions.ts)).
- The text came in as pasted text (`source_kind = text`). For uploads, `checkFileName()` and text extraction live in
  [requirements/extract.ts](../../dashboard/server/requirements/extract.ts): .pdf, .docx, .txt or .md, at most 10 MB.
- The bytes are hashed with sha256. A document already stored is refused with 409.
- The function creates the `requirement` and `requirement_version` rows and the 14 lifecycle stages
  ([lifecycle/stages.ts](../../dashboard/server/lifecycle/stages.ts) `STAGES`), and writes an audit event.

**Analysis approval.** `approveAnalysis()` in [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts)
writes the snapshot file `requirements/REQ-2026-001.md` with `snapshotText()` and `writeAtomic()` from
[lifecycle/files.ts](../../dashboard/server/lifecycle/files.ts). The file holds the exact reviewed text, "Analysis
approved: Roshan Morkhade, 2026-12-24" and a "Clarifications" section (here "None."). From then on the
`require-approved-cases.mjs` hook asks before anyone edits that file in Claude Code.

### 2. How Jira information is retrieved (not used for this requirement)

The snapshot says `Jira: —`, so no Jira issue was read. There are two code paths for when a Jira key is given:

- **Dashboard:** `createRequirement()` can take the text from Jira through `deps.jiraText`, which calls
  `fetchIssueText()` (`/api/requirements` route, [routes/requirements.ts](../../dashboard/server/routes/requirements.ts)).
  If Jira is not configured, the request fails with 409 "Jira is not available".
- **Command line:** `/new-requirement P2P-12` runs [scripts/jira-fetch.mjs](../../scripts/jira-fetch.mjs). It writes
  `requirements/<KEY>-<slug>.md` with the date and the Jira URL. The Atlassian MCP tools are only a fallback when
  `JIRA_*` is missing ([new-requirement.md](../../.claude/commands/new-requirement.md)).

### 3. How the planner agent analyses it (done)

The command is `/plan-requirement REQ-2026-001` ([.claude/commands/plan-requirement.md](../../.claude/commands/plan-requirement.md)).

1. It checks the ID format and reads `requirements/REQ-2026-001.md`. If the file is missing, it stops, because the
   analysis is not approved yet.
2. It launches the `playwright-test-planner` agent in **REQUIREMENT PLAN mode**
   ([.claude/agents/playwright-test-planner.md](../../.claude/agents/playwright-test-planner.md)). The agent may
   explore the live app through the Playwright MCP server (`.mcp.json` → `playwright-test`) to confirm screens and
   labels. It returns Markdown and writes no files.
3. The main thread checks that every requirement rule maps to at least one scenario, then writes the plan with
   `Status: Draft`.

When started from the dashboard instead, the Agent Execution Manager
([agent-runs/manager.ts](../../dashboard/server/agent-runs/manager.ts)) runs Claude Code in the background with
`--permission-mode dontAsk`, a per-command tool allow-list and `--strict-mcp-config`.

### 4. How the test plan is generated (done)

[test-plans/REQ-2026-001.md](../../test-plans/REQ-2026-001.md) shows the result:

- **Analysis:** bullets labelled R1–R8, functional requirements FR1–FR8, business rules BR1–BR8. There were no stated
  acceptance criteria, so AC1–AC8 were derived and the plan says so.
- **Features and components, Scenarios** (S-01 …, typed positive / negative / boundary / edge, each with its
  requirement reference), **Test data** and **Test strategy**.
- **Review history:** "2026-12-24 — Roshan Morkhade approved plan version 1".

The dashboard reads the plan with `ingestPlan()` → `parsePlan()` ([lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts),
[lifecycle/files.ts](../../dashboard/server/lifecycle/files.ts)), and the planning stage moves to completed.
`decidePlan()` in [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts) recorded the approval. The
decision carries the content hash of the plan the Test Lead read: if the file had changed, it would be refused with
409. Only the `Status` / `Approved` lines and the review-history line are written into the file.

### 5. How test cases are created (done)

The command is `/write-cases REQ-2026-001` ([.claude/commands/write-cases.md](../../.claude/commands/write-cases.md)).

- It refuses to run unless the plan header says `- **Status:** Approved`.
- The `test-case-writer` agent ([.claude/agents/test-case-writer.md](../../.claude/agents/test-case-writer.md))
  writes cases with `- **Requirement:** REQ-2026-001`, a Criticality line, and status `Draft`.

The result is 51 cases in 7 files:

| File | Prefix | Cases |
|---|---|---|
| intentions.md | SRF | 8 |
| tiering.md | TIR | 14 |
| budget-check.md | BGC | 3 |
| contract-coverage.md | CFW | 4 |
| commercial-case.md | CMC | 7 |
| it-security.md | ITS | 8 |
| ordering-gate.md | OGT | 7 |

Each case follows [test-cases/README.md](../../test-cases/README.md): a heading `### TIR-01 — Title`, then Status,
Priority, Criticality, Requirement, Automated in and Approved, then **Starting point / Steps / Expected**. Even if the
agent had tried to write `Approved`, the hook would have stopped it.

`ingestCases()` in [lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts) links the cases to the requirement
through their `Requirement` field, which is where "51 case(s) name REQ-2026-001" comes from.

### 6. How human review and approval work (current stage)

In Requirement Studio a Test Lead (or a Senior QA granted `case.decide`) reviews each case. Each choice calls
`decideCases()` in [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts):

- **approve:** sets `Status: Approved` and `Approved: <name>, <date>` in the case file with `setCaseFields()`.
- **reject** or **request changes:** a note goes into the plan's `## Review history`. `/write-cases` reads it next
  time and rewrites the case as `Needs-update`.
- The decision, the stage move and the audit event are stored in one transaction. If writing the file fails, the
  transaction is rolled back.

Once a case is approved, its text is locked. A later change needs a change request (`requestChange()` /
`decideChange()` in [lifecycle/changes.ts](../../dashboard/server/lifecycle/changes.ts)), which writes a new,
unapproved version.

### 7. How the automation agent generates Playwright scripts (code path)

The command is `/automate-requirement REQ-2026-001` ([.claude/commands/automate-requirement.md](../../.claude/commands/automate-requirement.md))
and [.claude/workflow/gated-automation.md](../../.claude/workflow/gated-automation.md):

1. Only cases with `Status: Approved` are automated. Draft and Needs-update cases are listed and skipped. If none
   are approved, the command stops, which is the situation today.
2. **Gate 2:** `playwright-test-generator` in PLAN-ONLY mode proposes which specs and page-object changes to make.
   From the dashboard, this plan is written as an `automation_plan` proposal
   ([agent-runs/proposals.ts](../../dashboard/server/agent-runs/proposals.ts)). A person approves it, and only then
   does the "build" phase start.
3. **Build:** the generator writes `tests/<feature>/*.spec.ts`. Each test title starts with its case ID, e.g.
   `'TIR-01 tier is calculated automatically'`. The hook denies a spec that names a case that is not
   Approved/Automated.

### 8. How POM classes are reused or created (code path)

- The generator must reuse the page objects in [src/pages/](../../src/pages/) (`LoginPage`, `WorkspacePage`,
  `RequisitionPage`, `SupplierPortalPage`, …) and their components (`RequisitionFormComponent`, `AppShellComponent`, …).
  The spend-request form is the requisition form, so `RequisitionPage` / `RequisitionFormComponent` would be the
  starting point.
- New locators are added as `readonly Locator` properties built in the constructor.
- A new page object needs a fixture in [src/fixtures/index.ts](../../src/fixtures/index.ts).
- Changing an **existing** locator makes Claude Code ask (hook rule 3). From the dashboard it becomes an `edit`
  proposal that a person approves.

### 9. How automation is validated (code path)

1. Gate 3 in the workflow: typecheck, run the affected specs, and `npm run cases:check`.
2. In the dashboard, **Code Changes & Review** starts a quality run, the `QualityRunner` in
   [automation/quality.ts](../../dashboard/server/automation/quality.ts). It runs six checks: typecheck, lint,
   discovery, mapping, duplicates and framework. Each run records the content hash of every changed file.
3. The reviewer approves each file with `decideFiles()` in [automation/review.ts](../../dashboard/server/automation/review.ts).
   Approval works only if that exact content passed a quality run (`passingRunFor()` in
   [automation/changeset.ts](../../dashboard/server/automation/changeset.ts)). It then stages that content with
   `git add` (`stageReviewed()` in [repo/git-index.ts](../../dashboard/server/repo/git-index.ts)). Nothing is committed.
4. The case is marked Automated through a `case_status` proposal that a person approves.

### 10. How tests are executed (code path)

- **Locally:** `npx playwright test` with [playwright.config.ts](../../playwright.config.ts). Tests that change shared
  data (`@creates-data`) run in Chromium only; `@isolated` tests run in `chromium-isolated`, which is the teardown of
  `chromium`.
- **From the dashboard:** Suite Control Center / Test Execution Center call the guarded runner
  ([runs/runner.ts](../../dashboard/server/runs/runner.ts)) with a fixed argument list, only for Approved/Automated
  cases. Once accounts exist, `routes/runs.ts` refuses to run unreviewed code.
- **In CI:** [daily-regression.yml](../../.github/workflows/daily-regression.yml) every morning (03:12 UTC = 08:42 IST)
  on Chromium, Firefox and WebKit.

### 11. How results are collected (code path)

- The `allure-playwright` reporter writes `allure-results/*-result.json`. [global-setup.ts](../../src/config/global-setup.ts)
  clears the folder at the start of a run.
- The `runtime-info` worker fixture ([src/fixtures/runtime-info.ts](../../src/fixtures/runtime-info.ts)) writes
  `qa-runtime.*.json`: browser, versions and the app release.
- The dashboard's `RunIngestor` ([runs/ingest.ts](../../dashboard/server/runs/ingest.ts), `writeRun()`) snapshots the
  results after each local run. `groupAttempts()` in [runs/allure.ts](../../dashboard/server/runs/allure.ts) works out
  the final result per test and project, and marks a test flaky when it passed after failing.
- CI results are imported from the GitHub artifacts by `importCiRuns()` in [ci/import.ts](../../dashboard/server/ci/import.ts),
  on request and every hour.

For scale, a daily regression produces 66 results. That is 36 in Chromium (34 plus 2 isolated, including the seed
test), 15 in Firefox and 15 in WebKit, from 36 distinct tests covering 33 case IDs. REQ-2026-001 adds nothing to
this yet.

### 12. How reports are generated (code path)

From the same run:

| Report | Produced by |
|---|---|
| HTML | Playwright's `html` reporter |
| JUnit XML | `reports/junit.xml` |
| Traceability matrix (requirement → case → test → result per browser) | [scripts/traceability-reporter.mjs](../../scripts/traceability-reporter.mjs) → `reports/traceability.md` and `reports/jira-results.json`. REQ-2026-001 would get its own rows once its cases are Approved (Draft cases are left out of the per-requirement results) |
| Allure | `npm run allure:generate`, with labels from the case files via [scripts/allure-enrich.mjs](../../scripts/allure-enrich.mjs) |
| Teams card | [scripts/notify-teams.mjs](../../scripts/notify-teams.mjs) |
| Google Sheets | [scripts/sheets-sync.mjs](../../scripts/sheets-sync.mjs) |
| Email | [scripts/send-report-email.mjs](../../scripts/send-report-email.mjs) |

### 13. How GitHub changes are tracked (code path)

- Approved code sits in the git index. A person commits it, and the requirement's **Build** stage waits for that
  commit.
- `assignBuilds()` in [builds/builds.ts](../../dashboard/server/builds/builds.ts) links each run to the commit and
  code state it ran on.
- GitHub Activity (`syncGitHub()` in [external/github.ts](../../dashboard/server/external/github.ts)) reads pull
  requests, reviews and Actions runs, read-only.
- For a Jira-key run, Gates 5 and 6 of the workflow open and merge the PR.
  [jira-pr-status.yml](../../.github/workflows/jira-pr-status.yml) moves the card to In Review, then Done.

### 14. How CI/CD execution works (code path)

- A push to `main` runs [quality-gates.yml](../../.github/workflows/quality-gates.yml): typecheck, lint, format and
  cases:check.
- The push also triggers [daily-regression.yml](../../.github/workflows/daily-regression.yml), which calls the
  reusable [_run-playwright.yml](../../.github/workflows/_run-playwright.yml) once per browser and uploads
  `daily-<browser>` artifacts. The scheduled and manual runs also publish Allure to Pages, send email, post to Teams
  and update Sheets. Pushes don't notify.
- The dashboard's lifecycle moves **CI execution** forward once the requirement's case IDs show up in imported CI
  results. Until then it notes "CI has not run N case(s) yet" ([lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts)).

### 15. How the dashboard reflects the results (partly real, partly code path)

- **Today**, Requirement Studio shows REQ-2026-001 at stage 6/14, "51 of 51 case(s) to review".
- **Later:**
  - Manual Validation samples the Critical cases (`createSample()` / `submitResult()` in
    [manual/manual.ts](../../dashboard/server/manual/manual.ts)) and reconciles them with automation results. A
    disagreement is a **mismatch**.
  - `releaseInfo()` / `decide()` in [release/release.ts](../../dashboard/server/release/release.ts) compute readiness.
  - The Test Lead's approval is accepted only while the server computes READY FOR RELEASE, and only for that build.

## Sequence (actual stages solid, future dashed)

```mermaid
sequenceDiagram
  actor TL as Test Lead
  participant DS as Dashboard server
  participant FS as Repo files
  participant CC as Claude Code (agents)
  participant MCP as Playwright MCP
  participant CI as GitHub Actions
  TL->>DS: Add requirement (pasted text)
  DS->>DS: createRequirement() · sha256 · 14 stages
  TL->>DS: Approve analysis
  DS->>FS: requirements/REQ-2026-001.md
  CC->>FS: read snapshot (/plan-requirement)
  CC->>MCP: explore live app (planner)
  CC->>FS: test-plans/REQ-2026-001.md (Draft)
  TL->>DS: Approve plan (content hash)
  DS->>FS: Status Approved + review history
  CC->>FS: 51 Draft cases (/write-cases)
  Note over TL,DS: ▶ current: case approval
  TL-->>DS: Approve cases
  CC-->>FS: specs + page objects (/automate-requirement)
  TL-->>DS: Quality run → approve files → git add
  TL-->>FS: commit / push
  CI-->>DS: hourly import of results
  TL-->>DS: Manual validation · release decision
```
