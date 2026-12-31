# 01 — Project overview

> Part of the framework architecture set in `docs/framework-architecture/`. Facts in this file were read from the
> repository on 2026-12-30. Counts change as cases and tests are added.

## What this project is

An end-to-end test automation framework for **ASL Procure-to-Payment** (a Next.js web app, default
`https://p2p.dnt.publicvm.com`, configurable with `BASE_URL`). It is built on:

| Piece | What it is here | Where |
|---|---|---|
| Playwright + TypeScript | Test runner, browsers, assertions; strict TypeScript, no build step (`tsc --noEmit` only) | [playwright.config.ts](../../playwright.config.ts), [tsconfig.json](../../tsconfig.json) |
| Page Object Model | 6 page classes + 4 components + 1 multi-role "flows" class | [src/pages/](../../src/pages/), [src/flows/p2pFlows.ts](../../src/flows/p2pFlows.ts) |
| Fixtures | Page objects and signed-in states injected into tests | [src/fixtures/index.ts](../../src/fixtures/index.ts) |
| Plain-English test cases | The source of truth; every test maps to an approved case | [test-cases/](../../test-cases/) |
| AI agents (Claude Code) | 4 sub-agents + 6 slash commands that draft cases, plans, code and fixes | [.claude/agents/](../../.claude/agents/), [.claude/commands/](../../.claude/commands/) |
| MCP server | **Playwright's own** test MCP server (`playwright run-test-mcp-server`), not a custom server | [.mcp.json](../../.mcp.json) |
| Approval gates | Claude Code hooks + git pre-commit hook + GitHub "Quality gates" workflow | [.claude/hooks/](../../.claude/hooks/), [.githooks/pre-commit](../../.githooks/pre-commit), [.github/workflows/quality-gates.yml](../../.github/workflows/quality-gates.yml) |
| Jira | Node scripts over the Jira REST API (fetch requirement, comment results, move cards) | [scripts/jira-*.mjs](../../scripts/) |
| CI/CD | 8 GitHub Actions workflows, one reusable runner | [.github/workflows/](../../.github/workflows/) |
| Reporting | List/GitHub, HTML, JUnit, Allure, a custom traceability reporter, email, Teams, Google Sheets | [playwright.config.ts](../../playwright.config.ts), [scripts/](../../scripts/) |
| QA Command Center | A separate local web app (Express + React + SQLite) for status, approvals and release | [dashboard/](../../dashboard/) |

## The app under test, in one paragraph

Sign-in has no password: `/login` offers **Sign in as** Requester, Budget Holder, Procurement or Supplier (a
Supplier also picks an organisation), then **Continue**. Internal roles land on `/app/workspace`; a Supplier lands
on the supplier portal `/supplier`. The signed-in role lives in `sessionStorage`, so Playwright's saved storage
state cannot carry it between tests: every test signs in through the form. The app runs on **shared demo data**,
so tests that create or approve records change what everyone sees and never assume fixed counts.

## Numbers (2026-12-30)

| Item | Count | How it was measured |
|---|---|---|
| Test cases in `test-cases/` | 267 (231 Draft, 33 Automated, 2 Approved, 1 Needs-update) | `**Status:**` lines |
| Case priorities | 153 High, 102 Medium, 13 Low | `**Priority:**` lines |
| Spec files | 12 (11 feature specs + `tests/seed.spec.ts`) | `tests/**/*.spec.ts` |
| Distinct tests | 36 including the seed test; 33 distinct case IDs referenced | `playwright test --list --reporter=json` |
| Playwright projects | 5: `chromium` (34 tests), `chromium-isolated` (2), `firefox` (15), `webkit` (15), `mobile-chrome` (15) | same listing |
| Results per daily CI run | 66 = Chromium 36 (34 + 2 isolated) + Firefox 15 + WebKit 15 | daily-regression runs Chromium, Firefox, WebKit |

Firefox, WebKit and mobile run fewer tests because tests tagged `@creates-data` or `@isolated` run in Chromium
only (see [06-playwright-typescript-framework.md](06-playwright-typescript-framework.md#projects)).

## How the pieces fit (summary)

```mermaid
flowchart LR
  R[requirements/*.md<br/>Jira snapshot or doc] --> TC[test-cases/**.md<br/>plain English, Status]
  TC -->|Approved by a person| SP[tests/**/*.spec.ts]
  SP --> FX[src/fixtures] --> PO[src/pages + src/flows] --> BR[Browser<br/>Chromium / Firefox / WebKit]
  SP --> REP[Reporters<br/>HTML, JUnit, Allure,<br/>traceability.md]
  REP --> OUT[Email / Teams /<br/>Google Sheets / Jira comments]
  REP --> DB[QA Command Center<br/>dashboard/]
  AG[Claude Code agents] -.draft.-> TC
  AG -.draft.-> SP
  AG -.MCP tools.-> MCP[Playwright test MCP server] --> BR
  HK[Hooks + pre-commit + CI gates] -.enforce.-> TC
  HK -.enforce.-> SP
```

## What makes it different from a plain Playwright repo

1. **Cases before code.** A test may only be written for a case whose status is `Approved` or `Automated`; a
   hook refuses the edit otherwise ([require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs)),
   and `npm run cases:check` fails the commit/CI when a test points at a missing or unapproved case.
2. **AI drafts, people approve.** Agents never move a case into Approved/Automated/Deprecated by themselves: the
   hook asks the human. The healer only proposes fixes.
3. **Conventions are linted, not just documented.** A custom oxlint plugin ([lint/pom-rules.mjs](../../lint/pom-rules.mjs))
   rejects raw selectors in specs, `new XxxPage()` in specs and CSS/XPath in page objects.
4. **Traceability is generated.** Every run writes `reports/traceability.md` (requirement → case → test → result
   per browser) and Allure labels come from the case files.

## What is not in the repository (so do not claim it)

| Commonly assumed | Status here |
|---|---|
| A custom-written MCP server | **Not implemented.** The repo configures Playwright's built-in test MCP server in `.mcp.json`. |
| API (HTTP) tests | **Not implemented.** All specs are UI tests. The only direct HTTP call is the runtime-info fixture reading the release label from `/login`. |
| Saved login (`storageState`) / auth setup project | **Not implemented, deliberately** (role lives in `sessionStorage`). |
| Agents talking to each other directly | **Not implemented.** Agents are invoked by slash commands in one Claude Code session; they hand over through files (cases, plans, specs). |
| Jira via MCP | **Not implemented.** Jira is reached by Node scripts over REST. |
| Generics/enums in the test code | Enums: **not used** (string-literal unions instead). Generics: only Playwright's own (`base.extend<...>`), no custom generic types. |

## Where to read next

| Topic | File |
|---|---|
| Every folder and file | [02-project-structure.md](02-project-structure.md) |
| Playwright + TypeScript internals with code | [06-playwright-typescript-framework.md](06-playwright-typescript-framework.md) |
| Agents, MCP, validations, CI, dashboard | files 03–14 in this folder |
