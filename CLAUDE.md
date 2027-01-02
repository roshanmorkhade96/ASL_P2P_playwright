# Playwright + TypeScript (POM) for ASL Procure-to-Payment, with an agentic test workflow

App under test: https://p2p.dnt.publicvm.com (configurable via `BASE_URL` in `.env`). Next.js app, release shown
on the login page.

## The app in one paragraph
Sign-in has no password: `/login` offers **Sign in as** Requester, Budget Holder, Procurement or Supplier
(Supplier also picks a **Supplier organisation**), then **Continue**. Internal roles land on `/app/workspace`
("My requests" for Requester, "My tasks" for Budget Holder and Procurement); the side menu differs per role.
Supplier lands on the separate **supplier portal** `/supplier` ("Overview": purchase orders, invoices, profile). The signed-in role lives
in `sessionStorage`, so there is no saved login between tests. The app runs on **shared demo data**
(requisitions `PR-2026-xxxx`, counts that change): tests that create, submit or approve records change what
everyone sees, so say so in the case and never assume fixed counts.

## Layout
- **This is a clean baseline.** The framework architecture and the dashboard are in place; the P2P page objects,
  fixtures, specs and test cases were removed so a new requirement starts from scratch. Read the files before
  relying on any page object or fixture name — most of what older examples mention no longer exists.
- `src/pages/` — page objects (extend `BasePage`); shared widgets go in `src/pages/components/`. Only
  `BasePage.ts` exists today: it provides `step()` and `expectLoaded()` for the page objects you add.
- `src/fixtures/index.ts` — the `@fixtures` contract: specs import `test` and `expect` from here, never from
  `@playwright/test`. It currently exports them straight from `src/fixtures/runtime-info.ts`, an automatic worker
  fixture that writes the actual browser, versions and app release to `allure-results/qa-runtime.*.json` for the
  dashboard (never fails a test). Add one fixture per page object as you write them — the file documents the
  `base.extend` pattern to follow.
- `src/utils/` — shared helpers (e.g. `parseMoney` for "€29,700.00").
- `src/data/` — roles (`users`), suppliers, requisition data. Kept from the previous suite and reusable.
- `tests/` — specs grouped by feature. Empty: there are no specs and no seed spec yet. Call the planner and
  generator `*_setup_page` tools **without** a `seedFile` argument; naming `tests/seed.spec.ts` fails with
  "seed test not found". With no argument the page opens at `about:blank` (navigate to the app yourself) and
  the tool writes a placeholder `tests/seed.spec.ts` that imports from `@playwright/test`: it is scaffolding,
  not a test, and must not be committed.
- `test-cases/` — **source of truth**: plain-English test cases with ID + status (Draft / Approved / Automated /
  Needs-update / Deprecated). Format in `test-cases/README.md`. Exploration notes in `test-cases/_exploration/`.
- `requirements/` — requirement snapshots (docs, Jira issues) the cases were written from.
- `.claude/agents/` — test-case-writer + Playwright planner / generator / healer (MCP server in `.mcp.json`).
- `.claude/workflow/gated-automation.md` — the approval gates every command follows.
- `.claude/hooks/require-approved-cases.mjs` — enforces the gates on file edits (and asks before changing the text of
  an Approved/Automated case, an Approved `test-plans/*.md` or a `requirements/REQ-*.md` snapshot);
  `guard-shell-writes.mjs` asks before shell commands that may change `tests/`, `test-cases/`, `test-plans/`,
  `requirements/REQ-*` or `src/pages/` (both wired in `.claude/settings.json`).
  `agent-events.mjs` only records agent/tool/question events for the dashboard (async, never blocks, redacted;
  `QA_DASHBOARD_EVENTS=off` disables it).
  Change guarded files with Edit/Write, not shell commands.
- `.githooks/pre-commit` + `.github/workflows/quality-gates.yml` — typecheck, lint, format and cases:check for
  every contributor.

## Rules for specs and page objects
- Specs import `test`, `expect` from `@fixtures` only. No raw selectors, no `new XxxPage(page)` in specs.
- Locators are `readonly Locator` properties built in the page object's constructor (or small methods that build
  one from a name, like `navLink('My requests')`).
- Locator priority: `getByRole` with the accessible name > `getByLabel` > `getByTestId` (`data-testid`; the app
  has none yet) > `getByText`. No XPath, no CSS chains. Scope inside a region (`getByRole('main')`,
  `getByRole('navigation')`) when a name repeats.
- Page objects expose actions; specs own assertions. `expectLoaded()` (URL check) is the only built-in assertion.
- No `waitForTimeout`, no `networkidle`. Rely on web-first assertions and auto-waiting.
- Each test is independent: sign in from its own starting point (the app keeps the role in `sessionStorage`, so
  there is no saved login to reuse). Don't rely on another test's data.
- Wrap each new page-object action method in `this.step('<human label>', async () => { … })` (from
  `BasePage`), and each flow method in `step(...)` from `@utils/step`. The wrapper writes one console
  line + one line in `logs/<session>-pid<pid>.log` and shows the step in Allure with its duration.
  Label with intent and the key argument (`Approve as Budget Holder (${classification})`), not the
  Playwright call. Apply to new / regenerated files only; don't wrap existing actions.
- New page object → add a fixture for it in `src/fixtures/index.ts`.
- Every test title starts with its case ID (`'AUTH-02 ...'`), and that case must be `Approved` or `Automated`.
  Don't use `PR`, `PO` or `INV` as case prefixes: the app numbers its own records that way.

## Approval rules (enforced by the hook)
- Nothing is automated until its plain-English case is **Approved** by a person (Gate 1).
- Agents never approve, retire or delete cases; any change into Approved / Automated / Deprecated asks the user.
- Changing or removing an **existing** locator in `src/pages/**` asks the user; adding new ones does not.
- The healer only proposes fixes; the main thread applies them after approval.
- A Test Lead can **lock the scope** in Requirement Studio → Test cases so `/automate-requirement` runs on just the Approved cases while the rest stay Draft (not Deprecated). When Drafts remain, the same tab has a **Start new iteration** button that reopens case_approval through release so a follow-up batch can be approved and automated; the earlier cycle's decisions and release approval stay in the audit log.
- A Test Lead opens a pull request from the dashboard's **Pull Requests** page: it lists code-review-approved files that have not shipped, grouped by requirement, and runs `gh pr create` into a chosen target branch (defaults to `master`). The dashboard never commits or pushes — commit the reviewed code first, then open the PR.
- The git index is the last approved state: review with `git diff`, accept with `git add`. Never commit
  unless asked; for a Jira-key run, Gate 5 ("Open PR") is that ask and Gate 6 ("Merge") approves the merge.
- Jira board (once a project exists): To Do → In Progress (Claude, at the start of `/new-requirement`) →
  In Review (PR opened) → Done (PR merged, only). The last two are moved by `jira-pr-status.yml`; test runs
  only comment.

## Commands
- `npm test` — all tests, all browsers · `npm run test:chromium` · `npm run test:ui` · `npm run report`
- `npm run typecheck` and `npm run lint` — must pass before finishing any change (`npm run format` fixes formatting).
- `npm run test:smoke` (High-priority cases, Chromium) · `npm run test:priority -- High,Medium`.
- Reports: `reports/traceability.md` (requirement → case → test → result) and `reports/junit.xml` after every run.
- Allure: every run writes `allure-results/` (cleared at the start of a run). `npm run allure:report` builds and
  opens it; labels (severity, requirement, feature, case ID) come from `test-cases/**` via `scripts/allure-enrich.mjs`.
  `npm run allure:single` builds one HTML file; `npm run report:email` mails it (`SMTP_*`, `REPORT_EMAIL_TO`;
  `-- --dry-run` writes a preview instead). Don't pass `--reporter=` to a run: it replaces Allure too.
- After a run: `npm run report:teams` posts the summary card to Teams (`TEAMS_WEBHOOK_URL`) and
  `npm run report:sheets` updates the Google Sheets tracker tabs Dashboard / Run history / Case status
  (`GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`). Both skip quietly when not configured; `-- --dry-run` prints.
- Environments: `TEST_ENV=qa` reads `.env.qa` before `.env`. A Requirement Studio requirement may name an
  **Application URL**: agent and test runs the dashboard starts for it get that as `BASE_URL` (see `dashboard/README.md`).
- `npm run cases:check` — every test maps to an approved case; lists cases awaiting automation.
- Dashboard (`dashboard/`, own `package.json`): `npm run dashboard` (local QA Command Center on 127.0.0.1:4317;
  read-only except its confirmed Run tests control, which `DASHBOARD_RUNS=off` removes; it records runs from `allure-results/`,
  shows change impact and requirement traceability from git and the case files, groups failures by rule-based signature, and audits approvals; Jira only on Refresh; GitHub runs and CI results on Refresh/Import and by an hourly update while it runs, `DASHBOARD_CI_SYNC=off` stops it), `dashboard:dev`, `dashboard:test`, `dashboard:typecheck`, `dashboard:lint`. `npm run dashboard:users -- add <username> --name "<name>" --role test_lead|senior_qa|tester` makes its sign-in accounts (command line only; `-- role <username> <role>` changes a role). Permissions per role are server-checked and a Test Lead can adjust them in Settings; once any account exists, the v1 actions (Run tests, Refresh, Import, connection checks) need sign-in too. It parses cases with
  `scripts/case-catalog.mjs`, so keep that parser's exports stable. Root lint ignores `dashboard/`. See `dashboard/README.md`.
- Jira (not set up yet): set `JIRA_*` in `.env` and the `JIRA_PROJECT` repo variable; until then the Jira
  scripts and the `jira-pr-status.yml` job do nothing. `npm run jira:move -- "<status>" <KEY>` moves a card by hand.
- CI (`.github/workflows/`): `quality-gates.yml` runs only the gates on push/PR (its e2e job runs only when
  started manually); manual `runSmokeSuite`, `runByFeature`, `runspecifictest`, `cron-release-checker`;
  `daily-regression.yml` runs every test in Chromium, Firefox and WebKit every morning (starts 08:42 IST, results ~09:00), by hand and on every push
  to main, and updates the Google Sheets tracker; only the 09:00 and manual runs email the Allure report (secrets
  `SMTP_USER`, `SMTP_PASS`; variable `REPORT_EMAIL_TO`), publish the Allure report to GitHub Pages and post to
  Teams with an "Open Allure report" button. Merges never notify or publish. All runners
  call the reusable `_run-playwright.yml`.

## Agentic workflow (gated)
- `/agentic-test <feature>` — explore the live app → cases (Gate 1) → plan (Gate 2) → code diff (Gate 3) → fixes (Gate 4).
- `/new-requirement <file | Jira key | text>` — same gates from a written requirement; for a Jira key also
  open PR (Gate 5, card In Review) → merge after checks pass (Gate 6, card Done).
- `/heal-tests [spec | case ID]` — diagnose failures; each fix applied only after approval.
- Dashboard lifecycle (Requirement Studio, v2): a Test Lead adds a requirement and approves its analysis in the QA
  Command Center, then `/plan-requirement <REQ-ID>` writes `test-plans/<REQ-ID>.md` (Draft) and, after the plan is approved
  in the dashboard, `/write-cases <REQ-ID>` writes Draft cases; once they are approved, `/automate-requirement <REQ-ID>`
  writes the automation (no `git add`). All four commands can also be started from the dashboard (Agent Execution
  Manager: background `claude -p`, `dontAsk` with a per-command allow-list, so prompts are refused, never answered;
  `DASHBOARD_AGENTS=off` disables it). There the generator and healer write their gate decisions as proposals: the Gate 2
  plan (`/automate-requirement` runs as plan, then build after approval), changed locators, fixes and Automated
  status. People approve each one in the dashboard, which applies it; never treat a proposal as approved. The rest of this step: the code is reviewed in the dashboard (Code Changes & Review), where approval
  after a passing quality run stages exactly the reviewed content. `/heal-tests <REQ-ID>` heals that requirement's tests.
  The Suite Control Center runs suites only through the guarded Run tests, and once accounts exist it refuses to run
  unreviewed code under `tests/` or `src/`; the requirement's Build stage waits for a person to commit the reviewed code. Approvals for these happen in the dashboard (it writes the
  Status / Approved lines); never set them from Claude Code. Approved plans and cases are locked: a change goes through
  a change request in the dashboard, and an approved request writes a new version that needs approval again.
  After CI passes, Manual Validation samples the critical-flow cases (`Criticality: Critical`) for testers to check by
  hand; results, evidence and release exceptions are recorded only in the dashboard, by signed-in people.
  The final release decision (approve only when the dashboard computes READY FOR RELEASE, or reject) is a Test
  Lead's, recorded in the dashboard only; never infer or record it from Claude Code.
  Defect links (Jira key or URL, never creating issues) and notification rules are also set only in the dashboard by
  signed-in people; email and Teams notifications stay off until a Test Lead turns them on per event.
