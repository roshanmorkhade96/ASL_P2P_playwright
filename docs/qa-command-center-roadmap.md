# QA Command Center — Assessment and Implementation Proposal

**Status:** Proposal, awaiting approval
**Date:** 2027-01-02
**Branch assessed:** `master-2` @ `28c4999` (clean working tree)
**Scope:** Response to *MASTER REQUIREMENT — QA Command Center — Complete Agentic QA Lifecycle Platform*, including §20 Global Dashboard Interaction, Filtering and Usability Standard

Every number in Part A was measured against the repository on the date above, not estimated. Commands used are given so they can be re-run.

---

## Contents

1. [Part A — What we have](#part-a--what-we-have)
2. [Part B — What we are building](#part-b--what-we-are-building)
3. [Part C — The roadmap](#part-c--the-roadmap)
4. [Part D — Proposed amendments to the requirement](#part-d--proposed-amendments-to-the-requirement)
5. [Part E — Open decision](#part-e--open-decision)
6. [Appendix — Evidence](#appendix--evidence)

---

## Part A — What we have

### A1. The automation framework: architecture only, zero content

The framework is complete and the test content is empty. This is deliberate — it is the clean baseline created on 2026-12-31 and committed in `0fa4518`.

```
src/config/     env.ts, global-setup.ts
src/data/       users.ts, routes.ts, suppliers.ts, requisitions.ts
src/fixtures/   index.ts (the @fixtures contract), runtime-info.ts
src/pages/      BasePage.ts          <- the only page object
src/utils/      step.ts, logger.ts, money.ts, dates.ts, titles.ts
tests/          seed.spec.ts         <- the only spec
test-cases/     README.md            <- no cases
test-plans/     (does not exist)
requirements/   (does not exist)
```

Current state of the suite:

```
$ npm run cases:check
Test cases: 0  ()
Tests collected (chromium, excl. seed and setup): 0
OK: every test maps to an approved case.
```

**Intact and reusable:**

| Asset | Detail |
|---|---|
| Playwright projects | 5 — `chromium`, `chromium-isolated`, `firefox`, `webkit`, `mobile-chrome` |
| Run policy | CI: 2 retries, 2 workers; trace + video `on-first-retry` in CI, `retain-on-failure` locally |
| Reporting | Allure (with failure categorisation), JUnit, custom traceability reporter |
| Agents | `playwright-test-planner`, `playwright-test-generator`, `playwright-test-healer`, `test-case-writer` |
| Commands | `agentic-test`, `new-requirement`, `plan-requirement`, `write-cases`, `automate-requirement`, `heal-tests` |
| Approval hooks | `require-approved-cases.mjs`, `guard-shell-writes.mjs`, `agent-events.mjs` |
| Scripts | 16, including `case-catalog.mjs`, `check-cases.mjs`, `allure-enrich.mjs`, `traceability-reporter.mjs`, 5 Jira scripts |
| CI workflows | 8 — `quality-gates`, `daily-regression`, `_run-playwright`, `runSmokeSuite`, `runByFeature`, `runspecifictest`, `cron-release-checker`, `jira-pr-status` |
| Code contracts | `@fixtures` / `@pages` / `@data` / `@utils` path aliases; custom oxlint POM rule plugin |

**Read this as: the machine is built, the fuel tank is empty.**

### A2. The dashboard: large, and read-or-approve only

| Measure | Value |
|---|---|
| Pages | **25** |
| API endpoints | **120** (79 GET, 41 POST) |
| Server LOC | 22,087 |
| Web LOC | 18,543 |
| Database tables | **55** |
| Migrations | 20 (`001_init.sql` … `020_shared_data_policy.sql`) |
| Immutability triggers | **32** |
| Lifecycle stages | 14, with statuses `pending / running / waiting_approval / completed / failed / blocked / skipped` |

#### The finding that defines this programme

Of the **41 write endpoints**, every one falls into five groups:

- **Approve / decide** — plan, cases, code changes, change requests, agent proposals, release decisions, permissions
- **Start / cancel** — runner, agent runs, quality runs
- **Sync / import** — GitHub, Jira, CI
- **Record** — manual evidence, results, exceptions, defect links
- **Create a requirement** — `POST /api/requirements`

**Not one endpoint creates or edits a test case, a test plan's content, or a suite.**

Suites are not even an entity. `suitesView(db, root, cases)` in `dashboard/server/suites/suites.ts:300` *derives* suites by grouping case files by feature. There is no `suite` table among the 55, and `dashboard/server/routes/suites.ts:1` documents itself as read-only.

So today the dashboard is a **governance and observation layer over files that Claude Code writes.** The requirement's goal — control everything from the dashboard — is not an enhancement of that layer. It is the missing half of the product.

### A3. §20 readiness — the foundation is better than expected

| Capability | State | Evidence |
|---|---|---|
| Shared table primitive | **Present** — 57 usages, one component | `dashboard/web/src/components/ui/primitives.tsx:112-136` |
| Validated query parameters | **Present** — `q`, `qEnum`, `qDate`, `qInt`; 41 call sites across 12 of 14 route files | `dashboard/server/http.ts:16-47` |
| Date-range filtering | **Present** — `qDate from` / `to` on 5 endpoints | |
| Result capping | **Partial** — `limit` on 14 endpoints; **no `offset`, no total count** | |
| Server-side sorting | **Missing** — zero `sort` / `order` parameters anywhere | |
| Generic filter layer | **Missing** — cases-only; `filterCases(cases: CaseReview[], …)`, `areaOf('AUTH-02')` | `dashboard/web/src/lib/casesFilter.ts` |
| Shareable filtered URLs | **Partial** — hash router parses `#/cases?status=Draft`, wired to one page | `dashboard/web/src/lib/router.ts:1` |
| Saved views | **Missing** — no `saved_view` or `user_pref` table | |
| Accessibility | **Largely present** — 184 `aria-label`, 198 `aria-hidden`; `role=alert` (33), `region` (11), `status` (8), `dialog` (7), `tablist` (2) | |

Parameters actually read today, by frequency: `limit` (14), `from`/`to` (5 each), free-text `q` (4), `status` (3), then single uses of `workflow`, `kind`, `agent`, `branch`, `source`, `sha`, `project`, `path`, `role`, `category`, `trigger`, `state`.

**Conclusion:** the §20 foundation itself is approximately **one week**, not a month. The server already has typed, validated, bounded parameter parsing including date ranges; the client already has one shared table component and a parameter-aware router. What is missing is generalisation, `offset`/total/`sort`, and saved views. Phase 2 carries the page consolidation of C5 alongside it, which adds to the estimate but reduces the number of surfaces §20 must be applied to.

### A4. Navigation: 20 menu items, with measurable duplication

`dashboard/web/src/pages/` holds 25 files, but only 21 are routed and only **20 appear in the menu**. Four are components living in the wrong folder:

| File | Lines | Actually renders inside |
|---|---|---|
| `RequirementLifecycle.tsx` | 1,309 | Requirements, CodeChanges |
| `Executive.tsx` | 510 | Overview |
| `ChangeRequests.tsx` | 384 | Requirements, RequirementLifecycle |
| `Defects.tsx` | 208 | Overview, Traceability |

Of the 20 menu items, **10 are marked `advanced: true`** and are hidden unless "Show all pages" is enabled, so the default menu is 10. The perception of too many pages comes from that toggle being on — but there is genuine duplication underneath, measurable in the API calls each page makes:

| Overlap | Evidence |
|---|---|
| **Three agent pages** | Agent Execution Manager reads `/api/agent-runs`; AI Agent Operations reads `/api/agents`; Agent Workflow Timeline reads `/api/agents` **and** `/api/workflows`. Two read the same endpoint, and `AgentRuns.tsx:1-2` states the split is by *how the run was launched* — dashboard versus Claude Code — which is an implementation detail, not a user's mental model. |
| **GitHub Activity vs Build & CI** | `/api/github` + `/api/repo/activity` against `/api/builds*` + `/api/ci/overview`. Both answer "what happened in the repo and CI". |
| **Reports vs Overview** | Reports reads `/api/analytics/runs`, `/api/analytics/agents`, `/api/reports`. `Executive.tsx` — embedded at the top of Overview — already shows KPI cards, feature health, the last 10 builds and quality analytics. The same content twice. |
| **Change Impact** | `/api/impact` + `/api/repo/activity`. "Which tests does this change affect" is a question asked while reviewing a change, and CodeChanges already embeds the requirement context. |
| **Notifications** | 213 lines of "which events notify whom" — configuration, not a destination. |

Phases 3 and 4 add a suite builder, a case editor and a plan composer. Left alone, the menu grows from 20 to roughly 25. Consolidated first, it ends at about 15.

### A5. Known defects carried in

#### Dashboard test suite: 30 failing, fully diagnosed

```
Test Files  10 failed | 30 passed (40)
     Tests  30 failed | 309 passed (339)
  Duration  65.57s
```

| Cause | Count | Detail | Fix |
|---|---|---|---|
| **Year rollover** | **25** | `POST /api/requirements/REQ-2027-001/cases/decision -> 400 {"error":"choose 1-200 cases"}`. `dashboard/test/lifecycle-helpers.ts:94` hardcodes `REQ-2026-001`; `dashboard/server/requirements/store.ts:180` generates `REQ-${year}-`, so no case ID matches and the decision body arrives empty. | Parameterise the year in the fixture |
| **Stale migration assertion** | 1 | `dashboard/test/api.test.ts:91` expects `schema: '017_requirement_app_url.sql'`; the head migration is `020_shared_data_policy.sql`. | Assert the head dynamically |
| **Broken by the clean baseline** | 1 | `security.test.ts > allows specs, page objects and case files inside the repository` expects `src/pages/LoginPage.ts`, deleted in `0fa4518`. | Repoint at a file that exists |
| **Ambiguous DOM query** | 1 | `dashboard/test/web/lifecycle.test.tsx:204` — `getByText('Critical')` matches multiple elements. | Scope the query |
| **Downstream of the rollover** | 2 | `expected 'pending' to be 'waiting_approval'` / `'completed'` in `lifecycle` and `manual`. | Resolved by the first fix |

Concentration: `lifecycle.test.ts` (6), `automation.test.ts` (6), `suites.test.ts` (4), `pull_requests.test.ts` (4), `governance.test.ts` (3), `manual.test.ts` (2), `agent-runs.test.ts` (2), one each in `web/lifecycle.test.tsx`, `security.test.ts`, `api.test.ts`.

**Process signal, not just a bug.** Migrations 018, 019 and 020 all shipped while `api.test.ts` asserted migration 017. The suite has been red long enough that nobody reads it. Repairing it is half a day; keeping it repaired requires wiring it into `quality-gates.yml`.

#### Other known issues

| Issue | Status |
|---|---|
| **Intermittent execution unreliability** | One observed hang of 8+ minutes against a reproducible 55s run (the test itself 4.7s, ~47s fixed overhead). Two orphaned `run-test-mcp-server` processes were alive during the hang. Resource contention is the leading hypothesis and is **unproven**. |
| **Jira** | Configured (`roshan-morkhade.atlassian.net`) but integration status reads *not checked*. Issue-creation permission is unproven. `CLAUDE.md` still says "not set up yet" and is stale. |
| **Agent cost** | One `/automate-requirement` run cost **$3.07** and took 47 minutes. No budget, quota or concurrency limit exists anywhere. |

---

## Part B — What we are building

Three capabilities the dashboard cannot perform today, in priority order, plus one cross-cutting standard.

### B1. Author content
Create suites, write and edit test cases and plans, add and remove tests from a plan. This is the largest gap and the one the requirement's goal depends on most directly.

### B2. Orchestrate and observe execution
Trigger CI from the dashboard, ingest results, produce per-run Allure reports, surface evidence (screenshots, video, trace, logs) per test.

### B3. Close the loop
Self-healing proposals for failing tests; defect creation in Jira from a failure, linked to the execution.

### B4. Cross-cutting: §20 interaction standard
Search, filtering, sorting, pagination, bulk actions and saved views — applied uniformly, not requested page by page.

---

## Part C — The roadmap

### C1. Principle

**Reliability → foundation → content → machinery that reasons about content.**

The requirement's §16 ordering builds failure-investigation machinery (evidence, self-healing, Jira defects) before the content that produces failures. With 0 test cases and 0 specs in the repository, those phases cannot be validated when they are built. This ordering corrects that.

### C2. §20 is not a phase

§20 was written precisely because filtering had to be requested page by page. Scheduling it last guarantees eight phases ship without it, and retrofitting interaction onto pages built without it costs more than building it in.

Instead: **one foundation slice early (Phase 2), plus a completion rule in §17.**

> **Proposed §17 addition** — Any page that renders a list must implement the applicable subset of §20.1 before its phase is considered complete. A phase is not done when its pages work; it is done when its pages are operable.

### C3. Phases

| # | Phase | Why here | Key deliverables |
|---|---|---|---|
| **0** | **Assessment** *(no code)* | Everything downstream is scoped by it | Deliverables A–G; **§20.11 interaction matrix with an effort column**; reliability reproduction and failure inventory; Jira verification; migration/rollback plan |
| **1a** | **Repair the dashboard suite** | Cannot build 8 phases on a red suite. Fully diagnosed — approx. half a day | Parameterise the fixture year; assert the migration head dynamically; repoint the security fixture; disambiguate the `Critical` query; **wire `dashboard:test` into `quality-gates.yml`**. Target 339/339 |
| **1b** | **Execution reliability** | Blocks everything; the genuinely open item | Scoped by Phase 0's reproduction. Expected areas: MCP process lifecycle, worker/browser contention, the ~47s fixed overhead |
| **2** | **§20 interaction foundation + page consolidation** | Every later phase adds list pages, and consolidating first means building §20 once per surface instead of twice | **§20:** generic `DataTable` built on the existing `Table` primitive; filter/sort layer extracted from `casesFilter.ts`; `offset` + total count + `sort` added to the existing `q*` helpers; URL-parameter binding via the existing hash router; `saved_view` table (migration 021); port Test Cases and Runs as proof; fold in the ambiguous-`Critical` fix here rather than twice. **Consolidation:** 20 menu items to 14 (see C5); move the four misplaced page components into `components/`; split `Overview.tsx` before merging trends into it |
| **3** | **Suite management** | The primary original ask; nothing depends on it, much depends on having suites | `suite` and `suite_case` tables; full CRUD API; suite builder UI (name, description, tags, owner, membership); replaces derived-only suites while keeping feature grouping as a default view |
| **4** | **Case and plan authoring** | Produces the content every later phase reasons about | Bidirectional `case-catalog.mjs` with a **canonical formatter and round-trip stability tests** (parse → render → parse must be stable); case editor; plan composer; add/remove tests from a plan; **the commit model decision (Part E)** |
| **5** | **CI orchestration + per-run Allure** | Needs suites (3) and tests (4) to orchestrate | Trigger workflows from the dashboard; ingest results; per-run Allure report per execution; **retention policy ships with this phase, not Phase 9** |
| **6** | **Evidence and reporting** | Needs runs producing artifacts | Screenshots, video, trace and logs surfaced per test; downloadable reports; report history |
| **7** | **Helper Agent / self-healing** | Needs a real suite producing real flakiness — unprovable against 0 tests | Proposal-only healing, human review of every proposal, isolated branch, never pushed to master |
| **8** | **Jira defects** | Needs failures worth filing, and Phase 0's Jira verification | Defect creation from a failure, linked to the execution; status sync |
| **9** | **Production readiness and UX** | Audit, not build | §20 compliance sweep across all 25 pages; accessibility audit; performance; backup and restore |

### C4. Differences from the requirement's §16 ordering

| Item | §16 | Proposed | Reason |
|---|---|---|---|
| Suite management | 6 | **3** | The primary ask, and a prerequisite for CI orchestration |
| Case / plan authoring | 7 | **4** | Produces the content phases 5–8 operate on |
| §20 interaction standard | *(not scheduled)* | **2** + a §17 rule | Foundation for every list page built afterwards |
| Evidence and reporting | 2 | **6** | Cannot be validated with no tests producing artifacts |
| Self-healing | 4 | **7** | Needs a real suite with real flakiness |
| Jira defects | 5 | **8** | Needs failures, and Jira verification first |
| Allure retention | 8 | **5** | Ships with the phase that creates per-run reports |

### C5. Page consolidation (part of Phase 2)

Twenty menu items become **fourteen**. Each merge is justified by duplicated data sources rather than by taste; see A4 for the evidence.

| # | Change | Menu items saved | Rationale |
|---|---|---|---|
| 1 | **Agent Execution Manager + AI Agent Operations + Agent Workflow Timeline → one "Agent Activity" page** | 2 | Two of the three read the same endpoint, and the split is by how a run was launched. Replace with one page, a "started from" filter and a per-run timeline drawer |
| 2 | **GitHub Activity → tab on Build & CI Intelligence** | 1 | Same domain; its `/api/integrations` read belongs in Settings |
| 3 | **Change Impact → tab on Code Changes & Review** | 1 | The question is asked while reviewing a change, where the context already is |
| 4 | **Reports & Analytics → "Trends" tab on Overview** | 1 | Overview already renders quality analytics and build trends through `Executive.tsx` |
| 5 | **Notifications → tab in Settings; the feed moves to a header bell** | 1 | Rules are configuration, not a destination |
| — | **Pull Requests: kept standalone** | 0 | Shipping is a distinct action under a distinct permission (`pr.create`). Folding it into review is how something gets pushed that was only meant to be approved |

**Kept as-is:** Overview, Requirement Studio, Test Case Management, Suite Control Center, Manual Validation, Code Changes & Review, Pull Requests, Test Execution Center, Build & CI Intelligence, Failure Intelligence, Agent Activity, Traceability & Jira, Audit & Approvals, Settings & Integrations.

Two that look mergeable and are not:

- **Failure Intelligence** resembles a lens on the Test Execution Center, but failure triage is a different task from watching a run, and Phase 7 builds on it.
- **Audit & Approvals** must stay visibly separate. §2.3 makes audit records immutable; burying them inside Settings weakens that signal.

#### Result

| | Now | After Phase 2 |
|---|---|---|
| Menu items | 20 | **14** |
| Hidden behind "Show all pages" | 10 | **0** — the `advanced` tier can be retired, removing a mode where the app has two navigations |
| Files in `pages/` | 25 | ~15, with 4 moved to `components/` |

#### Constraints

1. **Keep the old routes as redirects.** The hash router makes this cheap, and `#/github`, `#/reports`, `#/impact` and `#/notifications` may be bookmarked.
2. **Merging pages must not merge permissions.** Tabs hide independently; the server check is unchanged. `pr.create` is not `code.review`.
3. **Split `Overview.tsx` first.** It is already 918 lines plus 510 embedded from `Executive.tsx`; merging 462 more lines of Reports into it without decomposing makes the largest file worse.
4. **Sequencing matters.** Done before Phases 3 and 4 add the suite builder, case editor and plan composer, the menu ends at about 15 rather than 25.

---

## Part D — Proposed amendments to the requirement

| § | Amendment | Reason |
|---|---|---|
| **20.4** | Define "large dataset": client-side filtering below approximately 500 rows, server-side above, decided per endpoint with the observed row count recorded. | Every collection is currently empty. Premature server-side filtering across 25 pages is large API surface for no benefit. |
| **20.6** | Add: *hiding a control is presentation, not enforcement; the server-side permission check remains regardless.* | Otherwise a permission gets "fixed" by hiding a button. |
| **20.8** | Soften "reuse existing components". `filterCases` is typed to `CaseReview[]` and `areaOf` parses case-ID prefixes. This is **extract-and-port**, not reuse. | So the refactor is budgeted rather than assumed free. |
| **20.9** | Promote *"prevent stale responses from overwriting newer filter results"* from a bullet to a testable acceptance criterion. | It will certainly occur and is easy to miss in review. |
| **20.7** | Ship the saved-view mechanism; seed the six example presets once the underlying data exists. | All six examples depend on data not yet present. |
| **9 / 16** | Move Allure retention into the phase that creates per-run reports. | Unbounded local storage growth otherwise. |
| **17** | Add an **agent cost and concurrency budget**. | One `/automate-requirement` run cost $3.07 / 47 minutes. A UI button makes that cheap to fire repeatedly. |
| **17** | Add the §20 completion rule (C2 above). | Prevents §20 being deferred phase by phase. |
| **18** | Add non-functional targets: acceptable flake rate, time from CI completion to report availability, SSE reconnect window. | §18 is currently binary and unmeasurable. |
| **6.4** | Require a reproduction and a failure inventory as Phase 0's exit criterion before Phase 1b scope is fixed. | §6.4 lists 17 areas with no reproduction; as written it is unbounded and gates everything. |

---

## Part E — Open decision

### Who commits?

§2.1 states the platform is dashboard-authored and Git-persisted. §17.5 states Git remains the source of truth. §11 states nothing is pushed to master. But the document never states **what happens after the dashboard writes a file** — and the dashboard today explicitly never commits or pushes (the Pull Requests page requires reviewed code to be committed first).

Leaving authored files uncommitted recreates precisely the dirty-tree condition cleaned up on 2026-12-31: 42 stray artifacts and 12 half-staged deletions that nobody could reason about.

| Option | Behaviour | Assessment |
|---|---|---|
| **A. Stage only** | Dashboard writes and `git add`s; a person commits | Closest to today; tree still dirty between approvals |
| **B. Auto-commit to a working branch** | One commit per approved change request, on a non-master branch | **Recommended.** Auditable, reversible, never dirty, satisfies §17.5 and §11 |
| **C. Open a PR per change** | Dashboard creates a branch and PR per approved change | Heaviest; high friction for single-case edits |

**This must be settled before Phase 4.**

---

## Appendix — Evidence

### Commands used

```bash
# Framework inventory
find src tests test-cases -type f | sort
npm run cases:check

# Dashboard scale
find dashboard/server -name "*.ts" | xargs wc -l | tail -1
find dashboard/web/src -name "*.ts*" | xargs wc -l | tail -1
ls dashboard/server/db/migrations
grep -rhoE "CREATE TRIGGER [a-z_]+" dashboard/server/db/migrations | wc -l

# Endpoint census (multiline-aware; a plain grep undercounts)
node -e "…scan dashboard/server/**/*.ts for .get|.post|.put|.patch|.delete('…')…"

# Query-parameter usage
grep -rhoE "q(Enum|Date|Int)?\(req, '[a-zA-Z]+'" dashboard/server/routes/*.ts | sort | uniq -c

# Dashboard test suite
cd dashboard && npm test

# Navigation inventory and page overlap
cat dashboard/web/src/nav.ts
grep -rnE "from './pages/" dashboard/web/src/App.tsx
grep -ohE "/api/[a-z-]+(/[a-z-]+)?" dashboard/web/src/pages/<Page>.tsx | sort -u
```

### Key source references

| Claim | Location |
|---|---|
| Suites are derived, not stored | `dashboard/server/suites/suites.ts:300` |
| Suite routes are read-only | `dashboard/server/routes/suites.ts:1-2` |
| Query-parameter helpers | `dashboard/server/http.ts:16-47` |
| Shared table primitive | `dashboard/web/src/components/ui/primitives.tsx:112-136` |
| Cases-only filter layer | `dashboard/web/src/lib/casesFilter.ts` |
| Hash router with parameters | `dashboard/web/src/lib/router.ts:1` |
| Year-rollover fixture | `dashboard/test/lifecycle-helpers.ts:94` |
| Year-based ID generation | `dashboard/server/requirements/store.ts:180` |
| Stale migration assertion | `dashboard/test/api.test.ts:91` |
| Lifecycle stage definitions | `dashboard/server/lifecycle/stages.ts:6-23` |
| Menu definition, 20 items, 10 `advanced` | `dashboard/web/src/nav.ts` |
| Agent-page split by launch origin | `dashboard/web/src/pages/AgentRuns.tsx:1-2` |
| Overview already renders analytics | `dashboard/web/src/pages/Executive.tsx:1-5` |

### Correction recorded

An earlier statement in the assessment conversation — that no dashboard routes read query parameters — was wrong. The grep used missed the `q(req, …)` helper indirection. The corrected finding is in A3: parameters are read in 41 places across 12 of 14 route files, which makes §20 materially cheaper than first reported.

---

*Prepared in response to the MASTER REQUIREMENT. No repository files were modified during the assessment; this document is the assessment deliverable.*
