# 10 · QA Command Center dashboard architecture

The QA Command Center lives in [`dashboard/`](../../dashboard/) with its own `package.json`. It is a **local** web app
(default `http://127.0.0.1:4317`) that reads the repository, the Playwright/Allure output, the agent event log, git,
GitHub and Jira, and records people's decisions. Its detailed manual is [`dashboard/README.md`](../../dashboard/README.md);
this document is the architecture view, checked against the code.

> Status legend: **Implemented** · **Partially implemented** · **Not implemented** · **Cannot be verified**.
> The whole of dashboard v2 (Requirement Studio, agent runs, proposals) is on the `dashbaord` branch and was
> **uncommitted** when this was written.

---

## 1. Technology

| Layer | Technology | Where |
|---|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4, lucide icons, shadcn-style primitives | [`dashboard/web/src/`](../../dashboard/web/src/) |
| Routing | Hash router (`#/cases?status=Draft`), filter state in the URL | [`web/src/lib/router.ts`](../../dashboard/web/src/lib/router.ts) |
| Backend | Node.js ≥ 22.18 running TypeScript directly, Express 5 | [`dashboard/server/`](../../dashboard/server/) |
| Database | SQLite through Node's built-in `node:sqlite` (`DatabaseSync`), file `.dashboard/qa.db` | [`server/db/index.ts`](../../dashboard/server/db/index.ts) |
| Live updates | Server-Sent Events (`GET /api/events/stream`), `EventSource` in the browser | [`server/routes/agents.ts`](../../dashboard/server/routes/agents.ts), [`web/src/lib/live.tsx`](../../dashboard/web/src/lib/live.tsx) |
| Document parsing | `unpdf` (PDF text), `mammoth` (DOCX raw text) | [`server/requirements/extract.ts`](../../dashboard/server/requirements/extract.ts) |
| Tests | Vitest (server + jsdom web tests), 39 files / 322 tests at last run | [`dashboard/test/`](../../dashboard/test/) |

Entry point: [`server/index.ts`](../../dashboard/server/index.ts) opens the DB (applies migrations), starts the
test lister, the **event collector**, the **run ingestor**, builds the Express app ([`server/app.ts`](../../dashboard/server/app.ts)),
and starts a second, read-only **reports server** on port + 1 ([`server/reports-app.ts`](../../dashboard/server/reports-app.ts))
so generated HTML reports run on their own origin.

---

## 2. Component and data-flow diagram

```mermaid
flowchart LR
  subgraph Repo["Repository (source of truth)"]
    TC[test-cases/**.md]
    TP[test-plans/REQ-*.md]
    RQ[requirements/REQ-*.md]
    SP[tests/**.spec.ts]
    AR[allure-results/]
    GIT[(git)]
  end
  subgraph CC["Claude Code"]
    HK[.claude/hooks/agent-events.mjs]
  end
  SPOOL[.dashboard/events/*.jsonl]
  HK -->|append JSON lines, async| SPOOL

  subgraph Server["dashboard/server (Express)"]
    COL[agents/collector.ts]
    ING[runs/ingest.ts]
    LST[repo/test-list.ts<br/>playwright --list]
    LC[lifecycle/sync.ts + stages.ts]
    REV[lifecycle/reviews.ts<br/>automation/review.ts]
    RUN[runs/runner.ts<br/>guarded Run tests]
    AGR[agent-runs/manager.ts<br/>claude -p, dontAsk]
    CI[ci/import.ts + ci/auto-sync.ts]
    GH[external/github.ts]
    JI[external/jira.ts]
    REL[release/release.ts]
    MAN[manual/manual.ts]
    SSE[/api/events/stream SSE/]
    DB[(SQLite .dashboard/qa.db)]
  end
  SPOOL --> COL --> DB
  AR --> ING --> DB
  SP --> LST
  TC & TP & RQ --> LC --> DB
  REV -->|writes Status / Approved lines, git add| TC & TP & GIT
  RUN -->|npx playwright test| AR
  AGR -->|spawns Claude Code| CC
  CI -->|GET only| GHAPI[(GitHub API)]
  GH -->|GET only| GHAPI
  JI -->|GET only| JAPI[(Jira API)]
  CI & GH & JI --> DB
  MAN & REL --> DB
  DB --> SSE --> UI[React UI<br/>dashboard/web]
  UI -->|JSON API, same-origin| Server
```

---

## 3. Backend modules

| Module | Responsibility | Status |
|---|---|---|
| [`server/security.ts`](../../dashboard/server/security.ts) | `hostGuard` (Host header must match), `tokenGuard` (required token when listening beyond localhost), `writeGuard` (writes must be same-origin `application/json`), security headers | Implemented |
| [`server/auth/users.ts`](../../dashboard/server/auth/users.ts), [`permissions.ts`](../../dashboard/server/auth/permissions.ts) | Accounts (scrypt hashes), sessions (cookie, SHA-256 stored), lockout after 5 failures for 5 min, roles and permissions | Implemented |
| [`server/agents/`](../../dashboard/server/agents/) | Ingest agent events, project them into workflows / agent executions / tool executions / approvals | Implemented |
| [`server/runs/`](../../dashboard/server/runs/) | Snapshot `allure-results/` into run history; guarded runner; queries | Implemented |
| [`server/ci/`](../../dashboard/server/ci/) | Import GitHub Actions artifacts (in memory, size-limited ZIP reader); hourly scheduled refresh + import | Implemented |
| [`server/external/`](../../dashboard/server/external/) | GitHub and Jira readers (GET only, token never sent to artifact storage) | Implemented |
| [`server/requirements/`](../../dashboard/server/requirements/) | Requirement Studio: create from file / text / Jira, versions, extracted text | Implemented |
| [`server/lifecycle/`](../../dashboard/server/lifecycle/) | 14-stage lifecycle, sync from files and agent runs, reviews, change requests, plan/case versions | Implemented |
| [`server/automation/`](../../dashboard/server/automation/) | Changeset of generated code, quality runs (typecheck, lint, format, cases, line scan), code review decisions | Implemented |
| [`server/agent-runs/`](../../dashboard/server/agent-runs/) | Agent Execution Manager and proposals | Implemented |
| [`server/builds/`](../../dashboard/server/builds/), [`server/suites/`](../../dashboard/server/suites/) | Builds (commit + dirty fingerprint), Suite Control Center read model | Implemented |
| [`server/manual/`](../../dashboard/server/manual/) | Manual validation: policy, sampling, tasks, results, evidence, reconciliation | Implemented |
| [`server/release/`](../../dashboard/server/release/) | Readiness computation and append-only release decisions | Implemented |
| [`server/failures/`](../../dashboard/server/failures/) | Rule-based failure signatures (never labels "product defect" automatically) | Implemented |
| [`server/notifications/`](../../dashboard/server/notifications/) | Feed always; email/Teams per event only when a Test Lead turns them on | Implemented |
| [`server/trace/matrix.ts`](../../dashboard/server/trace/matrix.ts) | Requirement → case → test → result → change → PR | Implemented |

---

## 4. Database design

Migrations in [`server/db/migrations/`](../../dashboard/server/db/migrations/) run in order at start (`001` … `017`).

| Migration | Tables (main) | Purpose |
|---|---|---|
| 001_init | `agent_event`, `workflow`, `agent_execution`, `tool_execution`, `artifact`, `approval`, `test_run`, `test_result`, `report_artifact`, `failure_signature`, `git_commit`, `pull_request`, `jira_issue`, `audit_event`, `integration_status` | Core schema |
| 002 | `spool_offset`, `ingest_error` | Resume event ingest exactly; keep bad lines |
| 003 | `test_attempt`, `dashboard_run` | Retries per test; runs started from the dashboard |
| 004 / 005 | `ci_run`, `ci_import` | GitHub Actions runs and what was imported |
| 006 | `app_user`, `user_session`, `requirement`, `requirement_version`, `lifecycle_stage` | Accounts and Requirement Studio; **audit log made append-only** |
| 007 | `plan_version`, `case_version`, `review_decision` | Versions by content hash; decisions append-only |
| 008 | `role_permission`, `permission_change`, `change_request` | Adjustable permissions; change requests |
| 009 | `quality_run`, `quality_check`, `quality_run_file`, `code_review_decision` | Code review tied to a passing quality run |
| 010 | `build` | Code identity of each execution |
| 011 | `manual_policy`, `manual_sample`, `manual_task`, `manual_result`, `manual_evidence`, `manual_resolution`, `release_exception` | Manual validation |
| 012 | `run_runtime` | Browser/version/app release per run |
| 013 | `release_decision` | Final release decisions (append-only) |
| 014 | `defect_link`, `notification_rule`, `notification`, `notification_delivery`, `dashboard_setting` | Defects and notifications |
| 015 / 016 | `agent_run`, `agent_proposal` | Dashboard-started agent runs and their proposals (`automation_plan`, `edit`, `case_status`) |
| 017 | `requirement.app_url` (column) | Application URL per requirement: dashboard-started agent and test runs get it as `BASE_URL` |

**Append-only is enforced in SQL**, not only in code: `BEFORE UPDATE` / `BEFORE DELETE` triggers raise errors on
`audit_event`, `review_decision`, `permission_change`, `code_review_decision`, `manual_result`, and others; some
tables (e.g. `change_request`, `manual_sample`) only allow specific columns to change.

---

## 5. How the dashboard receives agent events

```mermaid
sequenceDiagram
  autonumber
  participant CC as Claude Code session
  participant H as agent-events.mjs (async hook)
  participant F as .dashboard/events/YYYY-MM-DD.jsonl
  participant C as EventCollector (server/agents/collector.ts)
  participant DB as SQLite
  participant S as SSE /api/events/stream
  participant UI as Browser (live.tsx)
  CC->>H: hook fires (PreToolUse, PostToolUse, SubagentStart/Stop, Stop, ...)
  H->>H: keep names, paths, durations, statuses, gate Q&A; redact() every string
  H->>F: append one JSON line (never blocks, exit 0)
  C->>F: watch + read new whole lines from stored offset
  C->>DB: insert agent_event (dedupe by id), bad lines -> ingest_error
  C->>DB: projector rebuilds workflow / agent_execution / tool_execution / approval
  C-->>S: emit 'update'
  S-->>UI: event: ... data: {...}
  UI->>UI: affected pages reload their data
```

Design points visible in the code:

- The hook **never talks to the server** ([`.claude/hooks/agent-events.mjs`](../../.claude/hooks/agent-events.mjs)):
  if the dashboard is stopped, events wait in the spool and are read at the next start.
- The hook records **no** prompt text, file contents, command lines or tool output; `QA_DASHBOARD_EVENTS=off` disables it.
- Wiring is in [`.claude/settings.json`](../../.claude/settings.json) on many hook events with `"async": true`.

The same SSE stream carries `runs`, `lifecycle`, `manual`, `notifications` and `agents` events (an `EventEmitter` in
`server/app.ts`), so pages update without polling.

---

## 6. Run history and CI

| Source | How it arrives | File |
|---|---|---|
| Local runs (`npx playwright test`, `npm test`) | `RunIngestor` waits until `allure-results/` is quiet, snapshots it (a `--list` leftover is ignored; re-reading is idempotent by attempt uuids) | [`server/runs/ingest.ts`](../../dashboard/server/runs/ingest.ts) |
| Dashboard "Run tests" | Guarded runner: only Approved/Automated cases, one project, fixed argument list (no shell), data-changing tests excluded unless confirmed, one run at a time | [`server/runs/runner.ts`](../../dashboard/server/runs/runner.ts) |
| GitHub Actions | `Refresh from GitHub` lists runs; `Import` downloads per-browser artifacts and reads only `allure-results/*-result.json` and `environment.properties` in memory. Since Dec 2026 also **hourly + at start** while the server runs (`DASHBOARD_CI_SYNC=off` to stop), audited as "System (scheduled)" | [`server/ci/import.ts`](../../dashboard/server/ci/import.ts), [`server/ci/auto-sync.ts`](../../dashboard/server/ci/auto-sync.ts) |

Each execution is attached to a **build** (commit + fingerprint of uncommitted changes); a run without a known commit
stays "not identifiable" rather than guessed ([`server/builds/builds.ts`](../../dashboard/server/builds/builds.ts)).

---

## 7. Requirement lifecycle and approvals

The lifecycle has 14 stages ([`server/lifecycle/stages.ts`](../../dashboard/server/lifecycle/stages.ts)):

| # | Stage | Owner |
|---|---|---|
| 1 | Requirement upload | Test Lead |
| 2 | Requirement analysis | Test Lead |
| 3 | Planner execution | `playwright-test-planner` (via `/plan-requirement`) |
| 4 | Test plan approval | Test Lead |
| 5 | Test case generation | `test-case-writer` (via `/write-cases`) |
| 6 | Test case approval | Test Lead |
| 7 | Automation generation | `playwright-test-generator` (via `/automate-requirement`) |
| 8 | Code review | Test Lead |
| 9 | Quality validation | system |
| 10 | Build creation | system |
| 11 | CI execution | system |
| 12 | Manual validation | Tester |
| 13 | Result reconciliation | system |
| 14 | Final release approval | Test Lead |

How stages move ([`server/lifecycle/sync.ts`](../../dashboard/server/lifecycle/sync.ts)): only from evidence — an agent
run recorded by the hook for the REQ-ID, the plan file, case files naming the requirement, tests naming approved cases.
A stage cannot be completed before the previous one (409 "must be finished first").

How a decision is recorded ([`server/lifecycle/reviews.ts`](../../dashboard/server/lifecycle/reviews.ts)):

1. The route checks the permission (`plan.decide`, `case.decide`, …).
2. The decision names the **content hash** of the version the person looked at; if the file changed since → 409.
3. In one transaction: append to `review_decision` and `audit_event`, move the stage, write **only** the `Status` /
   `Approved` lines (and the plan's "Review history") into the repository file. If the file write fails, the
   transaction rolls back and files are restored.

**Change requests** ([`server/lifecycle/changes.ts`](../../dashboard/server/lifecycle/changes.ts)) are the only way to
change an approved plan or case from the dashboard: approving one writes a **new** version that is *not* approved
(case → Needs-update, plan → Draft) and sends the lifecycle back to that approval.

**Code review** ([`server/automation/review.ts`](../../dashboard/server/automation/review.ts)): approve requires a
passing quality run on the exact content (sha256 per file), then stages it with `git add`; reject leaves the file;
request changes sends the note back to the agent through the plan's review history. Nothing is committed.

**Agent runs from the dashboard** ([`server/agent-runs/manager.ts`](../../dashboard/server/agent-runs/manager.ts)):
only the four fixed commands, for an existing REQ-ID, when the lifecycle allows; Claude Code runs with
`--permission-mode dontAsk`, a per-command `--allowedTools` list and `--strict-mcp-config` (only the Playwright MCP
server). Any "ask" from the approval hooks is refused, never answered. The generator/healer write their gate questions
as **proposals** (`automation_plan`, `edit`, `case_status`) that a person approves in the dashboard.

---

## 8. Roles and permissions

Roles: `test_lead`, `senior_qa`, `tester` ([`server/auth/permissions.ts`](../../dashboard/server/auth/permissions.ts)).
Defaults (a Test Lead can adjust them in Settings; every change is logged append-only in `permission_change`):

| Permission | Default roles |
|---|---|
| `requirement.*`, `analysis.approve`, `plan.decide`, `case.decide`, `change.decide`, `code.review` | Test Lead |
| `release.approve`, `release.exception`, `manual.policy`, `manual.assign`, `manual.resolve`, `notifications.manage`, `permissions.manage` | Test Lead |
| `quality.run`, `review.comment`, `agents.start`, `ci.import`, `integrations.sync` | Test Lead, Senior QA |
| `manual.execute`, `defect.link`, `change.request`, `runs.start` | all three roles |

Permissions are checked **on the server** (`guardAction` / route checks); the UI only hides what a role cannot do.
Before the first account exists, the v1 actions work without sign-in (backwards compatibility); once one exists they
require it. Accounts are created only from the command line (`npm run dashboard:users`).

---

## 9. Manual validation and release

- **Manual validation** ([`server/manual/manual.ts`](../../dashboard/server/manual/manual.ts)): the Test Lead's policy
  samples `ceil(eligible × percent / 100)` Approved/Automated cases marked `Criticality: Critical`; only the assignee
  records results with evidence; the automation result is hidden from the tester until they record theirs; a task's
  status is derived from its latest result vs the latest automation result, so a later run can create a mismatch.
- **Release** ([`server/release/release.ts`](../../dashboard/server/release/release.ts)): readiness is computed from
  records. States: NOT READY / PENDING / APPROVED / REJECTED / OUTDATED. An approval is accepted only while the server
  computes READY FOR RELEASE, holds for that build only, and a green CI run alone is never an approval.

---

## 10. Traceability chain

| Link | Evidence used |
|---|---|
| Requirement → Test plan | `test-plans/<REQ-ID>.md` |
| Requirement → Test cases | the case's `Requirement:` field |
| Case → Approval | `Status` / `Approved` lines + `review_decision` rows |
| Case → Automation | case ID at the start of a test title (`'AUTH-02 ...'`) in the Playwright test list |
| Automation → Execution | `test_result` rows from local runs and imported CI runs |
| Execution → Build | `build` (commit + dirty fingerprint) |
| Change → PR | git history and GitHub merge messages |
| Build → Release | `release_decision` for a requirement/build |

[`server/trace/matrix.ts`](../../dashboard/server/trace/matrix.ts) states the rule: *every link comes from something
written down; nothing is guessed.*

---

## 11. Frontend

- 24 page components in [`web/src/pages/`](../../dashboard/web/src/pages/); the menu is defined in
  [`web/src/nav.ts`](../../dashboard/web/src/nav.ts). Nine core pages are shown by default; ten specialist pages are
  flagged `advanced` and appear with **Show all pages** ([`web/src/App.tsx`](../../dashboard/web/src/App.tsx)).
- Data access through `useApi` / `apiPost` ([`web/src/lib/api.ts`](../../dashboard/web/src/lib/api.ts)); sign-in state
  in [`web/src/lib/auth.tsx`](../../dashboard/web/src/lib/auth.tsx); live reloads with `useRunsReload` etc. in
  [`web/src/lib/live.tsx`](../../dashboard/web/src/lib/live.tsx).

---

## 12. Gaps and limits (facts)

| Item | Status |
|---|---|
| Runs on one machine; GitHub cannot push to it, so CI data arrives only while it runs (catch-up at start) | By design |
| No hosted / multi-user deployment; listening beyond localhost requires `DASHBOARD_TOKEN` | Partially implemented |
| Jira data refreshes only on click; no Jira project connected yet | Partially implemented |
| Dashboard tests/typecheck/lint are not part of the root CI gates | Not implemented in CI |
| v2 code is uncommitted on the `dashbaord` branch | Cannot be verified in CI |
