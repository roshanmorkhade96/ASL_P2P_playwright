# 14 — Architecture diagrams

All diagrams in one place. Each shows only parts that exist in the repository (checked 30 December 2026). The pages
that explain them in words are linked under each diagram.

1. [System context](#1-system-context)
2. [Component view](#2-component-view)
3. [Agentic lifecycle](#3-agentic-lifecycle)
4. [Dashboard requirement lifecycle (14 stages)](#4-dashboard-requirement-lifecycle-14-stages)
5. [Approval gates and their enforcement](#5-approval-gates-and-their-enforcement)
6. [MCP communication sequence](#6-mcp-communication-sequence)
7. [Test execution and reporting flow](#7-test-execution-and-reporting-flow)
8. [CI/CD flow](#8-cicd-flow)
9. [Dashboard data flow](#9-dashboard-data-flow)
10. [Dashboard-started agent run](#10-dashboard-started-agent-run)

---

## 1. System context

Who and what the framework talks to.

```mermaid
flowchart TB
  QA["QA engineer (Claude Code CLI)"]
  TL["Test Lead / Senior QA / Tester (browser)"]
  FW["ASL P2P Playwright framework + agents (this repo)"]
  DB["QA Command Center (dashboard/, local 127.0.0.1:4317)"]
  APP["ASL P2P app (BASE_URL, shared demo data)"]
  GH["GitHub (repo, Actions, Pages)"]
  JIRA["Jira Cloud"]
  OUT["Email (SMTP), Microsoft Teams, Google Sheets"]
  CLAUDE["Claude models (via Claude Code)"]

  QA -- "slash commands, gate answers" --> FW
  FW -- "prompts / tool calls" --> CLAUDE
  FW -- "browser + tests" --> APP
  TL -- "approvals, runs, review" --> DB
  DB -- "reads files, git, allure-results; starts claude -p and playwright test" --> FW
  FW -- "git push, gh pr" --> GH
  GH -- "scheduled + push test runs" --> APP
  GH -- "reports" --> OUT
  GH -- "move card (jira-pr-status.yml)" --> JIRA
  FW -- "jira-fetch / jira-move (REST)" --> JIRA
  DB -- "GET: runs, PRs, artifacts (hourly + Refresh)" --> GH
  DB -- "GET: issues (Refresh)" --> JIRA
```

Explained in [03-high-level-architecture.md](03-high-level-architecture.md).

## 2. Component view

```mermaid
flowchart LR
  subgraph claude[".claude/"]
    CMDS["commands/ (6)"]
    WFD["workflow/gated-automation.md"]
    AGS["agents/ (4)"]
    HK1["hooks/require-approved-cases.mjs"]
    HK2["hooks/guard-shell-writes.mjs"]
    HK3["hooks/agent-events.mjs"]
    SET["settings.json"]
  end
  MCPJ[".mcp.json → Playwright Test MCP server"]
  subgraph src["src/"]
    PAGES["pages/ + components/"]
    FIXT["fixtures/index.ts, runtime-info.ts"]
    DATA["data/, utils/"]
    CONF["config/env, global-setup"]
  end
  TESTS["tests/ (12 specs + seed)"]
  CASES["test-cases/ (catalog)"]
  PLANS["test-plans/"]
  REQS["requirements/"]
  SCR["scripts/ (cases, jira, reports)"]
  PWC["playwright.config.ts"]
  GHA[".github/workflows/ (8)"]
  GITH[".githooks/pre-commit"]
  DASH["dashboard/ (server, web, shared)"]

  SET --> HK1
  SET --> HK2
  SET --> HK3
  CMDS --> WFD --> AGS
  AGS --> MCPJ
  AGS --> CASES
  AGS --> PLANS
  AGS --> TESTS
  AGS --> PAGES
  TESTS --> FIXT --> PAGES
  TESTS --> DATA
  PWC --> CONF
  PWC --> TESTS
  PWC --> SCR
  SCR --> CASES
  GITH --> SCR
  GHA --> PWC
  GHA --> SCR
  HK3 --> DASH
  DASH --> CASES
  DASH --> PLANS
  DASH --> REQS
  DASH --> TESTS
```

## 3. Agentic lifecycle

```mermaid
stateDiagram-v2
  [*] --> Requirement
  Requirement --> Planning: requirements/REQ snapshot
  Planning --> PlanApproved: Test Lead approves (dashboard)
  Planning --> Planning: changes requested
  PlanApproved --> Cases
  Requirement --> Cases: /new-requirement, /agentic-test
  Cases --> CasesApproved: Gate 1 or dashboard
  Cases --> Cases: request changes
  CasesApproved --> AutomationPlan: generator PLAN-ONLY
  AutomationPlan --> Build: Gate 2 or approved plan proposal
  Build --> Checks: typecheck, lint, tests, cases check
  Checks --> Healing: failures
  Healing --> Checks: approved fixes (Gate 4)
  Checks --> Accepted: Gate 3 or Code Changes and Review
  Accepted --> Automated: cases marked Automated (confirmed)
  Automated --> CI: commit, PR, merge (people)
  CI --> Reporting
  Reporting --> Healing: later failure (/heal-tests)
  Reporting --> [*]
```

Explained in [04-agentic-workflow.md](04-agentic-workflow.md).

## 4. Dashboard requirement lifecycle (14 stages)

From `STAGES` in [dashboard/server/lifecycle/stages.ts](../../dashboard/server/lifecycle/stages.ts). Owner kind in brackets.

```mermaid
flowchart LR
  S1["1 Requirement upload (human)"] --> S2["2 Analysis (human)"]
  S2 --> S3["3 Planner execution (agent)"]
  S3 --> S4["4 Plan approval (human)"]
  S4 --> S5["5 Case generation (agent)"]
  S5 --> S6["6 Case approval (human)"]
  S6 --> S7["7 Automation generation (agent)"]
  S7 --> S8["8 Code review (human)"]
  S8 --> S9["9 Quality validation (system)"]
  S9 --> S10["10 Build creation (system)"]
  S10 --> S11["11 CI execution (system)"]
  S11 --> S12["12 Manual validation (human)"]
  S12 --> S13["13 Result reconciliation (system)"]
  S13 --> S14["14 Final release approval (human)"]
```

Allowed status moves for each stage (`NEXT` in the same file); a completed or skipped stage never moves again:

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> running
  pending --> waiting_approval
  pending --> completed
  pending --> skipped
  pending --> blocked
  running --> waiting_approval
  running --> completed
  running --> failed
  running --> blocked
  waiting_approval --> running
  waiting_approval --> completed
  waiting_approval --> failed
  waiting_approval --> blocked
  failed --> running
  failed --> pending
  blocked --> running
  blocked --> pending
  blocked --> waiting_approval
  completed --> [*]
  skipped --> [*]
```

## 5. Approval gates and their enforcement

```mermaid
flowchart TD
  subgraph CLI["CLI flow (gated-automation.md)"]
    G1["Gate 1: approve cases"]
    G2["Gate 2: approve automation plan"]
    G3["Gate 3: accept code diff"]
    G4["Gate 4: approve each fix"]
    G5["Gate 5: open PR (Jira-key runs)"]
    G6["Gate 6: merge after green checks"]
    G1 --> G2 --> G3 --> G4 --> G5 --> G6
  end
  subgraph Enforce["Enforcement"]
    H1["require-approved-cases.mjs: deny spec with unapproved case; ask on Approved/Automated status, locked case text, existing locator change, approved plan, REQ snapshot"]
    H2["guard-shell-writes.mjs: ask on shell writes to guarded paths"]
    PC[".githooks/pre-commit: typecheck, lint, format, cases:check"]
    QG["quality-gates.yml: same checks on push and PR"]
    DP["Dashboard: role permissions, content-hash decisions, append-only audit"]
  end
  G1 -. "status edit" .-> H1
  G2 -. "locator change" .-> H1
  G3 -. "spec write" .-> H1
  G4 -. "fix edit" .-> H1
  G4 -. "shell edits" .-> H2
  G3 --> PC --> QG
  G6 --> QG
```

The dashboard flow replaces the chat questions with decisions in the QA Command Center (DP above); see
[04-agentic-workflow.md](04-agentic-workflow.md#flow-b--dashboard-agent-execution-manager-unattended).

## 6. MCP communication sequence

```mermaid
sequenceDiagram
  participant A as Agent
  participant CC as Claude Code (MCP client)
  participant S as Playwright Test MCP server
  participant TR as Test runner + paused seed test
  participant APP as ASL P2P app
  CC->>S: start (stdio) from .mcp.json
  CC->>S: initialize, tools/list
  S-->>CC: tools + schemas
  A->>CC: planner_setup_page
  CC->>S: tools/call
  S->>TR: run tests/seed.spec.ts, pause
  TR->>APP: sign in as Requester
  S-->>CC: paused
  A->>CC: browser_click (element, ref, intent)
  CC->>S: tools/call
  S->>TR: forward into paused test
  TR->>APP: click
  S-->>CC: new snapshot
  Note over S: handler errors return isError true
```

Explained in [05-mcp-server-architecture.md](05-mcp-server-architecture.md).

## 7. Test execution and reporting flow

From [playwright.config.ts](../../playwright.config.ts).

```mermaid
flowchart LR
  RUN["npx playwright test / dashboard Run tests / CI"] --> GS["global-setup: clear allure-results"]
  GS --> PROJ{"projects"}
  PROJ --> CH["chromium (teardown: chromium-isolated)"]
  PROJ --> FF["firefox (skips @creates-data, @isolated)"]
  PROJ --> WK["webkit (same filter)"]
  PROJ --> MC["mobile-chrome (same filter)"]
  CH --> ISO["chromium-isolated (serial, @isolated only)"]
  CH --> REP["reporters"]
  FF --> REP
  WK --> REP
  MC --> REP
  ISO --> REP
  REP --> L["list / github"]
  REP --> HTML["playwright-report/"]
  REP --> JU["reports/junit.xml"]
  REP --> TRC["reports/traceability.md"]
  REP --> AL["allure-results/"]
  AL --> EN["allure-enrich.mjs (labels from test-cases)"]
  EN --> ALR["Allure report"]
  ALR --> EM["send-report-email.mjs"]
  AL --> TM["notify-teams.mjs"]
  AL --> SH["sheets-sync.mjs"]
  AL --> DI["dashboard RunIngestor → SQLite"]
```

## 8. CI/CD flow

From [.github/workflows/](../../.github/workflows/). The daily run uses Chromium, Firefox and WebKit (not mobile-chrome).

```mermaid
flowchart TD
  PUSH["push / pull request"] --> QG["quality-gates.yml: typecheck, lint, format, cases:check"]
  PR["PR opened or merged into main"] --> JPS["jira-pr-status.yml: card In Review / Done (when JIRA_PROJECT is set)"]
  CRON["03:12 UTC daily"] --> DR["daily-regression.yml"]
  MAIN["push to main"] --> DR
  MAN["manual dispatch"] --> DR
  MAN --> SM["runSmokeSuite.yml"]
  MAN --> BF["runByFeature.yml"]
  MAN --> ST["runspecifictest.yml"]
  MAN --> RC["cron-release-checker.yml"]
  DR --> RP["_run-playwright.yml (reusable runner)"]
  SM --> RP
  BF --> RP
  ST --> RP
  RC --> RP
  RP --> ART["artifacts per browser (allure-results)"]
  ART --> REPJ["report job: merge results, Allure history cache, build report"]
  REPJ --> SHEETS["Google Sheets tracker"]
  REPJ -->|"not on push"| EMAIL["email the Allure report"]
  REPJ -->|"not on push"| PAGES["publish to GitHub Pages"]
  PAGES -->|"not on push"| TEAMS["Teams card with report link"]
  ART -.->|"hourly import (GET)"| DASH["QA Command Center run history"]
```

## 9. Dashboard data flow

```mermaid
flowchart LR
  subgraph Sources
    EV[".dashboard/events/*.jsonl (agent-events hook)"]
    ALR["allure-results/"]
    FILES["test-cases/, test-plans/, requirements/"]
    GIT["git (status, diff, log, index)"]
    GHAPI["GitHub REST (GET)"]
    JAPI["Jira REST (GET)"]
  end
  subgraph Server["dashboard/server (Express + SQLite)"]
    COL["EventCollector"]
    ING["RunIngestor"]
    SYNC["lifecycle sync"]
    CI["CI import (hourly + on request)"]
    RUNR["guarded test runner"]
    AEM["Agent Execution Manager"]
    REV["reviews, proposals, approvals"]
    AUD[("audit_event (append-only)")]
  end
  WEB["React web app (live updates over SSE)"]
  EV --> COL
  ALR --> ING
  FILES --> SYNC
  GIT --> SYNC
  GHAPI --> CI
  JAPI --> SYNC
  RUNR --> ALR
  AEM --> EV
  COL --> WEB
  ING --> WEB
  SYNC --> WEB
  CI --> WEB
  WEB -- "decisions (signed in, permission-checked)" --> REV
  REV -- "Status lines, applied edits" --> FILES
  REV -- "git add reviewed content" --> GIT
  REV --> AUD
```

## 10. Dashboard-started agent run

```mermaid
sequenceDiagram
  actor P as Person (agents.start)
  participant D as Dashboard
  participant C as claude -p (dontAsk, allow-list)
  participant S as Playwright MCP server
  participant F as proposals.json (per run)
  actor R as Reviewer (code.review)
  P->>D: start /automate-requirement REQ (step 1: plan)
  D->>D: check eligibility + permission
  D->>C: spawn (fixed args, --strict-mcp-config)
  C->>S: explore with browse tools
  C->>F: automation_plan proposal
  C-->>D: exit
  D->>F: validate + store proposals
  R->>D: approve plan (content hash)
  P->>D: start step 2 (build)
  D->>C: spawn with approved-plan.md
  C->>C: Write/Edit specs (approval hook checks)
  C->>F: edit + case_status proposals
  R->>D: approve each proposal
  D->>D: apply + audit; Code Changes and Review stages the code
```
