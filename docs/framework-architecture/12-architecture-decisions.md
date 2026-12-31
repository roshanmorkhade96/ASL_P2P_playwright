# 12 · Architecture decisions, weaknesses and improvements

Part A explains **why** the framework is built the way it is, using only reasons the repository itself states or
clearly shows (CLAUDE.md, READMEs, config comments, code headers). Part B lists weaknesses found in the code. Part C is
**recommendations**: none of it is implemented.

---

## Part A · Why it is designed this way

| Decision | Reason found in the repository | Evidence |
|---|---|---|
| **Playwright** | Auto-waiting and web-first assertions let the rules forbid fixed waits (`waitForTimeout`, `networkidle` are lint errors). One runner covers Chromium, Firefox, WebKit and a phone profile (`Pixel 7`). Built-in HTML/JUnit reporters plus Allure. Playwright also ships the **test MCP server** and the planner/generator/healer agent definitions (`npm run agents:init` = `playwright init-agents --loop=claude`). | [`playwright.config.ts`](../../playwright.config.ts), [`.oxlintrc.json`](../../.oxlintrc.json), [`package.json`](../../package.json) |
| **TypeScript** | Type-aware lint rules (`no-floating-promises`, `await-thenable`) catch a missing `await`, the most common Playwright bug; `npm run typecheck` is a gate. Typed fixtures (`Options & Pages`) make page objects discoverable. | `.oxlintrc.json`, [`src/fixtures/index.ts`](../../src/fixtures/index.ts) |
| **Page Object Model** | Specs contain no selectors (`pom/no-raw-page-in-spec`), page objects contain no CSS/XPath (`pom/no-css-or-xpath-locator`), so a UI change is fixed in one place and the healer can propose a one-line locator fix. Locators are `readonly` properties built in constructors. | [`lint/pom-rules.mjs`](../../lint/pom-rules.mjs), [`src/pages/BasePage.ts`](../../src/pages/BasePage.ts), CLAUDE.md |
| **Fixtures that sign in through the form** | The app keeps the role in `sessionStorage`, which Playwright's storage state does not save, so there is no `setup` project; `loggedIn` signs in per test (two clicks, no password). | Comment in `playwright.config.ts`, `src/fixtures/index.ts` |
| **Projects split by data impact** | Shared demo data: tests tagged `@creates-data` run in Chromium only; `@isolated` tests (global state) run in a serial teardown project after Chromium. | `playwright.config.ts` comments |
| **Plain-English cases as source of truth** | Cases are readable by testers and stakeholders, carry ID / priority / status / requirement, and drive everything: smoke runs read priority from them, Allure labels come from them, `cases:check` maps tests to them. | [`test-cases/README.md`](../../test-cases/README.md), [`scripts/case-catalog.mjs`](../../scripts/case-catalog.mjs) |
| **MCP (Playwright's test MCP server)** | Lets the agents drive a real browser and the test runner through a standard tool protocol instead of guessing selectors from source: the planner explores the live app, the generator records actions and writes tests (`generator_write_test`), the healer runs and debugs tests (`test_run`, `test_debug`, `browser_generate_locator`). Configured once in [`.mcp.json`](../../.mcp.json); no custom server was written. | `.mcp.json`, agent front-matter in [`.claude/agents/`](../../.claude/agents/) |
| **Several specialised agents** | Each has a narrow tool list: the test-case writer can write cases but not code; the healer has **no** Write/Edit tools at all, so it can only propose; the planner explores and saves plans. Narrow tools = smaller blast radius and clearer review. | Agent front-matter (`tools:`) |
| **Human approval gates** | AI output can be plausible and wrong. Gate 1 (cases) prevents automating the wrong behaviour; Gate 2 (plan) prevents writing the wrong code; Gate 3 (diff) and Gate 4 (fixes) keep a person responsible for every change. Enforced by hooks, not just instructions. | [`.claude/workflow/gated-automation.md`](../../.claude/workflow/gated-automation.md), [`.claude/hooks/require-approved-cases.mjs`](../../.claude/hooks/require-approved-cases.mjs) |
| **Git index as "last approved"** | A reviewer's `git add` is a cheap, auditable approval that every developer already understands; the dashboard stages exactly the reviewed content. | CLAUDE.md, [`dashboard/server/automation/review.ts`](../../dashboard/server/automation/review.ts) |
| **Jira integration** | Requirements can be snapshotted from tickets (`jira-fetch.mjs` → `requirements/`); the board follows PRs (In Review / Done); test runs only comment. Read-mostly by design. | [`scripts/jira-*.mjs`](../../scripts/), [`jira-pr-status.yml`](../../.github/workflows/jira-pr-status.yml) |
| **GitHub integration** | PRs and the Quality gates workflow apply the same rules to humans and AI; scheduled regression gives a daily signal; Pages hosts Allure. | [`.github/workflows/`](../../.github/workflows/) |
| **A central dashboard** | Decisions (approvals, manual results, release) need roles, history and an audit trail that a chat session cannot give; the dashboard computes readiness from records and keeps decisions append-only. | [`dashboard/README.md`](../../dashboard/README.md), migrations with triggers |
| **Separate planning and automation** | The plan (what to automate, which locators) is cheap to review; code is expensive to review. Approving the plan first (Gate 2) avoids reworking code. | `gated-automation.md` Gate 2 |
| **Reporting fan-out** | Different audiences: Allure for engineers, email/Teams for the team, Google Sheets for tracking, `reports/traceability.md` for requirement coverage. All optional and "skip quietly when not configured". | `daily-regression.yml`, scripts |

### How maintainability and scalability are achieved

- **One place per concern**: locators in page objects, data in `src/data/`, multi-role journeys in
  [`src/flows/p2pFlows.ts`](../../src/flows/p2pFlows.ts), helpers in `src/utils/`.
- **Rules are executable**: conventions in CLAUDE.md are backed by lint rules, the pre-commit hook and CI, so new
  contributors (human or AI) cannot drift silently.
- **Reusable CI runner**: five workflows call one `_run-playwright.yml`, so a change to how tests run is made once.
- **Parallelism**: `fullyParallel: true`, per-browser matrix jobs in CI, independent tests with their own sign-in.
- **Cleanup fixture**: `cleanup` (auto) declines records a test tracked, so shared data does not pile up.

---

## Part B · Weaknesses found

| # | Weakness | Evidence | Impact |
|---|---|---|---|
| 1 | **No API test layer.** All tests drive the UI; no `request` fixture usage in `tests/` or `src/`. | grep of `tests/`, `src/` | Data setup and many checks are slower and more brittle than they need to be. |
| 2 | **Shared demo data** with no reset or per-test tenant. | CLAUDE.md, `@creates-data` handling | Counts change under tests; some tests can only run in Chromium; flakiness risk from other users. |
| 3 | **Automation coverage is low relative to cases**: 33 Automated of 267 cases; 231 Draft. | `test-cases/**` status lines | Approval throughput, not tooling, is the bottleneck. |
| 4 | **Stale CI comments and inputs** (`tests/auth.setup.ts` references, `runByFeature` choice list `auth`/`workspace`). | [09-github-cicd-integration.md §7](09-github-cicd-integration.md) | Confusing for newcomers; `runByFeature` cannot run most features. |
| 5 | **Dashboard is not in CI gates** (`dashboard/` excluded from root lint; its tests run only locally). | `.oxlintrc.json`, `quality-gates.yml` | A dashboard regression can be merged unnoticed. |
| 6 | **Dashboard is single-machine** (local SQLite, CI data only while running). | `dashboard/README.md`, `server/ci/auto-sync.ts` | Not a shared team service; approvals live in one person's DB file. |
| 7 | **Large uncommitted work** on the `dashbaord` branch (v2 phases, agent runs). | `git status` | Risk of loss; no CI on it. |
| 8 | **Retries mask flakiness in CI** (`retries: 2`) with no flaky quarantine list. Failure signatures exist in the dashboard, but nothing blocks a test that only passes on retry. | `playwright.config.ts`, `server/failures/` | Flaky tests can stay green. |
| 9 | **Hooks only protect Claude Code sessions.** A person editing files directly bypasses them; `cases:check` and CI catch only part of that (e.g. a case moved to Approved by hand is not detected). | `.claude/settings.json`, `scripts/check-cases.mjs` | Approval integrity relies on review discipline outside Claude Code. |
| 10 | **Jira not connected** yet: `jira-pr-status.yml` and `jira-sync` are inactive. | Workflow `if:` conditions | The documented board flow is untested in practice. |

---

## Part C · Recommendations (not implemented)

| Priority | Recommendation | Addresses |
|---|---|---|
| High | Add an **API layer** (`src/api/` clients on Playwright's `request` fixture) for data setup/cleanup and contract-level checks; keep UI tests for journeys. | 1, 2 |
| High | Set aside a **case review cadence** (e.g. a weekly Test Lead session in Requirement Studio) to move Draft cases to Approved. | 3 |
| High | **Commit and PR the dashboard v2 work**, and add a `dashboard` job to `quality-gates.yml` (`npm run dashboard:typecheck`, `dashboard:lint`, `dashboard:test`). | 5, 7 |
| Medium | Fix CI inconsistencies: remove the `auth.setup.ts` comments, generate the `runByFeature` choices from `tests/` folders (or a free-text input validated like `_run-playwright.yml`). | 4 |
| Medium | Add a **flaky gate**: fail or flag tests marked `flaky` in the JSON/Allure output, and keep a quarantine list reviewed in the dashboard. | 8 |
| Medium | Extend `cases:check` to compare case status with the dashboard's approval record (or a signed `Approved:` line) so hand-edited approvals are detected in CI. | 9 |
| Medium | Request a **dedicated test tenant / seeded data** from the app team, or an API to reset state, so data-changing tests can run in every browser. | 2 |
| Low | Host the dashboard (or move its DB to a shared store) when more than one person approves. | 6 |
| Low | Connect the Jira project and run one Jira-key requirement end-to-end to prove Gates 5–6. | 10 |
| Low | Add `data-testid` attributes in the app (the config already sets `testIdAttribute`). | Locator stability |
