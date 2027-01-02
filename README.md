# ASL Procure-to-Payment — Playwright test framework

End-to-end tests for **ASL Procure-to-Payment** (https://p2p.dnt.publicvm.com), written in Playwright +
TypeScript with the Page Object Model, and driven by a **gated agentic workflow** in Claude Code: agents explore
the app and draft work, and a person approves every step before it lands.

## Quick start

```bash
npm install
npx playwright install        # browsers
cp .env.example .env          # BASE_URL is already set; Jira values come later
npm run test:chromium         # runs the seed test
```

## Layout

This is a clean baseline: the framework architecture and the QA Command Center are in place, and the
application-specific page objects, fixtures, specs and test cases have been removed so a new requirement can
start from scratch.

```
src/
  pages/            BasePage (the class your page objects extend); components/ for shared widgets
  fixtures/         index.ts — the @fixtures contract, over the runtime-info worker fixture
  data/users.ts     the four roles: Requester, Budget Holder, Procurement, Supplier (+ organisation)
  utils/            parseMoney ("€29,700.00" -> 29700), dates, titles, step, logger
tests/              specs, grouped by feature (empty until the first one is written)
test-cases/         plain-English cases (source of truth), see test-cases/README.md
requirements/       requirement snapshots the cases were written from
.claude/            agents, commands, approval hooks, workflow
dashboard/          QA Command Center (own package.json — see dashboard/README.md)
scripts/            cases:check, traceability report, run-by-priority, Jira scripts
```

## Signing in

There are no passwords: the login page has **Sign in as** (a role) and **Continue**. Supplier also chooses a
**Supplier organisation**. In tests:

```ts
import { test, expect } from '@fixtures';
import { users } from '@data/users';

test('AUTH-02 budget holder lands on my tasks', async ({ page }) => {
  await page.goto('/login');
  // ... sign in as users.budgetHolder through a LoginPage fixture you add
});
```

Specs import `test` and `expect` from `@fixtures`, never from `@playwright/test`. No page-object fixtures exist
yet: add each page object under `src/pages/` extending `BasePage`, then register it in `src/fixtures/index.ts`,
which documents the `base.extend` pattern. The app keeps the signed-in role in `sessionStorage`, so there is no
saved login between tests — every test signs in through the form (two steps, no password).

## Test cases first

Every automated test belongs to an **approved** plain-English case in `test-cases/`, and its title starts with
the case ID. Nothing is automated before a person approves the case; `npm run cases:check` and a pre-commit hook
check the mapping.

## Agentic workflow

| Command | For |
|---|---|
| `/agentic-test workspace` | explore a feature in the live app and write cases for what it does |
| `/new-requirement requirements/REQ-01-....md` or `/new-requirement P2P-12` | a new or changed requirement |
| `/heal-tests tests/auth` or `/heal-tests AUTH-02` | failing tests |

Each command stops for approval at every gate: cases → automation plan → code diff → fixes (→ PR → merge for
Jira tickets). See `.claude/workflow/gated-automation.md`.

## Checks

`npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run cases:check` run in the pre-commit hook
and in CI (`quality-gates.yml`).

## QA Command Center (dashboard)

A local dashboard of test cases, coverage, agent activity, test runs (local, and CI runs imported from GitHub
Actions on request), failure intelligence, change impact, traceability, GitHub, Jira and an audit of approvals:
`npm run dashboard:install` once, then `npm run dashboard` → http://127.0.0.1:4317. It reads the repository and never
changes it; the only actions are its confirmed Run tests control and the read-only Refresh / Import buttons. See [dashboard/README.md](dashboard/README.md).

## Jira (later)

The Jira scripts and the PR → board automation are included but switched off until a Jira project exists. To turn
them on: set `JIRA_*` in `.env`, add the repo secrets `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` and the
repo variable `JIRA_PROJECT` (for example `P2P`).
