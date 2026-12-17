# QA Command Center

A local dashboard for this repository: test cases, coverage, integrations, agent activity, test runs and reports,
code changes and their impact, traceability, GitHub and Jira, CI results, failure intelligence, and an audit of
approvals. It **reads** the repository and does not change it: it does not edit test
cases, commit, or approve anything. The one action that does more than read is **Run tests**: it runs only cases you
pick and confirm, and skips tests that change shared demo data unless you include them and confirm (see
[Test runs](#test-runs-phase-4)).

Status: **Phase 7 (CI import, front-end tests, documentation): all planned phases built**. What works now and what is still to come is listed under [Status](#status).

## Start it

From the repository root:

```bash
npm run dashboard:install   # once: installs dashboard/ dependencies (separate from the framework's)
npm run dashboard           # builds the UI and serves everything on http://127.0.0.1:4317
```

For development, `npm run dashboard:dev` runs the API with `--watch` on 4317 and the Vite dev server on
http://127.0.0.1:5173, which forwards `/api` to the API.

| Root script                   | What it does                                                 |
| ----------------------------- | ------------------------------------------------------------ |
| `npm run dashboard`           | Build the UI, then start the server (single startup command) |
| `npm run dashboard:install`   | `npm ci` in `dashboard/`                                     |
| `npm run dashboard:dev`       | API (watch mode) + Vite dev server                           |
| `npm run dashboard:build`     | Build the UI into `dashboard/dist/` (git-ignored)            |
| `npm run dashboard:start`     | Start the server with the last build                         |
| `npm run dashboard:test`      | Vitest: server (API, database, parsing, security, event hook, ingest, CI import) and web components (`test/web/`, jsdom) |
| `npm run dashboard:typecheck` | `tsc --noEmit` for server, web and tests                     |
| `npm run dashboard:lint`      | oxlint (type-aware) with `dashboard/oxlint.config.json`      |

Needs Node.js 22.18 or later (the server runs TypeScript directly and uses the built-in `node:sqlite`).

## Architecture

```
dashboard/
  server/            Express 5 API, run by Node directly (type stripping, no build step)
    app.ts           routes, error handling
    config.ts        reads ../.env (and ../.env.<TEST_ENV>) like src/config/env.ts; host/port/token
    security.ts      Host check, optional token, same-origin JSON writes, file allowlist, CSP
    integrations.ts  integration status and read-only connection checks; redaction of secrets
    db/              node:sqlite + numbered SQL migrations (db/migrations/NNN_name.sql)
    repo/cases.ts    test-cases/**.md via the framework's own scripts/case-catalog.mjs
    repo/test-list.ts  `playwright test --list --reporter=json` (lists tests, runs none)
    repo/git.ts      read-only git (log, status, rev-parse, remote) through execFile, no shell
    metrics/cases.ts case counts and coverage
    agents/          event ingest (collector.ts), projections (projector.ts), read queries (queries.ts)
    routes/agents.ts agent, workflow and live-update (SSE) endpoints
  shared/types.ts    API response types used by server and web
  web/               React 19 + Vite + Tailwind 4, components in the shadcn/ui pattern, Recharts, Lucide
  test/              Vitest
```

- The framework is untouched: no change to `playwright.config.ts`, specs, page objects, hooks or CI. At the root
  only `dashboard:*` scripts and ignore entries were added. The root `npm run lint` ignores `dashboard/`, because CI
  installs only the framework's dependencies; the dashboard has its own lint.
- **Test cases are not copied into the database.** `test-cases/**/*.md` stays the source of truth and is parsed on
  every request with the same parser the approval hook and `cases:check` use, so the three can never disagree.
- The database (`.dashboard/qa.db`, git-ignored) holds what the repository cannot: run history, agent events,
  integration check results and the audit log.

## Agent activity (Phase 3)

Claude Code runs `.claude/hooks/agent-events.mjs` on agent, tool, question and session events (wired in
`.claude/settings.json` with `"async": true`, next to the approval-gate hooks, which are unchanged). The hook:

- never blocks or changes anything: it runs in the background, prints nothing and always exits 0;
- appends one JSON line per event to `.dashboard/events/<UTC date>.jsonl` (git-ignored). If it fails, it writes
  the error message (redacted) to `.dashboard/events/hook-errors.log`;
- works whether or not the dashboard is running: the dashboard reads the files when it starts and every 1.5 s after.

**What is recorded:** subagent start and stop (with token totals from the subagent's transcript), Agent tool calls
(subagent type, the 160-character description, background flag), file writes (repo-relative path only), reads and
searches inside subagents (path and pattern), Playwright MCP calls (navigation URL without query string, test
names, element descriptions), questions asked with AskUserQuestion and the answers, and only these shell commands:
`git commit`, `git push`, `gh pr create`, `gh pr merge`, Playwright test runs (with the commit SHA, PR URL or
pass/fail counts). A prompt is recorded only when it starts `/new-requirement`, `/agentic-test` or `/heal-tests`
(command, Jira key or target).

**What is never recorded:** ordinary prompts, prompts given to subagents, file contents, typed text, evaluated code,
other shell commands and their output, subagent answers. Everything kept is passed through redaction: values of
secret-named variables from the environment and `.env*`, authorization headers, GitHub and Slack tokens,
`token=`/`password=` pairs.

**Off switch:** set `QA_DASHBOARD_EVENTS=off` in the environment Claude Code runs in, or remove the
`agent-events.mjs` entries from `.claude/settings.json`. Past sessions are not backfilled.

**Spool record (v1):** `{ v, id, ts, hook, session, agentId, agentType, tool?, toolUseId?, data }`. The dashboard
validates every line; bad lines are counted in `ingest_error` and shown, never dropped silently. Offsets per file
make ingest resume after a restart; duplicate ids are ignored.

**How statuses are derived** (only from events; nothing is assumed):

| Status                                 | Meaning                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| Execution queued → running → completed | Agent tool called → SubagentStart → SubagentStop (or the Agent tool returned) |
| failed / cancelled                     | the Agent tool call failed / was interrupted                                  |
| unknown                                | started, but the session ended or nothing was heard for 2 h                   |
| Workflow running / waiting approval    | a gated command is in progress / a question is waiting for an answer          |
| waiting user                           | Claude finished its turn                                                      |
| ended / unknown                        | session ended or the next command started / no event for 12 h                 |

A workflow is one gated command run. Agent activity in a session without such a command is grouped as "Session
without a gated command". Gates are recognised from the question wording in `.claude/workflow/gated-automation.md`.
Answers are attributed to "user in the Claude Code session": the hook sees no names, so none are shown.

**Known limits:** the AskUserQuestion response and Agent tool response shapes are not documented; unknown shapes are
recorded as "response not recognised" rather than guessed. Generated files show their git state live (untracked /
modified / staged / committed), which says what happened to them since, not who approved them.

## Test runs (Phase 4)

**Run history.** Every Playwright run writes `allure-results/` (cleared when the next run starts). While the
dashboard is running, it reads that folder every 5 s and records a run once its files have been quiet for 20 s:
results per project, attempts (retries), errors and links to the evidence (screenshot, video, trace, error context).
Runs started in a terminal, an editor or by Claude Code are recorded too. The record is a copy in the database, so
it stays after the folder is cleared; the evidence files do not, and show as "gone" once a later run removes them.

| Shown                 | How it is decided                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Result of a test      | its last attempt; **flaky** when it passed after a failed attempt                                                                                                                          |
| Pass rate             | passed ÷ (passed + failed + broken); skipped tests are left out; "–" when nothing ran                                                                                                      |
| Started by            | **Dashboard** (its own runs, with branch and commit), **Claude Code** (a test run recorded by the agent hook up to 3 min before), otherwise **Local**: branch and commit were not recorded |
| Environment, base URL | `allure-results/environment.properties`, only when it was written during that run                                                                                                          |
| Reports linked to run | a report file written from 1 min before the run started to 10 min after it ended                                                                                                           |

**Test listings are not runs.** Listing tests with the configured reporters (the editor's test panel, the
Playwright MCP `test_list`, `playwright test --list` without `--reporter=json`) writes zero-length "skipped"
results into `allure-results/` and can overwrite `reports/junit.xml`. The dashboard ignores a folder that holds only
such results, ignores them next to real results, and the Reports page flags a JUnit file that looks like a listing.

**Run tests.** On Test Execution Center: pick a project and Approved or Automated cases, **Preview run** (shows the
exact command and the tests it matches), then **Start run**. The safeguards:

- Nothing runs when a page loads. The page shows the plan first; the server plans again on Start and needs an explicit confirmation in the request.
- Only case IDs reach the command, each checked against the case pattern and its status; at most 300 cases. The
  command is a fixed argument list (`node …/@playwright/test/cli.js test --project=… --no-deps --grep=…`), started
  without a shell. The dashboard token is removed from the test process's environment.
- Tests tagged `@creates-data` or `@isolated` are excluded (`--grep-invert`) unless "Include tests that change
  shared demo data" is ticked. Then the plan lists them and Start needs a second confirmation naming exactly those
  tests.
- One run at a time, and none while another run is writing `allure-results/`.
- `--no-deps` skips project dependencies (such as the `chromium-isolated` teardown); run whole suites from a terminal.
- Cancel stops the whole process tree. A run that was active when the dashboard stopped is marked cancelled at the
  next start. Start, cancel and end are written to the audit log.
- Turned off with `DASHBOARD_RUNS=off`, and always off when the dashboard listens beyond 127.0.0.1.

**Reports.** Reports & Analytics lists the report files on disk and when each was written. The Playwright HTML
report and the single-file Allure report open in a new tab from `/reports/playwright/` and `/reports/allure/`.
Those links redirect to a second, read-only server on `DASHBOARD_REPORTS_PORT` (default: dashboard port + 1, so
4318). A different port is a different origin, so a report gets its own browser storage (the Playwright report
needs it) and cannot read the dashboard's data or call its API. `allure-report/` needs its own
server: `npm run allure:open`. Evidence files are served only from `allure-results/` and `test-results/`, only for
artifacts a recorded run references, and only with image, video, trace (download) or text types.

**Known limits:** runs are recorded only while the dashboard is running; a run that finished while it was stopped
is picked up at the next start only if `allure-results/` still holds it. CI runs are imported on request: see
[CI results](#ci-results-from-github-actions-phase-7). Failure grouping: see
[Failures, analytics and audit](#failures-analytics-and-audit-phase-6).

### CI results from GitHub Actions (Phase 7)

**Results from GitHub Actions** on Test Execution Center imports CI runs into the same run history, only when you
click **Import the next 5**. Nothing is imported when a page loads.

- It works from the workflow runs that the last **Refresh** on GitHub Activity listed. For each finished run not seen
  yet, it lists the run's artifacts and downloads the per-browser report artifacts (`daily-chromium`,
  `smoke-firefox`, …). The merged `allure-report` is downloaded only when there is nothing else, and
  `github-pages` never.
- Artifacts are read in memory: only `allure-results/*-result.json` and `environment.properties`, with limits on
  size and entry count. Nothing is written to disk.
- Each workflow run attempt becomes one run, `gha:<run id>:<attempt>`, labelled **GitHub Actions**, with the branch,
  commit, event and actor that GitHub reported, and a link to the Actions page. Results, attempts and retries are
  stored as for local runs, and failures get signatures. Screenshots and traces are not copied: they stay in the
  artifact on GitHub until it expires.
- The token is sent to `api.github.com` only. The artifact download redirects to GitHub's storage, and that
  request carries no token.
- Each run's outcome is remembered: imported, no report artifact, expired, or no results. Those runs are not
  downloaded again. A failed import (network error, missing permission) is tried again next time.
- Every import is audited (`ci.import`).

## Changes, GitHub and Jira (Phase 5)

**GitHub Activity** shows this working copy (branch, ahead/behind the default branch, unpushed commits, uncommitted
files) and recent commits with the files each changed, grouped by framework area. A merge commit lists what its pull
request brought in, and its PR number comes from GitHub's own merge message ("Merge pull request #6 from …"). All of
this is local git: read-only commands, no fetch, so remote numbers are as of your last `git fetch`.

Pull requests (with reviews and requested reviewers) and GitHub Actions runs (with artifact expiry) need
`GITHUB_TOKEN`. They are read only when you click **Refresh from GitHub**: GET requests only, audited, the token never
leaves the server. Only a refresh that succeeded replaces the cached data, which is shown with the time it was read.
Test results inside CI artifacts are **not** imported into the run history yet.

**Change Impact** answers "which tests and cases can this change affect?" for the uncommitted changes, for this branch
since it left the default branch, or for one commit. Every row says why it is listed:

| Level                | Rule                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Changed directly     | the test's own lines changed (lines outside every test, such as imports or `beforeEach`, count for every test in the spec)             |
| Case text changed    | the changed lines fall inside the case's block in its case file                                                                       |
| Uses changed member  | the spec reaches the changed file and names a changed method, locator, fixture or export (or a member that uses one), matched by name |
| Requirement changed  | the changed lines fall in a `## ` section of a requirement snapshot that the case file's header cites                                 |
| Reaches changed file | the spec reaches the file through imports and fixtures, but names none of the changed members                                         |
| Framework-wide       | `playwright.config.ts`, `package.json` dependencies, `tsconfig.json`, `src/config/` or fixture setup changed                        |

The path from a spec to a file follows import statements (tsconfig aliases resolved) and fixtures: the fixture names a
test destructures, the fixtures those depend on, and the page objects they construct. A constructor line resolves to
the property it assigns (`this.continueButton = …`). The automatic `cleanup` fixture builds every page object but calls
them only for tests that track a record, so tests reached only through it are not listed (the report says so).
Changed lines are read from the version the diff describes (the commit, `HEAD` for the branch, the disk for
uncommitted work); the dependency graph is the files as they are now. A change only to npm scripts affects no test.

**Pick these in Run tests** opens the Run tests control with the affected Approved / Automated cases ticked. Nothing
runs until you preview and start it there.

**Traceability & Jira** shows requirement → section → case → test → latest recorded result → last commit that changed
the spec → the pull request that merged it. Every link is written down: the case's `Requirement` field, its case
file's header (`Requirement: REQ-01 — requirements/…md, section "…"`), the case ID at the start of a test title, the
run history, git history and GitHub's merge messages. Gaps listed: Approved cases with no test, Automated cases never
in a recorded run, cases failing in their latest run, tests without a known case. Defects need Jira and are not shown
until it is connected.

Jira uses the same settings as the `jira-*` scripts. A Jira key is looked for in case requirements, branch names,
commit messages and pull requests only with `JIRA_PROJECT` set (without it "P2P-12" looks the same as a case ID); keys
given to `/new-requirement` are always listed. **Refresh from Jira** reads the project's 100 most recently updated
issues and every referenced key (GET only, audited).

## Failures, analytics and audit (Phase 6)

**Failure Intelligence.** Every failed or broken result gets a *signature*. Results with the same signature are the
same failure. Signatures are assigned when a run is recorded, and again at every start, which also backfills older
runs. Grouping and categories are recomputed in full each time, so a rule change or a re-recorded run never leaves
stale counts.

- **Category**: chosen by fixed rules over the error text, with the test's quoted source lines left out. Rules are
  checked in order and the first match wins: network (`net::ERR_*`, `ECONNREFUSED`), environment (browser launch,
  missing executable), locator (`strict mode violation`, `element(s) not found`), timeout, automation code
  (`TypeError`), assertion (`expect(…)`), and unclassified when nothing matches. Each group shows the rule and the
  text it matched. **No rule ever says "product defect"**: that needs a person's triage.
- **Fingerprint**: the first error line with the variable parts removed (path and query of URLs, record numbers,
  amounts, numbers, ids), plus the locator when the error names one. Except for network and environment failures,
  it also includes the repository file where the test failed. The host name is kept as written.
- **Evidence**: lines quoted from the error, never interpreted: the failing source line, `Expected`, `Received`,
  `Locator` and the first `Call log` step.
- **Since**: for each affected test, whether its latest recorded result passed, or whether it has not run since.
- **Failed in some runs, passed in others**: shown with the sequence of results. This is not called flaky: the app,
  the shared demo data or the network may have changed between runs. **Passed after a retry** lists passes that
  needed a second attempt. Local runs have no retries, so this list fills mainly from CI runs.

**Agent analytics** (Reports & Analytics) has one row per agent: executions, success rate, median and average
duration, and tool calls with their failures. It also has a row per tool: calls, failures, calls with no recorded
end, and the latest error. Tokens are added up only over executions that reported them, and the page says how many
did. "unknown" is a subagent whose type the hook event did not name.

**Audit & Approvals** shows three records, each as written and none completed by guesswork:

- **Gate questions and answers**, recorded by the hook from when it was installed; earlier sessions are not read
  back.
- **Case approvals**: the `Approved:` field of each case, verbatim. A name and date are shown only when the field
  has the documented `<name>, <YYYY-MM-DD>` form. The page flags:
  - a case that is Approved or Automated with no approval recorded;
  - a field in another form;
  - a future date;
  - a Draft that has an approval;
  - uncommitted changes to a case file.
- **Dashboard actions**: test runs, connection checks, and Refresh of GitHub or Jira. Filter them by action, source
  and text. The dashboard has no sign-in, so the person is recorded as `dashboard-user`.

Nothing on these pages approves, edits, reclassifies or deletes anything.

## Data sources

| Shown                        | Comes from                                                                  |
| ---------------------------- | --------------------------------------------------------------------------- |
| Cases, statuses, steps       | `test-cases/**/*.md` (live)                                                 |
| Which test automates a case  | `playwright test --list`: a test whose title starts with the case ID        |
| Last change of a case file   | `git log` for that file                                                     |
| Uncommitted case edits       | `git status` (edits waiting for review / `git add`)                         |
| Integration status           | settings present or not; "Connected" only after a real check succeeded      |
| Agents, workflows, approvals | events recorded by `.claude/hooks/agent-events.mjs`                         |
| Test runs, results, evidence | `allure-results/` (see [Test runs](#test-runs-phase-4))                     |
| Report files                 | `playwright-report/`, `reports/`, `allure-report/`, `allure-report-single/` |
| Commits, branches, diffs     | read-only git: `log`, `diff`, `show`, `rev-list`, `for-each-ref`            |
| Pull request of a merge      | GitHub's merge message in the commit subject                                |
| Pull requests, Actions runs  | GitHub REST API, on Refresh only (needs `GITHUB_TOKEN`)                     |
| Jira issues                  | Jira REST API, on Refresh only (needs `JIRA_*`)                             |
| Requirement sections         | `requirements/*.md` `## ` headings and each case file's `Requirement:` line |

The test list is cached until a file under `tests/` or `playwright.config.ts` changes. Listing loads the config
but runs no test and no global setup, so `allure-results/` and the shared demo data are not touched.

## Coverage

**Coverage = Automated ÷ (Approved + Automated) × 100.** Only Approved and Automated cases may be used in a spec, so
they are the eligible set. Draft (not reviewed), Needs-update (waiting for re-approval), Deprecated (retired) and
unrecognised statuses are left out of both sides. Coverage follows the status a person approved. Where the test
list disagrees (a test exists but the case is not Automated, or the case is Automated but no test exists), the
Overview lists it under "Needs attention" instead of counting it either way.

## API

All responses are JSON. Read-only unless marked.

| Endpoint                                          | Returns                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                 | server and schema version                                                                                                             |
| `GET /api/overview`                               | case metrics, coverage, attention items, integrations, recent commits                                                                 |
| `GET /api/test-cases`                             | cases; filters `q`, `status`, `priority`, `feature`, `requirement`, `automation`                                                      |
| `GET /api/test-cases/:caseId`                     | one case: fields, steps, expected, linked tests, file history                                                                         |
| `GET /api/integrations`                           | status per integration (variable names and set/not-set only)                                                                          |
| `POST /api/integrations/:id/check`                | **write (audit only)**: runs a read-only connection test; for `github`, `jira`, `email`                                               |
| `GET /api/repo/commits?limit=`                    | local git history                                                                                                                     |
| `GET /api/repo/file?path=`                        | text of an allowlisted repository file (tests, src, test-cases, …; never `.env`)                                                      |
| `GET /api/audit?limit=`                           | dashboard actions recorded so far                                                                                                     |
| `GET /api/agents`                                 | the four agent cards and the event collector's status                                                                                 |
| `GET /api/agents/:agentId`                        | one agent card                                                                                                                        |
| `GET /api/agents/executions`                      | executions; filters `agent`, `status`, `workflow`, `from`, `to`, `limit`                                                              |
| `GET /api/agents/executions/:id`                  | one execution: tool calls, files written, pages visited, files read                                                                   |
| `GET /api/agents/events`                          | raw events; `workflow`, `since` (seq), `limit`                                                                                        |
| `GET /api/workflows`                              | workflows; filters `jira`, `agent`, `status`, `branch`, `execution`, `from`, `to`                                                     |
| `GET /api/workflows/:workflowId`                  | lifecycle checklist, executions, approvals, files, timeline                                                                           |
| `GET /api/events/stream`                          | Server-Sent Events: `hello`, then `update` after each ingest (id = event seq) and `runs` when a run is recorded or the runner changes |
| `GET /api/test-runs`                              | recorded runs; filters `trigger`, `from`, `to`, `limit`                                                                               |
| `GET /api/test-runs/:runId`                       | one run: counts per project, results (`status` incl. `flaky`, `project`, `q`), linked reports                                         |
| `GET /api/test-runs/:runId/results/:resultId`     | one result: error, attempts, evidence, history of the same test                                                                       |
| `GET /api/test-runs/:runId/artifacts/:artifactId` | an evidence file (410 when a later run removed it)                                                                                    |
| `GET /api/test-cases/:caseId/history`             | results of the case's tests across recorded runs                                                                                      |
| `GET /api/reports`                                | report files on disk, when written, and the run each belongs to                                                                       |
| `GET /api/analytics/runs`                         | pass rate per project over runs; most failing, flaky and slowest tests                                                                |
| `GET /api/runner`, `/api/runner/cases`            | runner state and output; the cases that can be run                                                                                    |
| `POST /api/runner/plan`                           | **no side effects**: the command and matching tests for a selection                                                                   |
| `POST /api/runner/start`                          | **runs tests** (see [Test runs](#test-runs-phase-4)); needs `confirm: true`; audited                                                  |
| `POST /api/runner/cancel`                         | **stops** the dashboard's run; audited                                                                                                |
| `GET /reports/playwright/`, `/reports/allure/`    | redirect to the same path on the reports port, which serves the HTML reports (GET/HEAD only)                                          |
| `GET /api/repo/activity?limit=`                   | branch status and recent commits with their changed files and PR numbers                                                               |
| `GET /api/impact?source=working\|branch\|commit&sha=` | affected files, tests and cases with reasons; `sha` must be a hex commit hash in this repository                                   |
| `GET /api/github`                                 | GitHub status and the pull requests and Actions runs last read                                                                         |
| `POST /api/github/sync`                           | **reads GitHub** (GET only) and stores what it read; audited                                                                          |
| `GET /api/jira`                                   | Jira status, issues last read, Jira keys named in the repository                                                                      |
| `POST /api/jira/sync`                             | **reads Jira** (GET only) and stores what it read; audited                                                                            |
| `GET /api/traceability`                           | requirements with sections, the case matrix, gaps                                                                                     |
| `GET /api/failures?category=&q=&runs=`            | failure groups with rule, evidence and occurrences; failed-then-passed tests; passes after a retry; the rules                         |
| `GET /api/analytics/agents?from=&to=`             | per agent and per tool: executions, success, durations, tool failures, reported tokens                                                |
| `GET /api/audit/events?action=&source=&q=&from=&to=&limit=` | dashboard actions, filtered, with the distinct actions and sources                                                          |
| `GET /api/approvals`                              | gate questions and answers from the hook; case approvals from the case files, with issues                                             |
| `GET /api/ci/import`                              | CI import status: runs listed by the last GitHub Refresh, how many are imported or still to look at, recent outcomes                |
| `POST /api/ci/import`                             | **reads GitHub** (GET only): imports up to `limit` (1-20, default 5) finished workflow runs; one at a time; audited               |

## Database

`server/db/migrations/001_init.sql` creates the schema, `002_agent_ingest.sql` adds the event-ingest columns and tables, `003_test_runs.sql` adds run status, attempts and the dashboard's own runs, `004_github_jira.sql` adds pull request, Actions run and Jira issue details, and `005_ci_import.sql` records which workflow runs the CI import has looked at; each later change gets a new numbered file. Migrations
run at start-up, each in a transaction, and are recorded in `schema_migrations`. Timestamps are ISO-8601 UTC.

| Group           | Tables                                                                                                                                          | Used from |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Agent events    | `agent_event` (raw, unique `event_id`), `workflow`, `agent_execution`, `tool_execution`, `artifact`, `approval`, `spool_offset`, `ingest_error` | Phase 3   |
| Test runs       | `test_run`, `test_result`, `test_attempt`, `report_artifact`, `dashboard_run`; `failure_signature` (Phase 6, no new migration)                   | Phase 4   |
| External caches | `pull_request`, `ci_run`, `jira_issue` (`git_commit` unused: git is read live); `ci_import` (Phase 7)                                            | Phase 5   |
| Operations      | `audit_event`, `integration_status`                                                                                                             | Phase 2   |

To start again from nothing, stop the server and delete `.dashboard/qa.db`. Projections are rebuilt from the
event files on the next start (the files themselves are the record; delete `.dashboard/events/` to forget them).
Recorded test runs are not rebuilt: only the run still in `allure-results/` comes back.

## Settings

Read from the repository's `.env` (see `.env.example`), never sent to the browser. Restart after changing them.

| Variable                                                     | Used for                                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `DASHBOARD_PORT` (4317), `DASHBOARD_DB`                      | port; database file (default `.dashboard/qa.db`; a relative path is taken from the repository root)                 |
| `DASHBOARD_REPORTS_PORT` (dashboard port + 1)                | port of the read-only server for the HTML reports; must differ from `DASHBOARD_PORT`                                |
| `DASHBOARD_RUNS`                                             | `off` removes the Run tests control (history and reports stay)                                                      |
| `DASHBOARD_HOST`, `DASHBOARD_TOKEN`                          | listen beyond 127.0.0.1; then a 16+ character token is required. Open `/?token=<token>` once to sign the browser in |
| `GITHUB_TOKEN`                                               | GitHub API (read-only, fine-grained); without it, local git only                                                    |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`              | Jira (same settings as the `jira:*` scripts)                                                                        |
| `SMTP_*`, `REPORT_EMAIL_TO`, `TEAMS_WEBHOOK_URL`, `GOOGLE_*` | shown as configured / not configured                                                                                |

## Security

- Listens on `127.0.0.1` by default. Any other host requires `DASHBOARD_TOKEN`.
- Requests whose `Host` header is not this machine are refused (stops DNS-rebinding pages).
- The write endpoints (connection check, run tests, cancel, GitHub and Jira Refresh, CI import) accept same-origin `application/json` only, and are
  audited. Running tests is possible only on 127.0.0.1 and can be turned off (`DASHBOARD_RUNS=off`).
- Test output, errors and run records pass through the same redaction as below, with terminal colour codes removed.
- The HTML reports are served from a separate port (a separate origin), read-only, with the same host and token
  checks and a Content-Security-Policy that blocks anything outside this machine; a report's scripts cannot read the
  dashboard's data or make it change anything. Evidence files are served with a sandbox Content-Security-Policy.
- Secrets stay in the server process. Responses carry variable names, never values; error messages pass through a
  redaction step that removes the values of secret-looking variables, authorization headers and GitHub tokens.
- Repository files are readable only under an allowlist (`tests/`, `src/`, `test-cases/`, `requirements/`,
  `scripts/`, `.claude/agents|commands|workflow|hooks/`, `.github/workflows/` and a few root files), checked again
  after resolving symlinks, text types only, 512 KB at most.
- Git is called with fixed, read-only argument lists through `execFile`; no dashboard input reaches a shell.
- The Teams webhook has no connection test, because the only test is posting a message.
- GitHub and Jira are only read (GET), and only when a person clicks Refresh or Import. The GitHub token is never sent
  to the artifact storage host. Imported CI archives are parsed in memory with size limits; nothing is extracted to
  disk.

## Troubleshooting

| Symptom                                          | Fix                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "The dashboard server is not reachable"          | Start it: `npm run dashboard` (or `dashboard:dev`).                                                                                                     |
| "Test links unavailable"                         | `playwright test --list` failed: run `npx playwright test --list` at the root to see why.                                                               |
| Every Vitest suite fails with "reading 'config'" | Run tests with `npm run dashboard:test` (it fixes the Windows drive-letter case).                                                                       |
| Port 4317 in use                                 | Set `DASHBOARD_PORT`.                                                                                                                                   |
| Jira or GitHub shows "Configured, not checked"   | Use "Test connection" on Settings & Integrations.                                                                                                       |
| Agent pages say "hook is not wired"              | `.claude/settings.json` has no `agent-events.mjs` entry; restore it from git.                                                                           |
| No events although the hook is wired             | Look at `.dashboard/events/hook-errors.log`; check `QA_DASHBOARD_EVENTS` is not `off`.                                                                  |
| "Reconnecting" in the top bar                    | The live stream dropped; it retries every 3 s. Pages still work; use Refresh.                                                                           |
| A finished run does not appear                   | Was the dashboard running when it finished? It records after 20 s of quiet. A run whose results were all "skipped" in 0 ms is a listing and is ignored. |
| Run tests is greyed out                          | `DASHBOARD_RUNS=off`, or `DASHBOARD_HOST` is not a loopback address; the panel says which.                                                              |
| GitHub Activity shows no pull requests           | Set `GITHUB_TOKEN` (read access to Contents, Pull requests, Actions), restart, then Refresh from GitHub. Merges still show their PR number. |
| Jira keys are not found                          | Set `JIRA_PROJECT` to the board key.                                                                                                                    |
| Change impact lists a test I did not expect      | Open the test row: it shows the path from the change. "Reaches changed file" is the weakest level (no changed name appears in the test).               |
| Evidence says "gone"                             | A later run cleared `allure-results/`; the record stays, the file does not.                                                                             |
| "GitHub is not configured" on CI results         | Put `GITHUB_TOKEN` in `.env` (not `.env.example`) and restart the dashboard.                                                                            |
| CI import says "0 not looked at yet"             | Refresh on GitHub Activity first: the import works from the runs it listed.                                                                             |
| CI import fails with HTTP 403 or 404             | The token needs Actions: read (fine-grained) or `repo` scope (classic).                                                                                 |
| A CI run shows "Expired"                          | Its artifacts passed their retention (14 days per browser, 30 for the merged report); the results cannot be read any more.                            |
| Settings changed in `.env` are not used          | The server reads `.env` only at start: restart it (`npm run dashboard`).                                                                                |

## Status

**Built (Phase 2):** the server, the database and its migrations, test case inventory and detail, Overview, Test Case
Management, Settings & Integrations, a read-only file viewer, the audit log of dashboard actions, light/dark theme,
and loading / error / empty / stale / not-configured states.

**Built (Phase 3):** the agent event hook, event ingest and projections, AI Agent Operations (cards, executions,
tool-call drawer), Agent Workflow Timeline (lifecycle checklist, agents over time, gate questions and answers, files
written, event log), agent metrics on the Overview, and live updates over SSE.

**Built (Phase 4):** run ingestion from `allure-results/` (attempts, flaky, evidence, listing detection), Test
Execution Center (run history, run detail per project, result drawer with evidence and history, the guarded Run tests
control), Reports & Analytics (report files, sandboxed HTML reports, pass rate by project, most failing / flaky /
slowest tests), execution history on a test case, and the latest run on the Overview.

**Built (Phase 5):** GitHub Activity (branch status, commits with changed files and PR numbers from merge messages,
pull requests with reviews and Actions runs with artifact expiry once `GITHUB_TOKEN` is set), Change Impact
(uncommitted, branch or commit → tests and cases, with reasons), Traceability & Jira (requirement sections, the case
matrix with latest results and last change, gaps, Jira issues and references once Jira is set up), and "Pick these in
Run tests". Checked against the live GitHub and Jira APIs on 2026-12-17: GitHub read 6 pull requests and 44 workflow runs,
and Jira read the AP project.

**Built (Phase 6):** Failure Intelligence (signatures assigned at ingest and backfilled at start, rule-based
categories with the rule and quoted evidence, occurrences, what happened since, failed-then-passed tests, passes after
a retry), agent and tool analytics on Reports & Analytics, and Audit & Approvals (gate answers from the hook, case
approvals from the case files with consistency checks, filterable dashboard actions).

**Built (Phase 7):** CI results imported from GitHub Actions artifacts on request (checked live: 4 daily-regression
runs, 66 results each, across chromium, chromium-isolated, firefox and webkit), front-end component tests in `test/web/`
(states, Failure Intelligence, Audit & Approvals, Run tests confirmation, CI import, dialogs and chart tables with the
keyboard), and this documentation pass.

**Not built, and not planned:**

- Copying CI screenshots and traces into the dashboard: they stay in GitHub until the artifact expires.
- Automatic imports or scheduled syncs: GitHub, Jira and CI data change only when a person clicks Refresh or Import.
- Sign-in for several people: the dashboard is local, and `DASHBOARD_TOKEN` is a single shared password.
