# 02 — Project structure, folder by folder

> Read from the repository on 2026-12-30. Links are relative to this folder. Secrets in `.env` are never shown:
> only variable names appear here.

## Map

```mermaid
flowchart TB
  root[asl-p2p-playwright/]
  root --> cfg[Config files<br/>playwright.config.ts, tsconfig.json,<br/>.oxlintrc.json, .prettierrc.json, .mcp.json, .env*]
  root --> claude[.claude/<br/>agents, commands, hooks, workflow, settings.json]
  root --> gh[.github/workflows/ — 8 CI workflows]
  root --> gith[.githooks/pre-commit]
  root --> src[src/<br/>config, data, fixtures, flows, pages, utils]
  root --> tests[tests/ — 12 spec files by feature]
  root --> tc[test-cases/ — plain-English cases<br/>source of truth]
  root --> tp[test-plans/ — Requirement Studio plans]
  root --> req[requirements/ — requirement snapshots]
  root --> scr[scripts/ — reporters, case tools,<br/>Jira, email, Teams, Sheets]
  root --> lint[lint/pom-rules.mjs]
  root --> rep[reports/ — generated, git-ignored]
  root --> dash[dashboard/ — QA Command Center app]
  root --> docs[docs/ — this documentation, deck]
  tests --> src
  tc -.cases:check / hooks.-> tests
  scr -.reads.-> tc
  dash -.reads.-> tc
  dash -.reads.-> rep
```

How to read the tables below: **Responsibility** (what it does), **Why** (the reason it exists), **Talks to**
(files/modules it uses or that use it), **When it runs** (what happens), **If it fails** (the effect).

---

## 1. Root configuration files

| File | Responsibility | Why | Talks to | When it runs | If it fails |
|---|---|---|---|---|---|
| [playwright.config.ts](../../playwright.config.ts) | Test dir, timeouts, retries, workers, reporters, `use` defaults, 5 projects | One place for run behaviour | `src/config/env.ts` (loads `.env`), `src/config/global-setup.ts`, `scripts/traceability-reporter.mjs`, `allure-playwright` | At every `playwright test` | Syntax/type error: no test runs; `npm run typecheck` catches it |
| [tsconfig.json](../../tsconfig.json) | Strict TS, `noEmit`, path aliases `@pages/*`, `@fixtures`, `@flows/*`, `@data/*`, `@utils/*` | Short, stable imports; type safety without a build | Every `.ts` file; Playwright resolves the aliases itself | `npm run typecheck`, editor, Playwright transpile | Alias wrong: imports fail at load; type errors block commit (pre-commit) |
| [package.json](../../package.json) | npm scripts (test, reports, cases, Jira, lint, dashboard) and dev dependencies | Single command surface for people, hooks and CI | All scripts; `prepare` sets `core.hooksPath .githooks` | `npm install`, `npm run …` | `prepare` not run: pre-commit hook inactive (CI gates still run) |
| [.mcp.json](../../.mcp.json) | Registers the MCP server `playwright-test` = `node node_modules/@playwright/test/cli.js run-test-mcp-server` | Gives Claude Code agents browser and test tools | Claude Code; the `mcp__playwright-test__*` tools in agent definitions | When Claude Code starts in this folder | Agents lose browser/test tools; normal `npm test` is unaffected |
| [.oxlintrc.json](../../.oxlintrc.json) | Lint rules: TS correctness, Playwright rules (no `waitForTimeout`, no `networkidle`, web-first assertions, …), custom `pom/*` rules per folder | Turns CLAUDE.md rules into machine checks | `eslint-plugin-playwright`, [lint/pom-rules.mjs](../../lint/pom-rules.mjs) | `npm run lint` (pre-commit, CI) | Violations block commit and fail the CI gates job |
| [.prettierrc.json](../../.prettierrc.json), [.prettierignore](../../.prettierignore) | Single quotes, width 120, trailing commas; ignores generated output, `test-cases/`, `requirements/`, `*.md` | Consistent formatting, no noise in diffs | `npm run format` / `format:check` | pre-commit, CI | `format:check` fails the commit/CI |
| [.gitattributes](../../.gitattributes) | `* text=auto eol=lf` | Same line endings on Windows and CI | git | checkout/commit | — |
| [.gitignore](../../.gitignore) | Ignores `.env`, `.env.*` (except `.env.example`), reports, Allure output, `.dashboard/`, `.playwright-mcp/`, `dashboard/dist/` | Keeps secrets and generated files out of git | git | always | A secret could be committed if ignore rules were removed |
| `.env` / [.env.example](../../.env.example) | Settings: `BASE_URL`, `SUPPLIER_ORG`, `JIRA_*`, `SMTP_*`, `REPORT_EMAIL_*`, `TEAMS_WEBHOOK_URL`, `GOOGLE_*`, `GITHUB_TOKEN`, `DASHBOARD_*` | Environment-specific values outside code | [src/config/env.ts](../../src/config/env.ts), scripts, dashboard | Loaded at config import | Missing values: defaults (`BASE_URL`) or the integration skips quietly |
| [CLAUDE.md](../../CLAUDE.md) | Project instructions for Claude Code: rules for specs/POM, approval rules, commands | Agents read it every session | Claude Code | Each session | Agents would not know the rules (hooks/lint still enforce the key ones) |
| [README.md](../../README.md) | Human entry point | Onboarding | — | — | — |

## 2. `.claude/` — the agentic layer (Claude Code)

| Path | Responsibility | Talks to | When it runs | If it fails |
|---|---|---|---|---|
| [agents/test-case-writer.md](../../.claude/agents/test-case-writer.md) | Sub-agent: requirement → Draft cases in `test-cases/**`; never approves, never writes code | Read/Write/Edit tools, Playwright MCP browser tools (explore) | Invoked by `/new-requirement`, `/agentic-test`, `/write-cases` | Command stops; no case changes |
| [agents/playwright-test-planner.md](../../.claude/agents/playwright-test-planner.md) | Sub-agent: explores the app with MCP tools and saves a plan (`planner_save_plan`) | MCP `planner_*`, `browser_*` | Gate 2 of the gated commands | No plan; the gate is not reached |
| [agents/playwright-test-generator.md](../../.claude/agents/playwright-test-generator.md) | Sub-agent: replays each step in a live browser and writes a spec (`generator_write_test`) | MCP `generator_*`, `browser_*`; Write/Edit | Gate 3 | No code; hook denies writes for unapproved cases |
| [agents/playwright-test-healer.md](../../.claude/agents/playwright-test-healer.md) | Sub-agent: runs/debugs failing tests and **proposes** fixes (read-only tools: no Write/Edit) | MCP `test_run`, `test_debug`, `browser_*` | `/heal-tests`, Gate 4 | Diagnosis only; the main thread applies approved fixes |
| [commands/](../../.claude/commands/) | 6 slash commands: `/new-requirement`, `/agentic-test`, `/heal-tests`, `/plan-requirement`, `/write-cases`, `/automate-requirement` | Agents above, scripts (`jira-fetch`, `cases:check`), dashboard proposals | Typed by a person, or started from the dashboard (Agent Execution Manager) | The run stops at the failing step |
| [workflow/gated-automation.md](../../.claude/workflow/gated-automation.md) | The gate procedure every command follows (main thread runs the gates; subagents only draft) | Referenced by the commands | Read by Claude during a command | Without it, behaviour depends on the command text only |
| [hooks/require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) | PreToolUse on Write/Edit: **deny** spec edits unless all case IDs are Approved/Automated; **ask** on status changes into Approved/Automated/Deprecated, edits of approved text, existing-locator changes, approved plans, `requirements/REQ-*` | [scripts/case-catalog.mjs](../../scripts/case-catalog.mjs) | Before every file edit by Claude | If the hook errors, Claude Code reports it; the edit is not silently allowed (behaviour per Claude Code hook rules) |
| [hooks/guard-shell-writes.mjs](../../.claude/hooks/guard-shell-writes.mjs) | PreToolUse on Bash/PowerShell: **ask** when a command may change `tests/`, `test-cases/`, `test-plans/`, `requirements/REQ-*` or `src/pages/` | — | Before shell commands | Closes the "edit via shell" gap |
| [hooks/agent-events.mjs](../../.claude/hooks/agent-events.mjs) | Async, record-only: appends sanitized events to `.dashboard/events/<date>.jsonl` | Dashboard collector reads the files | On tool use, subagent start/stop, session start/end | Never blocks; events are lost only for that moment |
| [settings.json](../../.claude/settings.json) | Wires the three hooks to Claude Code events | Claude Code | Session start | Hooks inactive |

## 3. `.githooks/` and `.github/`

| Path | Responsibility | When it runs | If it fails |
|---|---|---|---|
| [.githooks/pre-commit](../../.githooks/pre-commit) | `typecheck` → `lint` → `format:check` → `cases:check` (`set -e`) | Every `git commit` (after `npm install`) | Commit is refused; `--no-verify` bypasses locally but CI repeats the checks |
| [quality-gates.yml](../../.github/workflows/quality-gates.yml) | Same gates on every push and PR; e2e job only when started manually | push, pull_request, manual | Red check on the PR |
| [daily-regression.yml](../../.github/workflows/daily-regression.yml) | All tests in Chromium, Firefox, WebKit; Allure report; email + Teams (09:00 and manual runs only); Google Sheets; GitHub Pages | cron 03:12 UTC (08:42 IST), manual, push to main | Failed tests show in reports; notification steps skip when secrets are missing |
| [_run-playwright.yml](../../.github/workflows/_run-playwright.yml) | Reusable runner: one job per browser project, uploads HTML, JUnit, traceability | Called by the four on-demand workflows | Job fails; artifacts still uploaded where configured |
| [runSmokeSuite.yml](../../.github/workflows/runSmokeSuite.yml), [runByFeature.yml](../../.github/workflows/runByFeature.yml), [runspecifictest.yml](../../.github/workflows/runspecifictest.yml), [cron-release-checker.yml](../../.github/workflows/cron-release-checker.yml) | On-demand runs: High-priority cases, one feature folder, chosen tests/case IDs, full pre-release regression | manual (`workflow_dispatch`) | Same as above |
| [jira-pr-status.yml](../../.github/workflows/jira-pr-status.yml) | PR opened → card "In Review"; PR merged → "Done" | PR events, only when repo variable `JIRA_PROJECT` is set | Missing secrets fail the job; Jira API errors only warn |

## 4. `src/` — framework code

| Path | Responsibility | Talks to | If it fails |
|---|---|---|---|
| [config/env.ts](../../src/config/env.ts) | Loads `.env.<TEST_ENV>` then `.env` with dotenv (shell/CI values win) | Imported by `playwright.config.ts` and `src/data/users.ts` | Missing file is fine (defaults apply) |
| [config/global-setup.ts](../../src/config/global-setup.ts) | Deletes `allure-results/` once before workers start | Allure, dashboard ingest | Old and new results would mix in one report |
| [fixtures/index.ts](../../src/fixtures/index.ts) | Extends `test`: options `user`, `supplier`; page fixtures; `flows`; auto `cleanup`; `loggedIn`, `supplierLoggedIn` | `src/pages`, `src/flows`, `src/data/users` | A sign-in fixture failing fails the test before its body (clear setup error) |
| [fixtures/runtime-info.ts](../../src/fixtures/runtime-info.ts) | Worker-scoped auto fixture: writes browser, versions, viewport, app release to `allure-results/qa-runtime.*.json` | Dashboard (run details) | Swallows every error: never fails a test |
| [pages/BasePage.ts](../../src/pages/BasePage.ts) | Abstract base: `path`, `heading`, `goto`, `navigateTo`, `reload`, `goBack`, `toast()`, `expectLoaded()` | All page classes | — |
| [pages/LoginPage.ts](../../src/pages/LoginPage.ts), [WorkspacePage.ts](../../src/pages/WorkspacePage.ts), [RequisitionPage.ts](../../src/pages/RequisitionPage.ts), [RegisterPage.ts](../../src/pages/RegisterPage.ts), [SupplierPortalPage.ts](../../src/pages/SupplierPortalPage.ts) | One class per screen: `readonly Locator` properties + action methods | Components, `src/data`, `src/utils` | A broken locator fails every test using it (healer target) |
| [pages/components/](../../src/pages/components/) | `AppShellComponent` (side nav, search, sign out), `RequisitionFormComponent` (new/edit dialog), `OutOfOfficeDialog`, `DetailList` (`detailRow` helper) | Composed into pages | Same as above |
| [flows/p2pFlows.ts](../../src/flows/p2pFlows.ts) | Multi-role actions: `signInAs`, `raiseRequisition`, `raiseAndSwitch`, `approveAsBudgetHolder`, `trackForCleanup`, `declineLeftWaiting` | Page objects; `cleanup` fixture | `declineLeftWaiting` never throws (logs a warning) |
| [data/](../../src/data/) | `users` (roles), `requisitions` (recipes, entities), `suppliers`, `invoices`, `routes` | Specs, flows, pages | Wrong data → wrong expectations, not crashes |
| [utils/](../../src/utils/) | `money.ts` (`parseMoney`, `parseThousands`, `requireMoney`), `dates.ts` (`ddmmyyyy`, `printedDate`), `titles.ts` (`uniqueTitle`) | Specs, pages, flows | Pure functions |

## 5. `tests/` — specifications

| Folder | Spec files | Notes |
|---|---|---|
| [tests/seed.spec.ts](../../tests/seed.spec.ts) | 1 | Starting state for the agents (Requester signed in on "My requests"); excluded from case checks |
| [tests/auth/](../../tests/auth/) | `sign-in.spec.ts` | SGN-* cases |
| [tests/access/](../../tests/access/) | `visibility-direct-link.spec.ts` | Direct-link visibility |
| [tests/approvals/](../../tests/approvals/) | 5 specs incl. `shared-state-isolated.spec.ts` | Routing, tiers, budget, return/decline; isolated tests run serially |
| [tests/requisitions/](../../tests/requisitions/), [finance/](../../tests/finance/), [sourcing/](../../tests/sourcing/), [supplier/](../../tests/supplier/) | 1 each | Raise totals, duplicate invoice, award, supplier acknowledgement |

Each spec starts with `// spec: test-cases/<file>.md` and `// seed: tests/seed.spec.ts`, imports `test`/`expect`
from `@fixtures`, and every title starts with a case ID (e.g. `'SGN-01 …'`). If a test fails, reporters record it;
in CI it is retried twice and trace/video are kept from the first retry.

## 6. Knowledge folders

| Path | Responsibility | Who writes it | Who reads it |
|---|---|---|---|
| [test-cases/](../../test-cases/) | Plain-English cases, one file per feature (`### ID — title`, `Status`, `Priority`, `Requirement`, `Automated in`, `Approved`). Format: [test-cases/README.md](../../test-cases/README.md). `_exploration/` holds exploration notes | test-case-writer (Draft), people / dashboard (approval lines) | Hooks, `cases:check`, reporters, Allure enrich, Sheets, dashboard |
| [test-plans/](../../test-plans/) | Requirement Studio plans (`REQ-2026-001.md`), Status Draft until approved in the dashboard | `/plan-requirement` | `/write-cases`, dashboard |
| [requirements/](../../requirements/) | Requirement snapshots: `REQ-01-p2p-manual-test-pack.md`, `REQ-01-open-questions.md`, `REQ-2026-001.md` | People, `jira-fetch.mjs`, dashboard | Agents, case writer |

If a case file is malformed, `case-catalog.mjs` reports a problem and `cases:check` exits 1.

## 7. `scripts/` and `lint/`

| Script | Responsibility | Trigger | Failure behaviour |
|---|---|---|---|
| [case-catalog.mjs](../../scripts/case-catalog.mjs) | Shared parser of `test-cases/**` (statuses, ID pattern) | Imported by hooks and scripts | — |
| [check-cases.mjs](../../scripts/check-cases.mjs) | Lists tests with Playwright, cross-checks with cases: no ID, unknown ID, unapproved status, Automated-without-test, Deprecated-with-test are **errors** | `npm run cases:check`, pre-commit, CI | Exit 1 |
| [traceability-reporter.mjs](../../scripts/traceability-reporter.mjs) | Custom Playwright reporter → `reports/traceability.md` and `reports/jira-results.json` | Every run | — |
| [allure-enrich.mjs](../../scripts/allure-enrich.mjs) | Adds severity/epic/feature/story labels from cases to Allure results; carries history | `npm run allure:generate` | — |
| [run-by-priority.mjs](../../scripts/run-by-priority.mjs) | Runs tests whose case has given priority (no tags) | `test:smoke`, `test:priority` | — |
| [run-summary.mjs](../../scripts/run-summary.mjs), [notify-teams.mjs](../../scripts/notify-teams.mjs), [send-report-email.mjs](../../scripts/send-report-email.mjs), [sheets-sync.mjs](../../scripts/sheets-sync.mjs) | Run summary → Teams card, email with single-file Allure, Google Sheets tabs | After runs (CI / by hand) | Skip quietly when not configured; `--dry-run` prints |
| [cases-export.mjs](../../scripts/cases-export.mjs), [cases-import.mjs](../../scripts/cases-import.mjs) | Cases ↔ Excel review workbook; import only **reports** decisions, never edits cases | By hand | — |
| [jira-api.mjs](../../scripts/jira-api.mjs), [jira-check.mjs](../../scripts/jira-check.mjs), [jira-fetch.mjs](../../scripts/jira-fetch.mjs), [jira-move.mjs](../../scripts/jira-move.mjs), [jira-sync.mjs](../../scripts/jira-sync.mjs) | REST helpers; connection check; requirement snapshot; move card; comment results | By hand, commands, CI | Jira errors are warnings in CI |
| [lint/pom-rules.mjs](../../lint/pom-rules.mjs) | Custom rules `pom/no-raw-page-in-spec`, `pom/no-css-or-xpath-locator` | `npm run lint` | Lint error |

## 8. Generated output (git-ignored)

| Path | Produced by | Used by |
|---|---|---|
| `reports/` (`junit.xml`, `traceability.md`, `jira-results.json`) | Reporters | CI artifacts, Jira sync |
| `allure-results/`, `allure-report/`, `allure-report-single/` | allure-playwright, `allure generate` | Allure, email, dashboard ingest |
| `playwright-report/`, `test-results/` | Playwright | HTML report, traces/videos/screenshots |
| `.playwright-mcp/` | Playwright MCP server (page snapshots during agent sessions) | Agents |
| `.dashboard/` (`qa.db`, `events/`, `requirements/`, `test-list.json`) | Dashboard server, `agent-events.mjs` | Dashboard |

## 9. `dashboard/` (high level; details in [10-dashboard-architecture.md](10-dashboard-architecture.md))

A separate Node project (own `package.json`): `server/` (Express API, SQLite via migrations in `server/db/migrations`,
auth/permissions, run ingest, CI import, agent-run manager, lifecycle), `web/` (React + Vite UI), `shared/types.ts`
(types used by both), `test/` (Vitest). It reads the repository (cases, plans, git, `allure-results/`,
`.dashboard/events/`) and never edits test code except through approved proposals it applies. It binds to
`127.0.0.1:4317` by default. If it is stopped, tests, CI and agents still work; events wait in `.dashboard/events/`.

## 10. `docs/`

This documentation set and the overview deck (`ASL-P2P-QA-Framework-Overview.pptx`).
