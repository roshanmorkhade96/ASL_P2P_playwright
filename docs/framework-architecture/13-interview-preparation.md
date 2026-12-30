# 13 · Interview and stakeholder preparation

Every answer below matches what is actually in this repository. Where something is **not** built, the answer says so
and explains how to talk about it honestly. Numbers are as of 29 December 2026.

**Key facts to remember**

| Fact | Value |
|---|---|
| App under test | ASL Procure-to-Payment (Next.js), password-less role sign-in |
| Stack | Playwright 1.65 + TypeScript, POM, Allure, oxlint + Prettier |
| Cases | 267 plain-English cases: 33 Automated, 2 Approved, 231 Draft, 1 Needs-update |
| Tests | 12 spec files; 36 distinct tests (35 + the seed test) covering 33 case IDs |
| Daily CI | 66 results per run: 36 Chromium (34 + 2 isolated, incl. seed) + 15 Firefox + 15 WebKit. `@creates-data` / `@isolated` tests run in Chromium only |
| Agents | 4: test-case-writer, playwright-test-planner, playwright-test-generator, playwright-test-healer |
| MCP | Playwright's built-in test MCP server (`run-test-mcp-server`), configured in `.mcp.json` |
| Gates | 6: cases, plan, code diff, fixes, open PR, merge |
| Enforcement | Claude Code hooks, pre-commit hook, Quality gates workflow, dashboard role checks |
| Dashboard | Local React + Express + SQLite app; 14-stage requirement lifecycle; append-only decisions |

---

## A. The 2-minute explanation

> I built a Playwright and TypeScript framework for a procure-to-payment web app, using the Page Object Model. What
> makes it different is the workflow around it. Requirements become **plain-English test cases** first, and those
> cases are the source of truth: each has an ID, priority and status. AI agents in Claude Code help at each step — one
> writes draft cases, Playwright's planner explores the live app and writes an automation plan, the generator writes
> specs and page objects, and the healer diagnoses failures. They drive the browser through **Playwright's test MCP
> server**.
>
> The key design rule is that **AI drafts, people decide**. There are six approval gates, and they are enforced in
> code: a hook refuses to write a spec unless every case it names is Approved, asks a person before any case becomes
> Approved, and asks before an existing locator changes. The same checks run in a pre-commit hook and in GitHub
> Actions for every contributor.
>
> CI runs the full suite every morning on Chromium, Firefox and WebKit — 66 results a run — and publishes Allure,
> email, Teams and a Google Sheet. And I built a local **QA Command Center** dashboard where a Test Lead approves plans
> and cases, reviews generated code, runs manual checks on critical flows and makes the release decision, all with an
> audit trail.

---

## B. The 5-minute explanation (technical)

1. **Framework layers.** `tests/` (specs by feature) → `src/fixtures/index.ts` (typed fixtures: one per page object,
   plus `loggedIn` / `supplierLoggedIn` which sign in through the form because the app keeps the role in
   `sessionStorage`) → `src/pages/` (page objects extending `BasePage`, locators as `readonly Locator` built in the
   constructor) → `src/flows/p2pFlows.ts` (multi-role journeys) → `src/data/` and `src/utils/`.
2. **Rules as code.** Specs import `test`/`expect` only from `@fixtures`; custom lint rules forbid raw `page` usage in
   specs and CSS/XPath in page objects; `waitForTimeout` and `networkidle` are lint errors; type-aware rules catch
   missing `await`s. `npm run cases:check` fails if a test title's case ID is not Approved/Automated.
3. **Configuration.** `playwright.config.ts`: fully parallel, retries 2 and 2 workers on CI, traces and video on the
   first retry in CI and kept on failure locally, five projects. Tests that change shared data (`@creates-data`) run in
   Chromium only; tests touching global state (`@isolated`) run in a serial teardown project. That is why a daily run
   has 36 Chromium results but 15 each in Firefox and WebKit.
4. **Agents and MCP.** `.mcp.json` starts `playwright run-test-mcp-server`. Each agent's front-matter lists exactly the
   MCP tools it may use: the planner has browser tools plus `planner_save_plan`; the generator has browser tools plus
   `generator_write_test`; the healer has `test_run`, `test_debug`, `browser_generate_locator` and **no write tools**.
5. **Gates.** `.claude/workflow/gated-automation.md` defines Gates 1–6. `.claude/hooks/require-approved-cases.mjs`
   enforces them on every Write/Edit; `guard-shell-writes.mjs` asks before shell commands that could change guarded
   paths. The git index is the approved state.
6. **CI.** One reusable workflow (`_run-playwright.yml`) used by daily regression, smoke, by-feature, specific-test and
   release checker. Quality gates run typecheck, lint, format and cases:check on every PR.
7. **Dashboard.** Express + SQLite + React. It ingests agent events from an async hook, snapshots `allure-results/`,
   imports CI artifacts hourly, tracks a 14-stage lifecycle per requirement, and records approvals append-only with SQL
   triggers.

---

## C. The 10-minute walkthrough (end to end)

Use [08-requirement-to-release-flow.md](08-requirement-to-release-flow.md) for the detailed trace. Outline:

1. **Requirement in** (1 min). From a Jira ticket (`npm run jira:fetch P2P-2` writes a snapshot to `requirements/`),
   a document, or the dashboard's Requirement Studio (creates `REQ-2026-001`, keeps versions, extracts PDF/DOCX text).
   A Test Lead approves the analysis.
2. **Plan** (1 min). `/plan-requirement REQ-2026-001` → planner agent explores the live app through MCP and writes
   `test-plans/REQ-2026-001.md` with Status Draft. The Test Lead approves it in the dashboard, which writes only the
   Status/Approved lines and a review history, tied to the content hash they saw.
3. **Cases** (1.5 min). `/write-cases` → test-case-writer writes Draft cases into `test-cases/<feature>/`. Show the case
   format (ID, Priority, Criticality, Requirement, Status, steps, expected). Explain Gate 1 and that the hook asks a
   person before any case becomes Approved; approved cases are locked and change only via a change request that
   creates a new, unapproved version.
4. **Automation** (2 min). `/automate-requirement` → generator: first an automation plan (Gate 2), then specs and
   page-object changes. Show a spec: title starts with the case ID, uses `loggedIn`, page-object actions, assertions in
   the spec. The hook denies writing a spec for a non-approved case. Existing locator changes need approval.
5. **Validation** (1 min). Quality run: typecheck, lint (POM rules), format, cases:check, line scan. Code review in the
   dashboard approves the exact content (sha256) and stages it with git. Nothing is committed automatically.
6. **Execution and reporting** (1.5 min). Local, dashboard "Run tests" (guarded), or CI. Reports: HTML, JUnit,
   traceability markdown, Allure (labels from cases), email, Teams, Sheets. Dashboard imports CI results hourly and
   groups failures by rule-based signature.
7. **Healing** (1 min). `/heal-tests` → healer runs the failing test via MCP, inspects the page, proposes a fix
   (usually a locator). It cannot write; the main session applies the fix after approval (Gate 4).
8. **Release** (1 min). Manual validation samples Critical cases; testers record results with evidence; the dashboard
   computes READY FOR RELEASE; only then can the Test Lead approve, and the approval is tied to that build.

---

## D. Technical Q&A (32 questions)

### Playwright and configuration

**1. Why no `setup` project or saved storage state?**
The app stores the signed-in role in `sessionStorage`, which Playwright's `storageState` does not capture. So the
`loggedIn` fixture signs in through the form for each test; it is two clicks with no password, so the cost is small.

**2. How do you handle tests that change shared data?**
Tags. `@creates-data` tests run only in the `chromium` project (other projects use `grepInvert`), and `@isolated`
tests run in `chromium-isolated`, a non-parallel teardown project that starts after all Chromium tests. An automatic
`cleanup` fixture declines records a test registered with `flows.trackForCleanup`. Result: 36 Chromium results per
daily run, 15 each in Firefox and WebKit.

**3. What are the timeouts and retries?**
Test 30 s, expect 5 s, action 10 s, navigation 15 s. Retries 2 and workers 2 on CI, 0 retries locally. `forbidOnly` on CI.

**4. When are traces, screenshots and videos captured?**
Screenshots only on failure. Trace and video `on-first-retry` in CI (CI retries) and `retain-on-failure` locally.

**5. Which reporters run?**
`list` locally / `github` on CI, HTML, JUnit (`reports/junit.xml`), a custom traceability reporter
(`scripts/traceability-reporter.mjs` → `reports/traceability.md`) and `allure-playwright` with failure categories
(assertion, timeout, broken).

**6. How are environments handled?**
`src/config/env.ts` loads `.env`; `TEST_ENV=qa` reads `.env.qa` first. `BASE_URL` overrides the site; CI workflows
take `base_url` and `test_env` inputs.

### TypeScript and POM

**7. How is a page object structured?**
It extends the abstract `BasePage` (`src/pages/BasePage.ts`), which holds the `page`, an abstract `path`, a shared
`heading` locator, `goto()`, `expectLoaded()` and helpers like `toast()`. Subclasses declare `readonly Locator`
properties in the constructor and expose intent methods (`loginAs(user)`).

**8. Where do assertions live?**
In specs. Page objects expose actions and locators; the only built-in assertion is `expectLoaded()` (a URL check).

**9. How do you stop people putting selectors in specs?**
`no-restricted-imports` forbids importing `@playwright/test` in `tests/**`, and the custom rule
`pom/no-raw-page-in-spec` (`lint/pom-rules.mjs`) forbids raw page usage. Page objects cannot use CSS or XPath
(`pom/no-css-or-xpath-locator`).

**10. What locator strategy do you use?**
`getByRole` with accessible name first, then `getByLabel`, `getByTestId` (the app has no test ids yet; config sets
`testIdAttribute: 'data-testid'`), then `getByText`. Scope within a region when a name repeats.

**11. Which TypeScript features matter most here?**
Typed fixtures (`base.extend<Options & Pages>`), abstract classes and `protected readonly` members for
encapsulation, `readonly Locator` fields, type-only imports, and async/await everywhere with lint rules
(`no-floating-promises`, `await-thenable`, `missing-playwright-await`) to catch un-awaited promises. Path aliases
(`@pages`, `@fixtures`, `@data`, `@flows`) come from `tsconfig.json`.

**12. How do fixtures give dependency injection?**
Each page object is a fixture built from `page`; composite fixtures (`flows`, `loggedIn`) depend on others. Options
(`user`, `supplier`) are overridable with `test.use({ user: users.procurement })`.

### Agents and MCP

**13. What is MCP in this project?**
The Model Context Protocol server that ships with Playwright, started by `.mcp.json`
(`node node_modules/@playwright/test/cli.js run-test-mcp-server`). It exposes browser tools (`browser_click`,
`browser_snapshot`, `browser_generate_locator`, …) and test tools (`test_run`, `test_debug`, `test_list`,
`planner_setup_page`, `planner_save_plan`, `generator_setup_page`, `generator_write_test`). We did not write a custom
MCP server.

**14. Who is the MCP client?**
Claude Code. It reads `.mcp.json`, starts the server over stdio, discovers its tools, and lets each agent call only
the tools in its front-matter `tools:` list.

**15. What does each agent do?**
test-case-writer: requirement → Draft cases (can explore the app, cannot write code). Planner: explores the app,
writes a plan. Generator: writes specs/page objects from an approved plan. Healer: runs and debugs failing tests and
proposes fixes; it has no Write/Edit tools.

**16. How do agents hand work to each other?**
Through files and gates, not direct messages: requirement snapshot → plan file → case files → spec files. A command
(`/new-requirement`, `/plan-requirement`, …) runs the next agent only after the previous output is approved.

**17. Can agents run without a person watching?**
From the dashboard's Agent Execution Manager, yes, but in `--permission-mode dontAsk` with a per-command allow-list:
any question the approval hooks would ask is refused, and the generator/healer write their gate questions as
proposals that a person approves in the dashboard.

### Gates and governance

**18. How is Gate 1 enforced?**
`require-approved-cases.mjs` (PreToolUse on Write/Edit) **denies** writing `tests/**/*.spec.ts` unless every case ID in
it is Approved or Automated and at least one is referenced; it **asks** before a case moves into Approved/Automated.

**19. How are approved cases protected?**
The hook asks before the text of an Approved/Automated case changes. In the dashboard, approved plans and cases are
locked; a change request creates a new version that must be approved again.

**20. How are existing locators protected?**
The hook asks when an existing locator line in `src/pages/**` is changed or removed; adding new locators is allowed.

**21. What about shell commands?**
`guard-shell-writes.mjs` asks before Bash/PowerShell commands that may change `tests/`, `test-cases/`, `test-plans/`,
`requirements/REQ-*` or `src/pages/`.

**22. What is the role model in the dashboard?**
Test Lead, Senior QA, Tester. Permissions such as `case.decide`, `code.review`, `release.approve` default to Test Lead;
running tests and manual execution are open to all; checks happen on the server; permission changes are logged
append-only.

**23. How is the audit trail protected?**
SQLite triggers reject UPDATE/DELETE on `audit_event`, `review_decision`, `code_review_decision`, `permission_change`,
`manual_result` and others. Decisions name the content hash of what was reviewed.

### Jira, GitHub, CI

**24. How does Jira fit in?**
`scripts/jira-fetch.mjs` snapshots a ticket into `requirements/`; `jira-pr-status.yml` moves the card to In Review on PR
open and Done on merge; test runs only comment (`jira-sync.mjs`). It is wired but inactive until `JIRA_PROJECT` is set.

**25. What runs on a pull request?**
`quality-gates.yml`: typecheck, lint, format check, cases:check. Full e2e there is manual only.

**26. What runs every day?**
`daily-regression.yml` at 08:42 IST: all tests on Chromium, Firefox, WebKit (66 results) → merged Allure report →
email → Pages → Teams → Google Sheets. On push to main it runs tests and updates Sheets but sends nothing.

**27. How do you run a subset in CI?**
`runspecifictest.yml` (case IDs validated by regex, spec paths must be under `tests/`), `runSmokeSuite.yml` (priority
from case files), `runByFeature.yml` (folder).

### Reporting, failures, security, scale

**28. How do you trace a requirement to results?**
The case's `Requirement:` field, the case ID at the start of the test title, and the run results: the custom reporter
writes `reports/traceability.md`, Allure gets requirement labels, and the dashboard's traceability matrix adds git and
PR links.

**29. How do you classify failures?**
Allure categories in config, and the dashboard's rule-based failure signatures, which name the evidence they matched
and never automatically call something a product defect.

**30. How do you handle secrets?**
`.env` locally (git-ignored), GitHub secrets in CI. The agent event hook redacts strings; the dashboard redacts tokens
in errors and never sends the GitHub token to artifact storage.

**31. Do you have API tests?**
No. All tests are UI tests today. Be direct: "the framework is UI-first; the next step is an API layer on Playwright's
`request` fixture for data setup and contract checks, which would also reduce our dependency on shared demo data."

**32. How would this scale to more teams?**
The rules and gates are already code (lint, hooks, CI). The limits are the shared demo data and the dashboard being a
single-machine app with a local SQLite file; scaling needs seeded test data and a hosted dashboard store.

---

## E. Difficult architecture questions

**1. Why MCP instead of calling Playwright directly?**
The agents are language models; they cannot import a library. MCP gives them a typed tool interface to a real
browser and the test runner, so the planner sees the real accessibility tree, the generator writes locators it
verified, and the healer can actually rerun a test. The deterministic tests themselves still call Playwright
directly — MCP is only for AI-assisted authoring and healing, not for test execution in CI.

**2. How do agents communicate with each other?**
They don't talk directly. Each one reads and writes files in agreed places (`requirements/`, `test-plans/`,
`test-cases/`, `tests/`), and a person's approval moves the work to the next agent. That keeps every hand-off
reviewable in git and visible in the dashboard.

**3. How do you prevent AI-generated incorrect test cases?**
Cases are Draft until a person approves them (Gate 1), the hook asks before any status change into Approved, and the
dashboard ties approval to the exact content hash. Open questions about unclear behaviour are recorded (for example
`requirements/REQ-01-open-questions.md`). Nothing is automated from a Draft case.

**4. How do you prevent agents from modifying approved test cases?**
The edit hook asks a person before the text of an Approved/Automated case changes, so an agent alone cannot. In the
dashboard, approved cases are locked; a change request writes a new version that drops back to Needs-update.

**5. How do you ensure generated automation follows POM?**
Lint rules, not trust: specs cannot import `@playwright/test` or use raw `page`; page objects cannot use CSS/XPath;
fixed waits are errors. These run in the quality run, the pre-commit hook and CI.

**6. How do you validate AI-generated scripts?**
Typecheck, lint, format, cases:check, then a person reviews the diff (Gate 3). In the dashboard, approval requires a
passing quality run on the exact file content and then stages it. Then the test must actually pass when run.

**7. How do you maintain traceability?**
Every link is written down: Requirement field in the case, case ID at the start of the test title, results per run,
commit per build, merge messages for PRs. Reports and the dashboard read those links; they never infer them.

**8. How do you handle flaky tests?**
Honestly: partially. CI retries twice and records trace/video on the first retry; Allure and the dashboard show
attempts and group failures by signature; data-changing tests are isolated by project. There is no automatic
quarantine yet — that's a planned improvement.

**9. How do you recover from agent failures?**
Agent output is just files, so nothing is committed until reviewed; a bad run is discarded with git. Dashboard runs
have a timeout, a Stop that ends the process tree, a permanent run record, and "Needs a person" when a gate was
refused. The healer only proposes, so a wrong diagnosis costs a review, not a broken suite.

**10. How do you ensure AI doesn't approve its own work?**
Three layers: the hook asks a human before any case becomes Approved/Automated; in unattended dashboard runs every such
question is refused and turned into a proposal; and the dashboard records approvals only from signed-in people with
the right permission, append-only. Agents never set Status/Approved lines themselves.

---

## F. One-paragraph pitch for a manager

> We test the ASL procure-to-payment app with a Playwright and TypeScript framework where plain-English test cases
> are the contract, AI agents draft cases, plans, code and fixes, and people approve every step through gates that
> are enforced in code and in CI. Every morning the full suite runs on three browsers and reports to Allure, email,
> Teams and a tracker sheet. Our QA Command Center shows each requirement's path from upload to release, with roles,
> manual validation of critical flows and an append-only audit trail, so a release decision is always backed by
> records. The main lever now is reviewing the 231 drafted cases; the main technical next step is an API layer.
