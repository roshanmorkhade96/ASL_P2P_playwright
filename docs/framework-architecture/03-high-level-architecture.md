# 03 — High-level architecture

This page explains how the framework's layers fit together: what each one takes in, what it does, what it produces and
how it talks to its neighbours. Everything here was checked against the repository on 30 December 2026. Labels:

- **Implemented**: the code or configuration exists and is wired in.
- **Partially implemented**: present, but with a stated limit or switched off until configured.
- **Not implemented**: not in the repository.
- **Cannot be verified**: depends on something outside the repository (a secret, a remote setting).

## The architecture in one picture

Only connections that exist in the code are drawn.

```mermaid
flowchart LR
  subgraph People
    TL["Test Lead / Senior QA / Tester"]
  end

  subgraph Inputs["Requirement layer"]
    REQF["requirements/*.md snapshots"]
    JIRA[("Jira Cloud REST API")]
  end

  subgraph Agentic["Agent orchestration (Claude Code)"]
    CMD[".claude/commands/*.md slash commands"]
    WF[".claude/workflow/gated-automation.md gates"]
    AG[".claude/agents/*.md 4 subagents"]
    HOOKS[".claude/hooks/*.mjs approval + event hooks"]
  end

  subgraph MCP["MCP layer"]
    MCPS["Playwright Test MCP server (run-test-mcp-server, from @playwright/test)"]
  end

  subgraph Catalog["Source of truth"]
    PLANS["test-plans/REQ-*.md"]
    CASES["test-cases/**/*.md"]
  end

  subgraph Framework["Playwright + TypeScript framework"]
    SPECS["tests/**/*.spec.ts"]
    FIX["src/fixtures (loggedIn, page fixtures)"]
    POM["src/pages (page objects, components)"]
    DATA["src/data, src/utils"]
    CFG["playwright.config.ts"]
  end

  APP["ASL P2P app (BASE_URL)"]

  subgraph Reports["Reporting"]
    AR["allure-results/ + Allure report"]
    JR["reports/junit.xml, reports/traceability.md"]
    NOTIF["Email, Teams, Google Sheets scripts"]
  end

  subgraph GH["GitHub"]
    ACT["GitHub Actions workflows"]
    PAGES["GitHub Pages (Allure)"]
  end

  subgraph Dash["QA Command Center (dashboard/)"]
    DSRV["Express API + SQLite"]
    DWEB["React web app"]
  end

  JIRA -- "scripts/jira-fetch.mjs" --> REQF
  TL -- "uploads / approves" --> DWEB
  DWEB <--> DSRV
  DSRV -- "writes REQ snapshot on approval" --> REQF
  DSRV -- "starts claude -p (Agent Execution Manager)" --> CMD
  TL -- "types /new-requirement etc." --> CMD
  CMD --> WF --> AG
  AG -- "MCP tool calls (stdio)" --> MCPS
  MCPS -- "drives browser / runs tests" --> APP
  AG -- "Write/Edit (checked by hooks)" --> CASES
  AG --> PLANS
  AG --> SPECS
  AG --> POM
  HOOKS -. "deny / ask" .-> AG
  HOOKS -- ".dashboard/events/*.jsonl" --> DSRV
  SPECS --> FIX --> POM --> APP
  SPECS --> DATA
  CFG --> SPECS
  SPECS -- "reporters" --> AR
  SPECS -- "reporters" --> JR
  CASES -- "labels via allure-enrich / traceability reporter" --> AR
  AR --> NOTIF
  ACT -- "npx playwright test (3 browsers)" --> APP
  ACT --> PAGES
  ACT -- "jira-pr-status.yml" --> JIRA
  DSRV -- "reads allure-results/, git, case files" --> AR
  DSRV -- "GET only: runs, PRs, artifacts" --> ACT
  DSRV -- "GET only: issues" --> JIRA
  DSRV -- "approve = writes Status lines" --> CASES
  DSRV -- "approve = git add" --> SPECS
```

> Key accuracy points: there is **no custom MCP server** in this repository. The MCP server is the one built into
> `@playwright/test` (see [05-mcp-server-architecture.md](05-mcp-server-architecture.md)). Jira is reached through plain
> REST scripts (`scripts/jira-*.mjs`) and the dashboard's own REST client, not through MCP. GitHub is reached through
> the `gh` CLI (gates 5 and 6), GitHub Actions, and the dashboard's read-only REST client.

## Layer by layer

### 1. Requirement management layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | A requirement document (`.md`, `.txt`, `.docx`, `.pdf`), a Jira key, free text, or a requirement uploaded in the dashboard's Requirement Studio. |
| Processing | `/new-requirement` copies or saves the text as a snapshot in `requirements/`. The dashboard records versions and an analysis, and writes `requirements/REQ-YYYY-NNN.md` when the Test Lead approves the analysis. |
| Output | A snapshot file, e.g. [requirements/REQ-2026-001.md](../../requirements/REQ-2026-001.md), [requirements/REQ-01-p2p-manual-test-pack.md](../../requirements/REQ-01-p2p-manual-test-pack.md). |
| Dependencies | [.claude/commands/new-requirement.md](../../.claude/commands/new-requirement.md), [dashboard/server/routes/requirements.ts](../../dashboard/server/routes/requirements.ts), [dashboard/server/lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts) (writes the snapshot on approval). |
| Communication | Files on disk. Agents read the snapshot. |
| Validation | `/plan-requirement` stops if the REQ-ID format is wrong or the snapshot does not exist (analysis not approved). The approval hook asks before any edit to `requirements/REQ-*.md` ([require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs), rule 5). |

### 2. Jira integration layer — Partially implemented

| Aspect | Detail |
| --- | --- |
| Input | A Jira key such as `P2P-12`; `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT` from `.env` or CI secrets. |
| Processing | [scripts/jira-fetch.mjs](../../scripts/jira-fetch.mjs) reads an issue (read-only) and writes a snapshot. [scripts/jira-move.mjs](../../scripts/jira-move.mjs) moves a card. [scripts/jira-sync.mjs](../../scripts/jira-sync.mjs) comments results. [.github/workflows/jira-pr-status.yml](../../.github/workflows/jira-pr-status.yml) moves a card to In Review when a PR opens and to Done when it merges. |
| Output | `requirements/<KEY>-<slug>.md`, card transitions, comments. |
| Dependencies | [scripts/jira-api.mjs](../../scripts/jira-api.mjs) (Basic auth, REST API v2, no npm packages). |
| Communication | HTTPS REST. |
| Validation | `jira-api.mjs` throws on non-2xx with the status and a short body. The PR workflow only runs when the `JIRA_PROJECT` repo variable is set; missing secrets fail the job. |
| Status | The scripts exist; whether the board is connected depends on `JIRA_PROJECT` and repository secrets — **cannot be verified** from the repository. CLAUDE.md says "Jira (not set up yet)". |

### 3. Agent orchestration layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | A slash command typed in Claude Code (`/new-requirement`, `/agentic-test`, `/heal-tests`, `/plan-requirement`, `/write-cases`, `/automate-requirement`) or started by the dashboard. |
| Processing | The **main Claude Code thread** reads the command file and [gated-automation.md](../../.claude/workflow/gated-automation.md), launches subagents, and stops at each approval gate. Subagents cannot ask the user anything, so they only return drafts and proposals. |
| Output | Draft cases, plans, code, and proposals; approval questions to the user. |
| Dependencies | [.claude/commands/](../../.claude/commands/), [.claude/agents/](../../.claude/agents/), [.claude/settings.json](../../.claude/settings.json). |
| Communication | Claude Code's Agent tool (subagent call and return message); files on disk. Agents do **not** talk to each other directly. |
| Validation | Hooks (layer 8) and the gate procedure. |

### 4. MCP server layer — Implemented (third-party)

| Aspect | Detail |
| --- | --- |
| Input | MCP `tools/call` requests from Claude Code. |
| Processing | Playwright's test MCP server runs the seed test, keeps it paused, and forwards browser tool calls into that paused test; it can also list, run and debug tests. |
| Output | Accessibility snapshots, console/network data, test output, generated test files. |
| Dependencies | [.mcp.json](../../.mcp.json) → `node node_modules/@playwright/test/cli.js run-test-mcp-server`; [playwright.config.ts](../../playwright.config.ts); [tests/seed.spec.ts](../../tests/seed.spec.ts). |
| Communication | MCP over stdio. |
| Validation | Zod schemas on every tool's input; tool errors come back as `isError: true`. Details in [05](05-mcp-server-architecture.md). |

### 5. AI agents — Implemented

Four subagents: `test-case-writer`, `playwright-test-planner`, `playwright-test-generator`, `playwright-test-healer`. Each has a fixed tool list in its frontmatter. Full detail in [04-agentic-workflow.md](04-agentic-workflow.md).

### 6. Test planning layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | An approved requirement snapshot plus reviewer notes from the plan's `## Review history`. |
| Processing | `/plan-requirement` runs the planner in REQUIREMENT PLAN mode; the planner returns Markdown and writes nothing; the main thread writes the file in a fixed template. |
| Output | `test-plans/<REQ-ID>.md`, `Status: Draft`. |
| Validation | Main thread checks: every rule maps to a scenario, unknowns go to *Missing information*/*Ambiguities*, critical flows marked, no code. These checks are **instructions to the model**, not code. The dashboard parses the plan headings ([dashboard/server/lifecycle/files.ts](../../dashboard/server/lifecycle/files.ts)). |

### 7. Test case generation layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | Requirement snapshot, and for `/write-cases` the approved plan. |
| Processing | `test-case-writer` reads [test-cases/README.md](../../test-cases/README.md) and existing cases, explores the live app through MCP, and writes cases. |
| Output | Cases in `test-cases/<area>/<feature>.md` with `Status: Draft` or `Needs-update`. |
| Validation | The approval hook asks before any move into Approved/Automated and before any text change in an Approved/Automated case. `npm run cases:check` ([scripts/check-cases.mjs](../../scripts/check-cases.mjs)) checks the catalog and test mapping. |

### 8. Human approval layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | Agent drafts and proposals. |
| Processing | CLI: `AskUserQuestion` at Gates 1–6. Dashboard: signed-in people approve plans, cases, automation plans, proposals and code; the dashboard writes the `Status`/`Approved` lines or runs `git add`. |
| Output | Approved files; the git index as the "last approved" state; append-only review and audit rows in SQLite. |
| Enforcement | [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) (deny/ask on Write/Edit), [guard-shell-writes.mjs](../../.claude/hooks/guard-shell-writes.mjs) (ask on shell writes to guarded paths), dashboard permissions ([dashboard/server/auth/permissions.ts](../../dashboard/server/auth/permissions.ts)), [.githooks/pre-commit](../../.githooks/pre-commit), [quality-gates.yml](../../.github/workflows/quality-gates.yml). |

### 9. Playwright automation layer — Implemented

| Aspect | Detail |
| --- | --- |
| Input | Approved cases and an approved automation plan. |
| Processing | Specs in `tests/` import `test`/`expect` from `@fixtures`; each title starts with a case ID. |
| Output | 12 spec files in 7 feature folders plus `tests/seed.spec.ts`. |
| Validation | `npm run typecheck`, `npm run lint` (oxlint with type-aware rules), `npm run format:check`, `npm run cases:check`. |

### 10. POM layer — Implemented

[src/pages/](../../src/pages/) holds `BasePage`, `LoginPage`, `RegisterPage`, `RequisitionPage`, `SupplierPortalPage`, `WorkspacePage`, and components (`AppShellComponent`, `DetailList`, `OutOfOfficeDialog`, `RequisitionFormComponent`). Locators are `readonly Locator` properties built in constructors. Fixtures in [src/fixtures/index.ts](../../src/fixtures/index.ts) create them. See [06](06-playwright-typescript-framework.md).

### 11. Browser execution layer — Implemented

[playwright.config.ts](../../playwright.config.ts): projects `chromium`, `chromium-isolated` (teardown of chromium, serial), `firefox`, `webkit`, `mobile-chrome`. Tests tagged `@creates-data`/`@isolated` run in Chromium only. Retries 2 on CI, 0 locally; trace/video on first retry in CI, retain-on-failure locally; screenshots only on failure.

### 12. Reporting layer — Implemented

Reporters in `playwright.config.ts`: list/github, HTML, JUnit (`reports/junit.xml`), the custom [traceability reporter](../../scripts/traceability-reporter.mjs) (`reports/traceability.md`), and Allure (`allure-results/`). [scripts/allure-enrich.mjs](../../scripts/allure-enrich.mjs) adds labels from the case files. Email ([send-report-email.mjs](../../scripts/send-report-email.mjs)), Teams ([notify-teams.mjs](../../scripts/notify-teams.mjs)) and Google Sheets ([sheets-sync.mjs](../../scripts/sheets-sync.mjs)) skip quietly when not configured.

### 13. GitHub integration — Implemented

- Gate 5/6 in the CLI flow use `gh pr create`, `gh pr checks --watch`, `gh pr merge`.
- Workflows in [.github/workflows/](../../.github/workflows/) all run tests through the reusable `_run-playwright.yml`.
- The dashboard reads PRs, workflow runs and artifacts with `GITHUB_TOKEN` (GET only), and imports CI results every hour ([dashboard/server/ci/](../../dashboard/server/ci/)).

### 14. CI/CD pipeline — Implemented

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `quality-gates.yml` | push / PR (e2e job manual only) | typecheck, lint, format, cases:check |
| `daily-regression.yml` | 03:12 UTC daily, push to main, manual | all tests on Chromium, Firefox, WebKit → Allure → email, Pages, Teams (not on push), Sheets |
| `runSmokeSuite.yml`, `runByFeature.yml`, `runspecifictest.yml` | manual | subsets through `_run-playwright.yml` |
| `cron-release-checker.yml` | manual (schedule commented out) | full regression on every browser before a release |
| `jira-pr-status.yml` | PR opened/merged into main | moves the Jira card |

### 15. QA Command Center dashboard — Implemented

| Aspect | Detail |
| --- | --- |
| Input | Agent event spool (`.dashboard/events/*.jsonl` from [agent-events.mjs](../../.claude/hooks/agent-events.mjs)), `allure-results/`, git, case/plan files, GitHub and Jira (on Refresh or the hourly CI import), people's decisions. |
| Processing | Express server ([dashboard/server/app.ts](../../dashboard/server/app.ts)) with SQLite migrations `001`–`016`; collectors, ingestors, lifecycle sync, Agent Execution Manager. |
| Output | React pages; writes only: case/plan `Status` lines, REQ snapshots, approved proposal edits, `git add` of reviewed code, its own database. |
| Communication | HTTP JSON API + Server-Sent Events for live updates; files; child processes (`claude -p`, `playwright test`). |
| Validation | Server-side permission checks per role, same-origin JSON only for writes, content-hash on every decision, append-only audit. See [10-dashboard-architecture.md](10-dashboard-architecture.md). |

## How the layers hand work to each other

```mermaid
flowchart TD
  R["Requirement snapshot"] -->|"planner (REQUIREMENT PLAN mode)"| P["test-plans/REQ.md Draft"]
  P -->|"Test Lead approves in dashboard"| PA["Plan Approved"]
  PA -->|"/write-cases → test-case-writer"| C["Cases Draft"]
  R -->|"/new-requirement → test-case-writer"| C
  C -->|"Gate 1 (CLI) or dashboard approval"| CA["Cases Approved"]
  CA -->|"generator PLAN-ONLY"| AP["Automation plan"]
  AP -->|"Gate 2 approval"| B["generator BUILD: specs + page objects"]
  B -->|"typecheck, lint, tests, cases:check"| G3["Gate 3 / Code Changes & Review"]
  G3 -->|"failures"| H["healer proposes fixes (Gate 4)"]
  H --> G3
  G3 -->|"accepted: git add"| AU["Cases Automated"]
  AU -->|"commit / PR (Gate 5, 6)"| CI["GitHub Actions"]
  CI --> REP["Allure, email, Teams, Sheets"]
  CI -->|"hourly import"| D["Dashboard run history"]
```

## Known gaps at this level

| Gap | Effect |
| --- | --- |
| No custom MCP server, no MCP for Jira/GitHub | Fine by design, but interview answers must not claim a bespoke MCP server. |
| Agent-to-agent communication is only through the main thread and files | There is no message bus; parallelism is limited to independent spec files. |
| Planning-quality checks are model instructions, not code | A plan with a missing rule is caught only by the Test Lead's review. |
| Jira board connection | Depends on repo variables/secrets that cannot be verified here. |
