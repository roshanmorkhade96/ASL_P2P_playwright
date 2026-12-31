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

| Root script                   | What it does                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run dashboard`           | Build the UI, then start the server (single startup command)                                                             |
| `npm run dashboard:install`   | `npm ci` in `dashboard/`                                                                                                 |
| `npm run dashboard:dev`       | API (watch mode) + Vite dev server                                                                                       |
| `npm run dashboard:build`     | Build the UI into `dashboard/dist/` (git-ignored)                                                                        |
| `npm run dashboard:start`     | Start the server with the last build                                                                                     |
| `npm run dashboard:test`      | Vitest: server (API, database, parsing, security, event hook, ingest, CI import) and web components (`test/web/`, jsdom) |
| `npm run dashboard:typecheck` | `tsc --noEmit` for server, web and tests                                                                                 |
| `npm run dashboard:lint`      | oxlint (type-aware) with `dashboard/oxlint.config.json`                                                                  |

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
is picked up at the next start only if `allure-results/` still holds it. CI runs are imported every hour and on request: see
[CI results](#ci-results-from-github-actions-phase-7). Failure grouping: see
[Failures, analytics and audit](#failures-analytics-and-audit-phase-6).

### CI results from GitHub Actions (Phase 7)

**Results from GitHub Actions** on Test Execution Center imports CI runs into the same run history. Nothing is
imported when a page loads.

- **Scheduled update:** while the dashboard runs, it does a GitHub Refresh and imports every new run about 10 seconds
  after start (which catches up on what ran while it was stopped) and then every hour. One update imports up to 100
  runs; the rest wait for the next one. It is audited as **System (scheduled)** (`github.sync`, and `ci.import` when
  there was something to import), open pages update live, and the panel shows the last and next update.
  `DASHBOARD_CI_SYNC=off` turns it off; `DASHBOARD_CI_SYNC_MINUTES` (15 or more, default 60) changes the interval.
  It skips a turn while an import is running, and it needs no sign-in (it reads GitHub only).
- **On request:** **Refresh from GitHub** (on the panel, or on GitHub Activity) lists the newest runs, and **Import the
  next 5** imports them. Both need a person with the permission once accounts exist.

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
| Changed directly     | the test's own lines changed (lines outside every test, such as imports or `beforeEach`, count for every test in the spec)            |
| Case text changed    | the changed lines fall inside the case's block in its case file                                                                       |
| Uses changed member  | the spec reaches the changed file and names a changed method, locator, fixture or export (or a member that uses one), matched by name |
| Requirement changed  | the changed lines fall in a `## ` section of a requirement snapshot that the case file's header cites                                 |
| Reaches changed file | the spec reaches the file through imports and fixtures, but names none of the changed members                                         |
| Framework-wide       | `playwright.config.ts`, `package.json` dependencies, `tsconfig.json`, `src/config/` or fixture setup changed                          |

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

**Failure Intelligence.** Every failed or broken result gets a _signature_. Results with the same signature are the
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

## Requirement Studio and sign-in (v2 Phase 1)

**Accounts.** Three roles: Test Lead, Senior QA and Tester. Accounts are made on this machine only, never in the web
app, and none exist until someone creates them:

```
npm run dashboard:users -- add <username> --name "<display name>" --role test_lead|senior_qa|tester
npm run dashboard:users -- list | password <username> | disable <username> | enable <username>
npm run dashboard:users -- role <username> test_lead|senior_qa|tester
```

The password is typed at a hidden prompt (or piped on stdin), never passed as an argument. It is stored as a scrypt
hash. Signing in sets an `HttpOnly`, `SameSite=Strict` session cookie for 12 hours; only its SHA-256 is stored. Five
wrong passwords lock that username for 5 minutes. Disabling an account or changing its password ends its sessions.

**Permissions** are checked by the server for every change (`server/auth/permissions.ts`); the web app only hides
buttons. Only a Test Lead may create a requirement, upload a version, edit details, or pause, resume or cancel, unless
a Test Lead gives that to Senior QA (Phase 3). Reading stays open, as in v1.

**Requirements.** A Test Lead adds a requirement from a document (.pdf, .docx, .txt or .md, up to 10 MB), pasted text
or a Jira issue (summary and description, GET only). The file's bytes must match its extension. Text is extracted with
pdf.js (`unpdf`) or `mammoth`; nothing in the document is run. A document with no text (a scanned PDF) is refused.
The requirement gets the ID `REQ-<year>-<nnn>`, which is also its **workflow ID**: later phases link the plan, cases,
files, builds, runs and the release decision to it. The same document (same SHA-256) cannot be uploaded twice.

- **Application URL (optional):** the build the requirement is tested against (`http`/`https`, no user name or
  password, at most 300 characters). It is written into `requirements/<REQ-ID>.md` when the analysis is approved, and
  every agent run and test run the dashboard starts for the requirement gets it as `BASE_URL`, over the one in `.env`
  (`src/config/env.ts` never overrides a variable that is already set). A test run whose cases belong to requirements
  with different URLs is refused ("run them separately"); the run preview says which URL it will use. Empty = `.env`'s
  `BASE_URL`, as before. Changing it is a details edit: it needs a reason and is audited. GitHub CI is not affected.
- **Versions:** every upload is kept with its original file (`.dashboard/requirements/<REQ-ID>/`, download only) and
  the text the reviewer saw. A new version needs a note on what changed and sends the requirement back to analysis.
  Once planning has started, a plain new upload is refused: the change goes through a change request (Phase 3).
- **Lifecycle:** each requirement has 14 stages, in order: upload, analysis, planner, plan approval, case generation,
  case approval, automation, code review, quality checks, build, CI run, manual validation, reconciliation and release.
  `server/lifecycle/stages.ts` refuses to start a stage before the earlier ones are finished, and never reopens a
  finished stage. Phase 1 records the upload; Phases 2-8 move the rest.
- **Pause, resume, cancel:** a Test Lead does these with a reason. Cancelling keeps every version, file and record.
- **Audit:** every change writes an audit record (who, what, before and after, reason, workflow ID) in the same
  transaction. Audit records cannot be changed or deleted: database triggers refuse it.

## Plan and cases from a requirement (v2 Phase 2)

The requirement page has tabs: **Overview**, **Analysis**, **Test plan**, **Test cases** and **Timeline**. Agents are
started by a person in Claude Code; the dashboard follows them through the event hook and holds every approval.

| Step            | Who                            | What happens                                                                                               |
| --------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Analysis        | Test Lead                      | Reads the extracted text, adds clarifications, **Approve for planning**: writes `requirements/<REQ-ID>.md` |
| Planning        | Planner agent                  | `/plan-requirement <REQ-ID>` writes `test-plans/<REQ-ID>.md` (Status Draft)                                |
| Plan approval   | Test Lead (Senior QA comments) | Approve, request changes, reject or comment on the version on screen                                       |
| Case generation | Test Case Writer agent         | `/write-cases <REQ-ID>` writes Draft cases with `Requirement: <REQ-ID>` and `Criticality`                  |
| Case approval   | Test Lead (Senior QA comments) | One by one or in bulk: approve, reject (Deprecated), request changes, comment                              |

- **Real progress only.** A stage shows Running while a `/plan-requirement` or `/write-cases` run for that REQ-ID is
  running (the hook records the REQ-ID argument, never prompt text). The plan tab lists the sections the planner
  actually wrote and the scenario count; each run lists its agents, tool calls and files written. No percentages are
  estimated.
- **Versions.** Every distinct content of the plan or a case is kept as a version; older ones stay readable.
- **Approval writes the file.** The dashboard sets `Status` and `Approved: <name>, <date>` (the same format Gate 1 uses)
  and appends reviewer notes to the plan's `## Review history`, where the commands read them. Nothing else in the
  files is changed. Writes are atomic, keep line endings, and are undone if recording the decision fails.
- **Stale reviews are refused.** Each decision names the content hash the reviewer saw; if the file changed since,
  the decision is refused (409) and nothing is written.
- **Locks.** The approved plan and approved cases are locked by their content hash. If the plan file changes after
  approval, case generation is **blocked** until it is restored or sent back; a changed approved case is flagged
  "Changed after approval" and no longer counts as approved.
- **Rework.** Request changes or reject on the plan sends planning back (pending) with the note; the next
  `/plan-requirement` run applies it. Review decisions cannot be changed or deleted (database triggers).
- **Partial scope (lock scope).** Case approval normally only completes when every case is Approved or Deprecated.
  A Test Lead can click **Lock scope and proceed** in **Test cases** to complete it on just the cases already
  Approved (at least one required). Remaining Drafts stay Draft — not retired — and are not sent to the generator.
  Recorded in `requirement.scope_locked_at` and an `audit_event` with action `scope.lock`; automation then
  runs on the scope snapshot.
- **Iterate scope.** When Drafts remain after a scope lock (including after the whole pipeline has reached
  **Release**), the Test Cases tab shows **Start new iteration**. Click it (needs `case.decide`) to clear the
  scope lock and reopen case_approval through release so a follow-up batch can be approved and automated.
  The earlier cycle's review decisions, commits, release approval and audit events are preserved; a
  `scope.iterate` audit event is appended. Refused while an agent run is in flight.
- **Playwright MCP observability (Phase 18).** The planner's `.claude/commands/plan-requirement.md` and
  `.claude/agents/playwright-test-planner.md` now require at least one `browser_navigate` per role plus a
  `browser_snapshot` before writing the plan; the plan report must list what was observed. Each agent run
  card shows a Playwright MCP chip with the recorded call count, warning when the count is zero and the run
  has ended. The Requirement Studio Overview tab has a "Playwright MCP activity" card showing per-agent
  totals (planner / case writer / generator / healer) so a Test Lead can see at a glance whether the plan
  was grounded in the real UI or written from the doc alone.
- **Plan-freshness check (Phase 16).** `casesApprovedAfterPlan()` compares each case's latest approve
  decision time with the latest plan approval. When any currently-Approved case was approved AFTER the plan,
  `/automate-requirement` Start is blocked with a clear reason listing the case IDs, and the Automation
  tab offers a one-click **Replan for new cases** button: it posts `request_changes` on the plan with a
  canned comment and immediately starts `/plan-requirement` in the background. The user approves the new
  plan afterwards and then clicks Start automation. Cases already marked `Automated` are excluded from the
  check — they went through the pipeline successfully with the old plan.
- **Dashboard-only approvals (Phase 15).** The agent's `claude --resume <uuid>` footer is stripped from the
  stored `result_text` so the production dashboard never shows a CLI command users cannot run. The Needs a
  person panel parses the agent's `## Needs a person` section and shows each item with a direct link to the
  tab that resolves it (Test Plan, Test Cases, Automation, Overview). A **plan staleness detector** blocks
  Start on `/automate-requirement` with a clear message when the approved plan does not cover one or more
  Approved cases (parses `S-NN` scenario IDs from the plan and compares with case titles); a shortcut links
  to the Test Plan tab for a replan. A **shared-data policy** per requirement (`requirement.shared_data_policy`
  = `allow` / `deny` / NULL) is recorded by a Test Lead via `POST /api/requirements/:reqId/shared-data-policy`
  so unattended runs can decide whether data-mutating tests may run (migration `020_shared_data_policy.sql`;
  audited as `shared-data.policy`).
- **Select & Proceed on the Automation tab.** The Cases table in the Automation tab now has filters (Status,
  Criticality, Priority, text search), a select-all checkbox for the visible rows, and quick actions
  (**Select Approved/Automated**, **Clear**). A sticky action bar at the bottom shows how many
  Approved/Automated cases are selected and offers **Start automation for N case(s)** — one click locks
  scope over the current Approved set if needed (via POST /cases/lock-scope) and then starts
  `/automate-requirement` in the background (via POST /api/agent-runs). Needs both `case.decide` and
  `agents.start`; the selection is informational — the generator only writes specs for Approved cases
  without a spec yet.

## Pull Requests (v2 Phase 11)

The **Pull Requests** page (Lifecycle group) lists every file whose last `code_review_decision` is `approve` on
its current content, grouped by requirement, and offers to open a GitHub PR. Requires the `pr.create`
permission (Test Lead by default; grantable to Senior QA). The dashboard runs `gh pr create` — it never pushes
or commits for you, so commit the reviewed code to the source branch first. Each opened PR is recorded in
`opened_pr` (separate from the GitHub-sync `pull_request` table) with the files included at open time, the
target branch and the PR URL; re-opening an already-open PR is refused.

- Default target: `master`, then `main`, then the first remote branch.
- When `gh` is missing or not logged in, the view shows the fix (`gh auth login`) and the Create button is
  disabled; the server also returns a 503 if someone tries anyway.
- Audit: an `audit_event` with action `pr.create` is written per open.
- **Target branch flexibility.** The target-branch input is free text: you can type any name (with autocomplete
  from existing remote branches). If the name does not exist on origin, a **Create "name"** button appears
  that pushes a new remote branch from a chosen base (defaults to `main`) via `POST /api/pull-requests/branches`
  — needs `pr.create` and writes an `audit_event` with action `branch.create`.

## Governance: roles, change requests, approval audit (v2 Phase 3)

**Roles and permissions** (Settings → Roles and permissions). The hierarchy is Test Lead → Senior QA → Tester. Each
permission has defaults per role; a Test Lead can give or take away a permission for Senior QA or Tester, one at a
time, with a reason. Limits the server enforces:

- a Test Lead always has every permission; nobody can lock the Test Leads out;
- approvals (analysis, plan, cases, change requests) can go to Senior QA but **never to a Tester**;
- only Test Leads change permissions; accounts and roles are changed on the command line only.

| Permission                                                | Default                                       |
| --------------------------------------------------------- | --------------------------------------------- |
| Requirements (add, new version, edit, pause/cancel)       | Test Lead                                     |
| Approve analysis, plan, cases, change requests            | Test Lead                                     |
| Comment on plans and cases                                | Test Lead, Senior QA                          |
| Approve, reject or request changes on code (v2 Phase 4)   | Test Lead (can be given to Senior QA)         |
| Run quality checks (v2 Phase 4)                           | Test Lead, Senior QA (can be given to Tester) |
| Request a change                                          | everyone                                      |
| Start and cancel test runs                                | everyone                                      |
| Import CI results; Refresh GitHub/Jira; check connections | Test Lead, Senior QA                          |
| Change role permissions                                   | Test Lead                                     |

Every change is kept in `permission_change` (append-only) and the audit log. A changed role applies on the person's
next request.

**v1 actions need sign-in once accounts exist.** While no account exists, the dashboard stays the single-user local
tool v1 was. As soon as one account exists, Run tests, Cancel, CI import, GitHub/Jira Refresh and connection checks
need a signed-in person with the permission (401 / 403), and the audit log records that person instead of
"dashboard-user".

**Change requests** (tab **Change requests** on a requirement; **Request a change** on the plan and on each case). An
approved plan or case is locked. Anyone with _Request a change_ names the version they looked at, gives a reason, and
may propose the full new text (a diff is shown). A Test Lead approves or rejects (rejecting needs a reason); the
requester may withdraw. On approval:

- **case**: the new text is written into the case file as a new version, Status `Needs-update` (Draft stays Draft),
  the old Approved line removed; case approval reopens. Without proposed text the case is set to `Needs-update` and
  the request goes into the plan's review history for `/write-cases`.
- **plan**: the new text becomes a new `Draft` version (or `Changes requested` without text, for
  `/plan-requirement` to rewrite), and the lifecycle goes back to planning. Cases written from the old plan must be
  refreshed: case generation waits for a new `/write-cases` run or new case versions.
- the old version stays readable (version history with a diff to the previous version); the new version goes
  through approval like any other.
- a request whose plan or case changed after it was raised cannot be approved (409); once automation has started
  for the requirement, an approved change also sends automation, code review and quality back (v2 Phase 4); once the
  build has started it is refused. A decided request is final (database trigger).

**Approval audit.** Audit & Approvals shows **Requirement Studio decisions**: every review decision, change request
decision and permission change, with the person, role, version and reason (`GET /api/governance/approvals`).

**Locks in Claude Code too.** `.claude/hooks/require-approved-cases.mjs` now asks the person before Claude changes the
text of an Approved or Automated case, a `test-plans/*.md` whose Status is Approved, or a
`requirements/REQ-*.md` snapshot; `guard-shell-writes.mjs` covers `test-plans/` and `requirements/REQ-*` too.

## Automation, code review and quality checks (v2 Phase 4)

**Generator.** `/automate-requirement <REQ-ID>` in Claude Code automates the requirement's **Approved** cases with the
existing generator (plan-only, then build), reusing page objects, fixtures and utilities; every test title starts with
its case ID. It reads code-review notes from the plan's review history, runs typecheck, lint, the new specs and
cases:check, sets the cases to `Automated` (the approval hook asks), and **does not `git add`**: the code is reviewed
in the dashboard. `/heal-tests <REQ-ID>` heals that requirement's tests the same way. The event hook records both with
the REQ-ID; the requirement's **Automation** tab shows the commands, the runs, each case with the tests that name it,
and the failures of those tests in the latest recorded run with their rule-based category (the healer confirms the
root cause).

**Code Changes & Review** (side menu). Every file under `tests/` and `src/` that differs from the last commit,
grouped New / Modified / Deleted (and Unchanged, for one requirement), with its area, cases, requirement, the agent and
command that wrote it (from the event hook), when, the reviewer (the requirement's Test Lead) and its review status.
A requirement's change set is the code its agent runs wrote plus the specs whose tests name its cases. A file opens
to a unified or side-by-side diff against the last commit or against the last approved (staged) version, its reviews,
agent writes and commits.

Review decisions (`code.review`; a comment needs `review.comment`), one file or several at once, each naming the exact
content (sha256) the reviewer saw:

- **Approve and stage**: only content that passed a quality run can be approved. The dashboard then stages exactly the
  reviewed bytes (`git hash-object -w` + `git update-index --cacheinfo`; for a deleted file `--force-remove`), so the
  git index stays "the last approved state". It never commits, pushes or merges.
- **Request changes** / **Reject** (comment required): recorded, written into the plan's review history for
  `/automate-requirement`, and the automation stage goes back until a new generator or healer run finishes or the
  file changes. Nothing is reverted or deleted.
- **Comment**: recorded only.

A file that changes after approval shows "Changed after approval" and needs review again (the staged copy stays as
approved; code review and quality go back while the build has not started). Decisions are append-only.

**Quality checks** (Run quality checks; `quality.run`, Test Lead and Senior QA by default). One run at a time, started
by a person, in the background, on the files as they are: typecheck (`tsc --noEmit`), lint (oxlint, type-aware),
test discovery (the Playwright lister), test-case mapping (`scripts/check-cases.mjs`), duplicate test titles and
case IDs, and a line scan for the framework rules in CLAUDE.md (imports from `@fixtures`, no raw selectors or
`new XxxPage` in specs, no `waitForTimeout` / `networkidle`, case ID first in every title, no `test.only`, no
XPath). Each check shows its status, summary, findings and output (redacted). The run records the hash of every
changed file; if a file changes during the run, the run is marked `error`. Nothing runs on page load.

**Stages.** Automation: running while the generator runs; completed when tests name the approved cases and either a
generator run finished or every approved case is covered, with no open review notes and no case changed after the last
run. Code review: completed when every changed file is approved for its current content and staged. Quality:
completed when a passing run checked exactly that content.

## Suites, executions and builds (v2 Phase 5)

**Suite Control Center** (side menu). Project → feature → suite → test case → execution. A suite is one case file
(`test-cases/<feature>/<file>.md`); its feature is the folder. For each suite: its cases (total, approved, automated,
manual-only from the `Automation:` field, critical-flow from `Criticality:`, drafts, needs-update, deprecated),
highest priority, approval and execution state, owners (the Test Lead of the Studio requirement), approvers (from the
`Approved:` lines), requirements, the last execution and its build, this suite's pass / fail / skip in it, and who
created and last changed the case file (git). Its manual validation and release status come from v2 Phase 6 (below);
the final release approval is recorded separately (v2 Phase 8).

Each case shows its requirement, Studio version, owner, approver, data impact, spec files, whether it changes shared
data, and its latest result per browser (from the latest run that ran it), linked to the result and its evidence in
Test Execution Center. The execution history lists every run that ran the suite, with trigger, workflow, who started
it, build, browsers and this suite's results.

**Running.** _Execute suite_ and _Execute selected_ open Run tests with those cases ticked; nothing runs from the suite
page. Only Approved or Automated cases with a test can be ticked. Run tests keeps v1's rules (choose the browser,
preview the exact tests, confirm each test that changes shared demo data) and adds a **code-review gate**: once any
account exists, a run is refused while any code file under `tests/` or `src/` differs from the last commit and is not
approved for its current content (Code Changes & Review). Before accounts exist the preview only warns. A dashboard
run records who started it, the suite it came from, and the code state.

**Builds.** Every recorded run is attached to the build it executed: its commit, or (for a dashboard run started with
uncommitted code changes) its commit plus a fingerprint of those changes, shown as "+ uncommitted". Runs on the same
code share a build; build numbers are assigned by the dashboard in the order builds were first seen (not CI numbers).
A run whose commit was never recorded (started outside the dashboard without git details) stays "not identifiable".
The trigger is named from the imported Actions run: scheduled (cron), manual (workflow_dispatch), pull request, push,
or the dashboard / a local command. The application version comes from the runtime the runs record (v2 Phase 7). The run list
and run detail show the build.

**Stages.** _Build_ completes when the requirement's reviewed code is committed (by a person; the dashboard never
commits): the build commit is recorded. _CI execution_ completes when GitHub Actions runs on that commit or a later one
(in this clone's history) ran every approved or automated case of the requirement and the latest result of each passed;
it fails, naming the cases, when the latest CI result of one failed, and completes again after a passing run. Local runs
do not count as CI.

## Manual validation and release status (v2 Phase 6)

**Manual Validation** (side menu). Before a requirement or a suite can be released, a share of its eligible
critical-flow cases is checked by hand, independently of automation.

**Eligible and required.** Eligible: Approved or Automated cases with `Criticality: Critical` (the Test Lead's policy can
add High-priority cases). Required = ceil(eligible × percent / 100), 10% by default, so at least one case whenever any
is eligible and none when nothing is eligible. Most v1 cases have no `Criticality:` line yet, so they are not eligible
until it is added (or the policy includes High priority).

**Policy.** A Test Lead (`manual.policy`) sets the percent, eligibility, the selection rules, the due time and when
evidence is required, with a reason. Every change is kept and audited; a sample keeps the policy it was calculated with.

**Sample.** Someone with `manual.assign` (Test Lead; Senior QA if granted) clicks _Calculate sample_ for a requirement
(only after its CI execution stage completed) or a suite. Selection, each with its recorded reason: cases failing in
their latest automation run; at least one case per feature; then up to the required count, preferring cases affected
by changed files (Change Impact of uncommitted and branch changes; framework-wide reach is not counted) and High
priority. The page shows what would be selected before anything is saved. A calculated sample never changes: once
validation has started (a task started or a result recorded) it is locked, and a new sample needs a reason; the old one
is kept as superseded with its results. If the eligible cases change later, the page says so instead of resampling.

**Assignment and the tester's task.** Tasks are assigned to accounts that may perform manual validation
(`manual.execute`), due after the policy's days. The assignee sees the case's starting point, steps, expected result and
data impact, starts the task, records _Passed_, _Failed_ or _Blocked_ with the actual result, environment, notes and a
defect reference, and attaches evidence. Only the assignee records results and evidence; the time and the person come
from the server. **The automation result is hidden** (on the task, the scope page and the suite's case list) from anyone
who cannot assign until a manual result exists. Results are append-only: a retest adds a new one, the latest counts.

**Reconciliation.** A task's status is derived each time from its latest manual result and the latest automation result
per browser: Pending, Assigned, In progress, Passed, Failed, Blocked, or Mismatch (manual and automation disagree). A
later automation run can turn an agreeing result into a mismatch, or back. A person with `manual.resolve` decides on a
failure or mismatch only by **confirming the failure** (it stays failed, optionally with a defect) or **asking for a
retest**; there is no "mark passed". A Test Lead (`release.exception`, not grantable) can **authorize an exception** for
one failed, mismatched or blocked result: explicit confirmation, a reason of at least 20 characters, their name and time,
recorded permanently. The result keeps its status; the exception holds only for that result.

**Release status.** For a suite (Suite Control Center) and a requirement (Manual Validation scope page):
`READY FOR RELEASE`, `BLOCKED – APPROVAL PENDING` (cases or code not approved; requirement approval stages),
`BLOCKED – AUTOMATION PENDING` / `BLOCKED – AUTOMATION FAILED` (approved cases never run or failing; for a requirement,
its stages up to CI execution), `BLOCKED – MANUAL VALIDATION PENDING` (no sample, too few selected, checks without a
result, blocked checks), `BLOCKED – MANUAL VALIDATION FAILED`, `BLOCKED – RESULT MISMATCH`. Every blocker is listed;
the badge names the most serious. "Ready" with an exception says so. This is technical readiness; the final release approval is a separate decision
(v2 Phase 8, below).

**Stages.** _Manual validation_ completes when every case of the open sample has a result that is not Blocked (or none
was required); it runs while results come in. _Result reconciliation_ completes when no failure or mismatch is left
without an authorized exception, and fails, naming the cases, otherwise.

**Evidence** is stored under `.dashboard/evidence/<task>/` with a server-chosen name: png, jpg, gif, webp, pdf, txt, log,
json, webm or mp4, at most 10 MB, checked by content (file signature; UTF-8 for text), with its SHA-256. It is served
only as a download, with a sandbox Content-Security-Policy, to signed-in people once accounts exist, and cannot be
changed or deleted.

**Notifications.** Assignments, results and decisions are pushed to open pages (live updates) and audited; "My manual
validation" lists a person's tasks and marks overdue ones. There is no e-mail or Teams message for them.

## Build and CI intelligence (v2 Phase 7)

**Build & CI Intelligence** (side menu). Everything on it is read from recorded runs, the GitHub Refresh cache and the
repository; nothing is estimated, and a value that was not recorded is shown as "Unknown".

**Runtime recorded by the framework.** `src/fixtures/runtime-info.ts` is an automatic worker fixture (every spec gets it
through `@fixtures`). Once per worker it writes `allure-results/qa-runtime.<project>.<worker>.json` with the browser
name and version the worker really launched (`browser.version()`), the channel, Playwright, Node and OS versions, the
viewport and device settings, `TEST_ENV`, the base URL and the application release read from the login page ("Release
x.y.z", one read-only GET). It never fails a test: anything unreadable stays empty. The local ingestor keeps only files
captured during the run (an older run's files are ignored), and the CI import reads them from each browser's artifact,
so CI runs carry the versions of the runner. Runs from before this have no runtime: Unknown.

**CI executions.** The latest workflow run of any kind (by start time: an older successful run is never shown in its
place), and separately the latest scheduled (cron), manual (workflow_dispatch), push and pull-request run, each with
workflow, run ID and attempt, trigger, actor, branch, commit, start, completion (not completed while it runs), duration,
status and conclusion, its artifacts, the Actions link, and the imported results with their build and environment (or
"Results not imported" with the import's outcome). CI data is as fresh as the last GitHub Refresh (at most an hour old while the
dashboard runs); results come from the scheduled update or Import in the Test Execution Center.

**Cron tracking.** Active `schedule:` entries in `.github/workflows/*.yml` (commented-out ones are ignored) with the
last and next due time (UTC) and a state: _On time_ (the last scheduled run started within an hour of its time),
_Late_ (started more than an hour late, or due and not started within 3 hours), _Missed_ (no run since it was due, as of
a refresh made after that time), _No data_ (GitHub not refreshed since it was due), _Unknown_ (cron not readable).

**Build trends.** The last 10 builds with a recorded run, newest first: tests, passed, failed, skipped, pass rate,
duration (sum of its executions), failures per browser project, the application release, and marks for uncommitted
code and interrupted runs. A build's result for each test (title × browser project) is its latest one.

**Build comparison.** Any two builds (default: the two newest): totals, pass and fail rate with their change, duration,
browsers and release side by side; each test labelled Regressed, New failure, Fixed, New test, Removed, Changed or
Unchanged; features (case folder, else the spec folder) labelled Improved, Regressed, Unchanged, New or Removed; and an
overall verdict (Regressed when anything newly fails). Warnings are shown instead of a silent comparison when the
builds ran different browser projects, one is a partial run (under half the tests of the other), a run was interrupted,
environments or application releases differ, or the code was uncommitted; builds that share no browser or no test are
marked _Not comparable_.

**Browsers and environments.** Browser | Version | Build | Environment | Status per run and browser project for the
last 30 runs, with Playwright, Node, OS, viewport and release, and the failures per browser project over the last 10
builds. Run detail in the Test Execution Center shows the same runtime.

**Reports.** Unchanged: the Playwright HTML report, Allure report, screenshots, videos and traces of local runs open
through the existing report server (same path checks); CI evidence stays in GitHub Actions (linked from each card and
run).

## Executive overview and final release approval (v2 Phase 8)

**Final release approval.** Technical readiness (the release status above) and the release decision are kept apart:
passing tests, even in CI, never approve a release. A Test Lead (`release.approve`, not grantable) records the
decision for a suite (Suite Control Center) or a requirement (Manual Validation scope page):

- **Approve** only while the server itself computes READY FOR RELEASE (for a requirement, also Result reconciliation
  completed), with an explicit confirmation naming the build; an optional reason.
- **Reject** with a reason of at least 10 characters, at any time.
- Every decision keeps the readiness label, its blockers and exception count, the build it was taken on, the person and
  the time; decisions are append-only (database triggers) and audited (`release.approved` / `release.rejected`).
- An approval holds for its build: a newer execution on another build, or readiness that is no longer READY, shows it
  as **RELEASE APPROVAL OUTDATED** with the reason. States: Not ready for approval, Approval pending, Approved,
  Rejected, Outdated.
- Signing in is always required (no open mode without accounts): a decision must name a real person.
- **Stage 14.** A requirement's _Final release approval_ stage waits for approval once reconciliation completed, is
  completed by an approval and failed by a rejection (a later approval completes it). Once completed it is final; a
  change needs a new requirement version.

**Executive overview** (top of Overview), from the same records as the other pages:

- **Overall release status**: technical readiness across all suites with cases (READY only when every suite is), the
  suites behind each blocker, and beside it how many suites a Test Lead has approved, with the latest decisions.
- **KPI cards**: features, suites, active cases, approved, automated (with coverage), passed, failed (latest result per
  case and browser), blocked / not executed (skipped results plus manual checks recorded Blocked), manual validation
  progress, suites ready and approved.
- **Feature health** per case folder: total, automated, passed, failed, pass %, flaky (passed and failed in the last
  30 runs), blocked, the latest GitHub Actions run of the feature's tests, manual validation, release readiness and
  approvals, and a Pass / Fail / Partial / Not run status. A feature opens its suite (or the suite list filtered to it).
- **Build trends**: the latest CI and scheduled runs and the pass rate of the last 10 builds (with a table view).
- **Quality analytics**: automation coverage, flaky tests, approved cases without automation, failures by category.

The repository, case and integration details of v1 follow below on the same page.

## Defects, flaky tests, change impact, notifications and release history (v2 Phase 9)

**Defect traceability.** A defect is only ever a reference a person recorded: a Jira key (`ABC-123`) or an http(s) URL.

- **Link** a failure group (Failure Intelligence) or a case to a defect, or remove the link (`defect.link`, every role
  by default; signing in is always required, so every link names a person). Links are append-only (an unlink is a new
  record, database triggers) and audited (`defect.link` / `defect.unlink`). Nothing is created or changed in Jira.
- **Defects** (Traceability & Jira page): every defect from links and from manual results and resolutions (v2 Phase 6),
  with its Jira status and summary from the cached issues (last Jira Refresh, no new Jira call), the cases,
  requirements and features it reaches, and the latest execution of each case per browser with its build.
- **Gaps**: failure groups still failing with no defect linked (to the failure or one of its cases), cases without a
  requirement, and requirements (documents in `requirements/` and Requirement Studio requirements) without an
  approved case.

**Failure and flaky analysis.** A new rule-based category, **Test data** (this repo's helpers say so when the shared demo
data lacks what a test needs). Each failure group now shows the builds and agent workflows it happened in, the features
of its cases, its linked defects, and a **possible cause**: a fixed suggestion per category, marked as a suggestion to
check; nothing changes approved automation or cases because of it. Tests that failed in some runs and passed in others
show a **flake rate** (status changes ÷ (runs − 1)), their last failure and the builds they failed on.

**Change impact between builds.** Change Impact accepts a commit range (`source=range&sha=<from>&to=<to>`, both
checked with `git rev-parse`). Build comparison links to it: "Code changed between build #a and #b, and the cases it
can affect". Two builds on the same commit differ only in uncommitted changes, which git cannot show; it says so.

**Notifications** (Notifications page, bell in the header):

- Twelve events, read from what the dashboard records: requirement submitted, planner completed, test plan / test case
  approval pending, automation generation completed, code review pending (lifecycle stages), CI failed (an imported
  GitHub Actions run with failures), critical test failed (a failed case with `Criticality: Critical`), manual
  validation assigned or overdue, release blocked (a rejected release decision, or a blocked or failed release or
  reconciliation stage), release approval pending.
- **Once per occurrence**: each occurrence has a dedupe key (unique in the database); each channel is tried once per
  notification and the attempt (sent / failed / skipped) is recorded, never retried. Events from before the first scan
  (`notifications_since`) are history and are not notified; turning an event on later does not notify what happened
  while it was off.
- **Channels**: the dashboard feed is on for every event by default. Email (`SMTP_*`, to `NOTIFY_EMAIL_TO` or
  `REPORT_EMAIL_TO`) and Teams (`TEAMS_WEBHOOK_URL`) are **off** until a Test Lead (`notifications.manage`) turns
  them on for an event, and are used only when configured. Rule changes are audited (`notification.rule`). Delivery
  errors are recorded with secrets removed.
- The server scans shortly after anything changes (run recorded, lifecycle, manual validation) and every 5 minutes
  (for overdue tasks). `DASHBOARD_NOTIFICATIONS=off` turns the scanning off.

**Release history** (Build & CI Intelligence): the decisions Test Leads recorded, with totals (approved, rejected,
superseded, still the latest), per month, and the median time from a build first being seen to its approval.

## Agent Execution Manager

The Test plan, Test cases and Automation tabs of a requirement have a **Start** button that runs
`/plan-requirement`, `/write-cases`, `/automate-requirement` or `/heal-tests` for that requirement in Claude Code on this
machine, in the background. **Agent Execution Manager** (Lifecycle menu) lists every such run. Running the same commands in Claude Code yourself still works, and both kinds of run are
tracked the same way.

- **When it may start**: the requirement is active, and its stage is next. The planner needs an approved analysis and
  no plan waiting for review. The case writer needs the plan approved and unchanged since, and either no cases yet
  or cases sent back with "request changes". The generator needs every case reviewed, and no automation plan or
  proposal of its own still waiting for a decision. The healer needs automated tests, and none of its earlier fixes
  still waiting. The server checks this (`server/agent-runs/commands.ts`), and the button says why it is disabled.
- **Who may start it**: a signed-in person with `agents.start`. By default that is a Test Lead or Senior QA; a Test
  Lead can grant it to Testers in Settings. Runs always need sign-in, even before any other action does.
- **What runs**: a fixed argument list with no shell. The only inputs are the command name and a validated REQ-ID.
  Claude Code runs with `--permission-mode dontAsk`, `--strict-mcp-config` (only the Playwright MCP server) and a
  per-command allow-list:
  - Both commands may read the repository, start subagents, use read-only git and browse the live app (no
    `browser_run_code_unsafe`).
  - The planner may write only `test-plans/<REQ-ID>.md`.
  - The case writer may write only under `test-cases/`, and may run `npm run cases:check`.
  - The generator's step 1 may write only its proposals file. Step 2 may write under `tests/` and `src/` (never
    `test-cases/`), run typecheck, lint, `cases:check` and `npx playwright test`, and use the generator's MCP tools
    except `generator_write_test`, so that specs go through Write/Edit and the spec hook.
  - The healer may run tests, typecheck and `cases:check`, and write only its proposals file.
  - The approval hooks still run.
- **Nothing is answered for you**: any tool outside the allow-list, and every "ask" from a gate hook, is refused and
  recorded.
  - The run is marked **Needs a person** when a write, a question or a gate hook was refused, or when the agent ends
    with a "Needs a person" section.
  - Other refused calls (an `ls`, a browser tool) are listed but do not block.
  - To go on, either continue the session by hand with `claude --resume <session-id>`, where Claude Code asks each
    prompt, or act in the dashboard and start a new run (linked as a rerun).
- **One run at a time**, a timeout (`DASHBOARD_AGENT_TIMEOUT_MIN`, default 90), an optional cost cap per run
  (`DASHBOARD_AGENT_MAX_USD`), and **Stop**, which ends the whole process tree.
- **Turning it off**: `DASHBOARD_AGENTS=off` turns it off. It is also off when the dashboard listens beyond this
  machine. Set `DASHBOARD_CLAUDE_BIN` if `claude` is not on PATH.
- **What is recorded** (`agent_run`, migrations 015-016; rows are never deleted, and a finished outcome never
  changes):
  - who started it, the session ID, the stage before and after, and duration;
  - model, turns, tokens and cost, as Claude Code reports them;
  - its final message and the refused tool calls with their reasons;
  - a redacted activity log (tool names and targets only, never file contents or typed text);
  - the files that differ in the working tree between start and end, with links to review them: plan and case files
    in their tabs, code files in Code Changes & Review.
- **Lifecycle**: the agents, tool calls and written files of a run still come from the event hook, linked by its
  session ID. The run's observed outcome decides how its workflow ended (`linkedRuns` in `lifecycle/sync.ts`), so a
  stopped, failed or "needs a person" run moves the stage to failed, and it can be retried. A run that was active
  when the dashboard stopped is marked **interrupted**.
- **Generator and healer: proposals instead of prompts.** In Claude Code, these commands stop mid-run for a person:
  the automation plan (Gate 2), changed existing locators, each healer fix (Gate 4), and marking cases Automated. A
  background run cannot ask, so it writes those decisions as **proposals** to
  `.dashboard/agent-runs/<run>/proposals.json`. The dashboard checks each proposal when the run ends; one that breaks
  the rules is kept as _invalid_, with the reason. People decide each one on the Automation tab or in the run's
  details (`code.review`, Test Lead by default; `agent_proposal`, migration 016). A decision names the content hash
  of what was shown, and is final and audited.
  - `/automate-requirement` runs in **two steps**. Step 1 only writes the automation plan, as one proposal. Approving
    it, which takes the place of Gate 2's question, unlocks step 2. Step 2 builds exactly that plan, handed to it as
    `approved-plan.md`. "Request changes" or "reject" on a plan goes into the test plan's review history, and the next
    step 1 reads it. An approved plan goes stale, and is planned again, when a case changes after the approval.
  - `edit` proposals are exact text replacements under `tests/` or `src/`: locator changes, fixes, `test.fixme` or
    `test.fail` marks. Edits that change existing locators are flagged. Approving one makes the dashboard apply it to
    the working tree, unstaged. The file then belongs to the requirement's change set and goes through Code Changes &
    Review: a quality run, then approve, which stages it.
  - `case_status` proposals set an Approved, unchanged case to Automated, with "Automated in" a spec whose test names
    it. Approving one writes those two lines.
  - `/heal-tests` from the dashboard changes no file itself. While any proposal waits, the automation stage waits for
    approval.

## Data sources

| Shown                        | Comes from                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Cases, statuses, steps       | `test-cases/**/*.md` (live)                                                    |
| Which test automates a case  | `playwright test --list`: a test whose title starts with the case ID           |
| Last change of a case file   | `git log` for that file                                                        |
| Uncommitted case edits       | `git status` (edits waiting for review / `git add`)                            |
| Integration status           | settings present or not; "Connected" only after a real check succeeded         |
| Agents, workflows, approvals | events recorded by `.claude/hooks/agent-events.mjs`                            |
| Test runs, results, evidence | `allure-results/` (see [Test runs](#test-runs-phase-4))                        |
| Report files                 | `playwright-report/`, `reports/`, `allure-report/`, `allure-report-single/`    |
| Commits, branches, diffs     | read-only git: `log`, `diff`, `show`, `rev-list`, `for-each-ref`               |
| Pull request of a merge      | GitHub's merge message in the commit subject                                   |
| Pull requests, Actions runs  | GitHub REST API, on Refresh only (needs `GITHUB_TOKEN`)                        |
| Jira issues                  | Jira REST API, on Refresh only (needs `JIRA_*`)                                |
| Requirement Studio           | uploads and pasted text, stored in the database and `.dashboard/requirements/` |
| Requirement sections         | `requirements/*.md` `## ` headings and each case file's `Requirement:` line    |

The test list is cached until a file under `tests/` or `playwright.config.ts` changes (any file's path, size or
modification time). The last listing is also kept in `.dashboard/test-list.json` (git-ignored), so a restart with
unchanged tests answers at once instead of starting Playwright; delete the file to force a new listing. Listing loads
the config but runs no test and no global setup, so `allure-results/` and the shared demo data are not touched.

Read-only views (Overview, integrations, header badges) share one `git status` for 2 seconds; staging, code review
and run recording always read git fresh.

## Coverage

**Coverage = Automated ÷ (Approved + Automated) × 100.** Only Approved and Automated cases may be used in a spec, so
they are the eligible set. Draft (not reviewed), Needs-update (waiting for re-approval), Deprecated (retired) and
unrecognised statuses are left out of both sides. Coverage follows the status a person approved. Where the test
list disagrees (a test exists but the case is not Automated, or the case is Automated but no test exists), the
Overview lists it under "Needs attention" instead of counting it either way.

## API

All responses are JSON. Read-only unless marked.

| Endpoint                                                                  | Returns                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/health`                                                         | server and schema version                                                                                                                                                                                                                                    |
| `GET /api/overview`                                                       | case metrics, coverage, attention items, integrations, recent commits                                                                                                                                                                                        |
| `GET /api/test-cases`                                                     | cases; filters `q`, `status`, `priority`, `feature`, `requirement`, `automation`                                                                                                                                                                             |
| `GET /api/test-cases/:caseId`                                             | one case: fields, steps, expected, linked tests, file history                                                                                                                                                                                                |
| `GET /api/integrations`                                                   | status per integration (variable names and set/not-set only)                                                                                                                                                                                                 |
| `POST /api/integrations/:id/check`                                        | **write (audit only)**: runs a read-only connection test; for `github`, `jira`, `email`                                                                                                                                                                      |
| `GET /api/repo/commits?limit=`                                            | local git history                                                                                                                                                                                                                                            |
| `GET /api/repo/file?path=`                                                | text of an allowlisted repository file (tests, src, test-cases, …; never `.env`)                                                                                                                                                                             |
| `GET /api/audit?limit=`                                                   | dashboard actions recorded so far                                                                                                                                                                                                                            |
| `GET /api/agents`                                                         | the four agent cards and the event collector's status                                                                                                                                                                                                        |
| `GET /api/agents/:agentId`                                                | one agent card                                                                                                                                                                                                                                               |
| `GET /api/agents/executions`                                              | executions; filters `agent`, `status`, `workflow`, `from`, `to`, `limit`                                                                                                                                                                                     |
| `GET /api/agents/executions/:id`                                          | one execution: tool calls, files written, pages visited, files read                                                                                                                                                                                          |
| `GET /api/agents/events`                                                  | raw events; `workflow`, `since` (seq), `limit`                                                                                                                                                                                                               |
| `GET /api/workflows`                                                      | workflows; filters `jira`, `agent`, `status`, `branch`, `execution`, `from`, `to`                                                                                                                                                                            |
| `GET /api/workflows/:workflowId`                                          | lifecycle checklist, executions, approvals, files, timeline                                                                                                                                                                                                  |
| `GET /api/events/stream`                                                  | Server-Sent Events: `hello`, then `update` after each ingest (id = event seq) and `runs` when a run is recorded or the runner changes                                                                                                                        |
| `GET /api/test-runs`                                                      | recorded runs; filters `trigger`, `from`, `to`, `limit`                                                                                                                                                                                                      |
| `GET /api/test-runs/:runId`                                               | one run: counts per project, results (`status` incl. `flaky`, `project`, `q`), linked reports                                                                                                                                                                |
| `GET /api/test-runs/:runId/results/:resultId`                             | one result: error, attempts, evidence, history of the same test                                                                                                                                                                                              |
| `GET /api/test-runs/:runId/artifacts/:artifactId`                         | an evidence file (410 when a later run removed it)                                                                                                                                                                                                           |
| `GET /api/test-cases/:caseId/history`                                     | results of the case's tests across recorded runs                                                                                                                                                                                                             |
| `GET /api/reports`                                                        | report files on disk, when written, and the run each belongs to                                                                                                                                                                                              |
| `GET /api/analytics/runs`                                                 | pass rate per project over runs; most failing, flaky and slowest tests                                                                                                                                                                                       |
| `GET /api/runner`, `/api/runner/cases`                                    | runner state and output; the cases that can be run                                                                                                                                                                                                           |
| `POST /api/runner/plan`                                                   | **no side effects**: the command and matching tests for a selection                                                                                                                                                                                          |
| `POST /api/runner/start`                                                  | **runs tests** (see [Test runs](#test-runs-phase-4)); needs `confirm: true`; audited                                                                                                                                                                         |
| `POST /api/runner/cancel`                                                 | **stops** the dashboard's run; audited                                                                                                                                                                                                                       |
| `GET /reports/playwright/`, `/reports/allure/`                            | redirect to the same path on the reports port, which serves the HTML reports (GET/HEAD only)                                                                                                                                                                 |
| `GET /api/repo/activity?limit=`                                           | branch status and recent commits with their changed files and PR numbers                                                                                                                                                                                     |
| `GET /api/impact?source=working\|branch\|commit&sha=`                     | affected files, tests and cases with reasons; `sha` must be a hex commit hash in this repository                                                                                                                                                             |
| `GET /api/github`                                                         | GitHub status and the pull requests and Actions runs last read                                                                                                                                                                                               |
| `POST /api/github/sync`                                                   | **reads GitHub** (GET only) and stores what it read; audited                                                                                                                                                                                                 |
| `GET /api/jira`                                                           | Jira status, issues last read, Jira keys named in the repository                                                                                                                                                                                             |
| `POST /api/jira/sync`                                                     | **reads Jira** (GET only) and stores what it read; audited                                                                                                                                                                                                   |
| `GET /api/traceability`                                                   | requirements with sections, the case matrix, gaps                                                                                                                                                                                                            |
| `GET /api/failures?category=&q=&runs=`                                    | failure groups with rule, evidence and occurrences; failed-then-passed tests; passes after a retry; the rules                                                                                                                                                |
| `GET /api/analytics/agents?from=&to=`                                     | per agent and per tool: executions, success, durations, tool failures, reported tokens                                                                                                                                                                       |
| `GET /api/audit/events?action=&source=&q=&from=&to=&limit=`               | dashboard actions, filtered, with the distinct actions and sources                                                                                                                                                                                           |
| `GET /api/approvals`                                                      | gate questions and answers from the hook; case approvals from the case files, with issues                                                                                                                                                                    |
| `GET /api/ci/import`                                                      | CI import status: runs listed by the last GitHub Refresh, how many are imported or still to look at, recent outcomes                                                                                                                                         |
| `GET /api/auth/me`                                                        | the signed-in user, their role and permissions; whether any account exists                                                                                                                                                                                   |
| `POST /api/auth/login`, `POST /api/auth/logout`                           | **write**: sign in (sets the session cookie) or out; sign-ins are audited                                                                                                                                                                                    |
| `GET /api/people?role=`                                                   | active accounts (name and role only); signed-in users only                                                                                                                                                                                                   |
| `GET /api/requirements?q=&state=`                                         | requirements with version, state, current stage and Test Lead                                                                                                                                                                                                |
| `POST /api/requirements`                                                  | **write, Test Lead**: new requirement from `source` (`file` base64, `text` or `jira` key); body up to 15 MB on this route only                                                                                                                               |
| `GET /api/requirements/:reqId`                                            | one requirement: versions, the 14 stages, its audit records                                                                                                                                                                                                  |
| `POST /api/requirements/:reqId/versions`                                  | **write, Test Lead**: new version with `changeNote`; refused once planning has started                                                                                                                                                                       |
| `POST /api/requirements/:reqId/details`                                   | **write, Test Lead**: title, project, feature, Jira key, Test Lead, with `reason`                                                                                                                                                                            |
| `POST /api/requirements/:reqId/state`                                     | **write, Test Lead**: `action` pause, resume or cancel, with `reason`                                                                                                                                                                                        |
| `GET /api/requirements/:reqId/versions/:v`                                | the extracted text of one version                                                                                                                                                                                                                            |
| `GET /api/requirements/:reqId/versions/:v/original`                       | the uploaded file, as a download with a sandbox Content-Security-Policy                                                                                                                                                                                      |
| `GET /api/requirements/:reqId/analysis`                                   | analysis stage, version under review, decisions, snapshot file                                                                                                                                                                                               |
| `POST /api/requirements/:reqId/analysis`                                  | **write, Test Lead**: `version`, `clarifications`; writes `requirements/<REQ-ID>.md`                                                                                                                                                                         |
| `GET /api/requirements/:reqId/plan`                                       | plan file, status, sections found, scenarios, versions, linked planner runs, decisions, lock state                                                                                                                                                           |
| `GET /api/requirements/:reqId/plan/versions/:v`                           | one earlier plan version                                                                                                                                                                                                                                     |
| `POST /api/requirements/:reqId/plan/decision`                             | **write**: `decision` approve / reject / request_changes (Test Lead) or comment (Test Lead, Senior QA), `comment`, `contentHash`                                                                                                                             |
| `GET /api/requirements/:reqId/cases`                                      | the cases naming the requirement, with versions, lock state, last decision, linked case-writer runs                                                                                                                                                          |
| `GET /api/requirements/:reqId/cases/:id/versions`                         | every version of one case                                                                                                                                                                                                                                    |
| `POST /api/requirements/:reqId/cases/decision`                            | **write**: bulk `decision` with `cases` (case ID → content hash) and `comment`                                                                                                                                                                               |
| `GET /api/requirements/:reqId/timeline`                                   | the 14 stages with their agent runs, decisions and files                                                                                                                                                                                                     |
| `GET /api/requirements/:reqId/change-requests`                            | change requests with base text, proposal, status, decision, outdated flag                                                                                                                                                                                    |
| `POST /api/requirements/:reqId/change-requests`                           | **write, change.request**: `kind` plan/case, `artifactId`, `contentHash`, `reason`, optional `proposedContent`                                                                                                                                               |
| `POST /api/requirements/:reqId/change-requests/:id/decision`              | **write, change.decide**: `decision` approve/reject, `comment` (required to reject); approving writes a new version                                                                                                                                          |
| `POST /api/requirements/:reqId/change-requests/:id/withdraw`              | **write, the requester only**                                                                                                                                                                                                                                |
| `GET /api/governance/permissions`                                         | the permission table per role, changes and their history; people (signed-in only)                                                                                                                                                                            |
| `POST /api/governance/permissions`                                        | **write, permissions.manage**: `role`, `permission`, `granted`, `reason`                                                                                                                                                                                     |
| `GET /api/requirements/:reqId/automation`                                 | approved cases with the tests naming them, generator and healer runs, failures of the latest run with category                                                                                                                                               |
| `GET /api/code-changes?reqId=`                                            | changed code files (or a requirement's change set) with agent, cases, review status; latest quality run                                                                                                                                                      |
| `GET /api/code-changes/file?path=`                                        | one file under `tests/` or `src/`: last commit, staged and working text, commits, reviews, agent writes                                                                                                                                                      |
| `POST /api/code-changes/decision`                                         | **write, code.review** (comment: review.comment): `decision`, `files` (path → sha256), `comment`, `reqId`; approve stages, never commits                                                                                                                     |
| `GET /api/quality/runs` · `GET /api/quality/runs/:id`                     | quality runs with their checks, findings and checked files                                                                                                                                                                                                   |
| `POST /api/quality/runs`                                                  | **write, quality.run** (open while no account exists): starts one run in the background; 409 while one runs                                                                                                                                                  |
| `GET /api/suites`                                                         | suites by feature with totals, approval and execution state, last execution and build                                                                                                                                                                        |
| `GET /api/suites/detail?id=<feature>/<file>`                              | one suite: cases with latest results, execution history, file history, code-review gate                                                                                                                                                                      |
| `GET /api/builds?limit=` · `GET /api/builds/:buildId`                     | builds with their executions (trigger, workflow, who, browsers, counts); runs without a commit counted                                                                                                                                                       |
| `GET /api/manual`                                                         | my tasks, every open task, scopes with a sample and their release status, the policy                                                                                                                                                                         |
| `GET /api/manual/policy` · `POST /api/manual/policy`                      | the sampling policy and its history; set one (`manual.policy`, reason required)                                                                                                                                                                              |
| `GET /api/manual/scope?kind=requirement\|suite&id=`                       | one scope: release status, what a sample would select and why, the open sample with tasks, earlier samples                                                                                                                                                   |
| `POST /api/manual/samples`                                                | calculate a sample (`manual.assign`); `reason` required when one exists                                                                                                                                                                                      |
| `GET /api/manual/tasks/:id`                                               | a task with the case's steps, results, decisions, evidence, exceptions (automation hidden until a result exists)                                                                                                                                             |
| `POST /api/manual/tasks/:id/assign` · `/start` · `/results` · `/evidence` | assign (`manual.assign`); start, record a result, attach evidence (the assignee, `manual.execute`)                                                                                                                                                           |
| `POST /api/manual/tasks/:id/resolve` · `/exception`                       | confirm a failure or ask for a retest (`manual.resolve`); authorize an exception (`release.exception`, `authorize: true`)                                                                                                                                    |
| `GET /api/manual/evidence/:id`                                            | an evidence file, as a download                                                                                                                                                                                                                              |
| `GET /api/release?kind=requirement\|suite&id=`                            | technical readiness, the approval state, the build, the decision history, and whether the viewer may decide                                                                                                                                                  |
| `POST /api/release/decisions`                                             | record a release decision (`release.approve`, signed in): `decision` approve (with `confirm: true`) or reject (`reason` ≥ 10 characters)                                                                                                                     |
| `GET /api/executive`                                                      | the executive overview: KPIs, overall release status and approvals, feature health, latest CI, build trends, quality                                                                                                                                         |
| `GET /api/defects`                                                        | defects with their sources, Jira status (cached), cases, requirements and latest executions; defect and coverage gaps                                                                                                                                        |
| `POST /api/defects/links`                                                 | link or unlink a defect (`defect.link`, signed in): `targetKind` signature (`signatureId`) or case (`caseId`), `defectRef`, `action`, `note`                                                                                                                 |
| `GET /api/notifications?limit=`                                           | the notification feed with deliveries, the rules and which channels are configured                                                                                                                                                                           |
| `POST /api/notifications/rules`                                           | change one event's rule (`notifications.manage`, signed in): `event`, `enabled`, `channels`                                                                                                                                                                  |
| `GET /api/release/history`                                                | release decisions over time: totals, per month, time to approval                                                                                                                                                                                             |
| `GET /api/changes/recent?hours=24`                                        | what changed in the window (1-168 h, default 24), for the Overview's "Since yesterday" strip: runs, tests that started or stopped failing, new failure groups, approvals, release decisions, manual results, defect links. Read-only counts of dated records |
| `GET /api/builds/compare?a=&b=`                                           | compare two builds: totals, per-test and per-feature changes, verdict, compatibility warnings                                                                                                                                                                |
| `GET /api/builds/trends?limit=`                                           | the last builds (2-30, default 10) with totals, failures per browser, release                                                                                                                                                                                |
| `GET /api/ci/overview`                                                    | latest CI / scheduled / manual / push / pull-request run, latest execution, cron schedules and their state                                                                                                                                                   |
| `GET /api/environments?limit=`                                            | browser, version, build, environment and status per run and project; failures per browser                                                                                                                                                                    |
| `GET /api/governance/approvals`                                           | review decisions, change request decisions and permission changes, newest first (`reqId`, `limit`)                                                                                                                                                           |
| `POST /api/ci/import`                                                     | **reads GitHub** (GET only): imports up to `limit` (1-20, default 5) finished workflow runs; one at a time; audited                                                                                                                                          |

## Database

`server/db/migrations/001_init.sql` creates the schema, `002_agent_ingest.sql` adds the event-ingest columns and tables, `003_test_runs.sql` adds run status, attempts and the dashboard's own runs, `004_github_jira.sql` adds pull request, Actions run and Jira issue details, `005_ci_import.sql` records which workflow runs the CI import has looked at, `006_requirements.sql` adds accounts, sessions, requirements, their versions and lifecycle stages, and makes the audit log append-only, `007_plans_and_reviews.sql` adds plan and case versions, review decisions (append-only) and the REQ-ID of agent runs, `008_governance.sql` adds permission changes, change requests and the "cases written from an older plan" marker, `009_code_review.sql` adds quality runs, their checks and checked files, and code review decisions (append-only), `010_builds.sql` adds builds, the build of each run, who started a dashboard run with its code state and suite, and the requirement's build commit, and `011_manual_validation.sql` adds the sampling policy, samples, tasks, manual results, evidence, decisions and release exceptions (append-only), `012_runtime.sql` adds the browser runtime each run recorded, `013_release.sql` adds the final release decisions (append-only), and `014_intelligence.sql` adds defect links (append-only), notification rules, notifications, their deliveries and dashboard settings; each later change gets a new numbered file. Migrations
run at start-up, each in a transaction, and are recorded in `schema_migrations`. Timestamps are ISO-8601 UTC.

| Group             | Tables                                                                                                                                          | Used from  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Agent events      | `agent_event` (raw, unique `event_id`), `workflow`, `agent_execution`, `tool_execution`, `artifact`, `approval`, `spool_offset`, `ingest_error` | Phase 3    |
| Test runs         | `test_run`, `test_result`, `test_attempt`, `report_artifact`, `dashboard_run`; `failure_signature` (Phase 6, no new migration)                  | Phase 4    |
| External caches   | `pull_request`, `ci_run`, `jira_issue` (`git_commit` unused: git is read live); `ci_import` (Phase 7)                                           | Phase 5    |
| Reviews           | `plan_version`, `case_version`, `review_decision`; `workflow.req_id`                                                                            | v2 Phase 2 |
| Governance        | `role_permission`, `permission_change`, `change_request`; `requirement.cases_stale_since`                                                       | v2 Phase 3 |
| Code review       | `quality_run`, `quality_check`, `quality_run_file`, `code_review_decision`                                                                      | v2 Phase 4 |
| Builds            | `build`; `test_run.build_id`; `dashboard_run` requester, code state, suite; `requirement.build_commit`                                          | v2 Phase 5 |
| Manual validation | `manual_policy`, `manual_sample`, `manual_task`, `manual_result`, `manual_evidence`, `manual_resolution`, `release_exception`                   | v2 Phase 6 |
| Release           | `release_decision` (append-only)                                                                                                                | v2 Phase 8 |
| Intelligence      | `defect_link` (append-only), `notification_rule`, `notification`, `notification_delivery`, `dashboard_setting`                                  | v2 Phase 9 |
| Runtime           | `run_runtime` (browser, version, Playwright, Node, OS, viewport, environment, release per run and project)                                      | v2 Phase 7 |
| Requirements      | `app_user`, `user_session`, `requirement`, `requirement_version`, `lifecycle_stage`                                                             | v2 Phase 1 |
| Operations        | `audit_event`, `integration_status`                                                                                                             | Phase 2    |

To start again from nothing, stop the server and delete `.dashboard/qa.db`. Projections are rebuilt from the
event files on the next start (the files themselves are the record; delete `.dashboard/events/` to forget them).
Recorded test runs are not rebuilt: only the run still in `allure-results/` comes back.

## Settings

Read from the repository's `.env` (see `.env.example`), never sent to the browser. Restart after changing them.

| Variable                                                     | Used for                                                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `DASHBOARD_PORT` (4317), `DASHBOARD_DB`                      | port; database file (default `.dashboard/qa.db`; a relative path is taken from the repository root)                       |
| `DASHBOARD_REPORTS_PORT` (dashboard port + 1)                | port of the read-only server for the HTML reports; must differ from `DASHBOARD_PORT`                                      |
| `DASHBOARD_RUNS`                                             | `off` removes the Run tests control (history and reports stay)                                                            |
| `DASHBOARD_NOTIFICATIONS`                                    | `off` stops the notification scan (the feed keeps what was recorded)                                                      |
| `DASHBOARD_CI_SYNC`, `DASHBOARD_CI_SYNC_MINUTES` (60)        | `off` stops the scheduled GitHub Refresh + CI import; minutes between updates (15 or more)                                 |
| `NOTIFY_EMAIL_TO`                                            | recipients of notification emails (default `REPORT_EMAIL_TO`); email is used only for events a Test Lead turned it on for |
| `DASHBOARD_HOST`, `DASHBOARD_TOKEN`                          | listen beyond 127.0.0.1; then a 16+ character token is required. Open `/?token=<token>` once to sign the browser in       |
| `GITHUB_TOKEN`                                               | GitHub API (read-only, fine-grained); without it, local git only                                                          |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`              | Jira (same settings as the `jira:*` scripts)                                                                              |
| `SMTP_*`, `REPORT_EMAIL_TO`, `TEAMS_WEBHOOK_URL`, `GOOGLE_*` | shown as configured / not configured                                                                                      |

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
- Git is called with fixed argument lists through `execFile`; no dashboard input reaches a shell. Its one write is
  staging reviewed code (Code Changes & Review → Approve): `hash-object -w` and `update-index` on a path checked
  against `tests/` and `src/`, with the content the reviewer saw (its hash must still match). It never commits,
  pushes, merges, reverts or deletes.
- Quality checks run fixed commands (`node` with the repository's TypeScript, oxlint and `scripts/check-cases.mjs`)
  through `execFile`, one at a time, only when a person starts them; their output is redacted.
- The Teams webhook has no connection test, because the only test is posting a message.
- GitHub and Jira are only read (GET). Jira only when a person clicks Refresh; GitHub when a person clicks Refresh or
  Import, and by the scheduled CI update (`DASHBOARD_CI_SYNC=off` stops it). The GitHub token is never sent
  to the artifact storage host. Imported CI archives are parsed in memory with size limits; nothing is extracted to
  disk.

- Requirement Studio changes need a signed-in account whose role has the permission, checked on the server (401
  without a session, 403 with the wrong role). Passwords are scrypt hashes; sessions are stored as hashes. Uploads are
  checked by type and content, limited to 10 MB, and their text is extracted without running anything in them. The
  audit log cannot be changed or deleted, enforced by the database.
- Once any account exists, the v1 write actions need sign-in and a permission too. Permission changes are limited
  (approvals never to a Tester, Test Lead always all) and audited; change requests and their decisions cannot be
  edited or deleted after the decision (database triggers).
- Manual validation changes always need sign-in (there is no open mode: every result names its person). Only the
  assignee records results and evidence. Evidence uploads are checked by extension, file signature and size (10 MB),
  stored under a name the server chooses, served only as downloads with a sandbox policy, and kept. Policies, results,
  evidence, decisions and exceptions cannot be changed or deleted (database triggers); a sample cannot be edited.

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
| GitHub Activity shows no pull requests           | Set `GITHUB_TOKEN` (read access to Contents, Pull requests, Actions), restart, then Refresh from GitHub. Merges still show their PR number.             |
| Jira keys are not found                          | Set `JIRA_PROJECT` to the board key.                                                                                                                    |
| Change impact lists a test I did not expect      | Open the test row: it shows the path from the change. "Reaches changed file" is the weakest level (no changed name appears in the test).                |
| Evidence says "gone"                             | A later run cleared `allure-results/`; the record stays, the file does not.                                                                             |
| "GitHub is not configured" on CI results         | Put `GITHUB_TOKEN` in `.env` (not `.env.example`) and restart the dashboard.                                                                            |
| CI import says "0 not looked at yet"             | Click Refresh from GitHub (or wait for the hourly update): the import works from the runs the last Refresh listed.                                    |
| CI import fails with HTTP 403 or 404             | The token needs Actions: read (fine-grained) or `repo` scope (classic).                                                                                 |
| A CI run shows "Expired"                         | Its artifacts passed their retention (14 days per browser, 30 for the merged report); the results cannot be read any more.                              |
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

**Built (v2 Phase 1):** accounts with Test Lead, Senior QA and Tester roles (made on the command line), sign-in,
server-checked permissions, Requirement Studio (PDF, Word, text, pasted text and Jira issues; extracted text; versions
with original files; edit, pause, resume, cancel with reasons), the 14-stage lifecycle per requirement with its order
enforced, an append-only audit log, and live updates for requirement changes.

**Built (v2 Phase 2):** Analysis, Test plan, Test cases and Timeline tabs; `/plan-requirement` and `/write-cases`
(existing planner and case-writer agents, REQ-ID recorded by the hook); plan and case versions; approve / reject /
request changes / comment with stale-review protection; approval written into the files; content locks with
"changed after approval" detection; review decisions append-only; stages moved by real runs and files.

**Built (v2 Phase 3):** configurable role permissions with limits (Settings), sign-in for the v1 actions once accounts
exist, change requests on approved plans and cases (proposal diff, approve / reject / withdraw, new version, re-approval,
stale-plan handling for cases), version history with diffs, the Requirement Studio decisions audit, a `role` command
for accounts, and hook locks for approved plans, approved case text and requirement snapshots.

**Built (v2 Phase 4):** `/automate-requirement` (generator from approved cases, REQ-ID recorded by the hook) and
`/heal-tests <REQ-ID>`, the requirement's Automation tab (runs, cases and their tests, failures with categories), Code
Changes & Review (grouped files, unified and side-by-side diffs, history, approve / reject / request changes /
comment, bulk decisions), quality checks with per-check findings, approval tied to a passing run and staging exactly
the reviewed content, review notes sent back to the generator, automation / code review / quality stages moved by
real runs, files and decisions, and change requests after automation sending those stages back.

**Built (v2 Phase 5):** the Suite Control Center (feature → suite → case → execution, suite facts and case details,
latest results per browser linked to their evidence, execution history), Execute suite / selected through the guarded
Run tests, the code-review gate on dashboard runs, builds for every recorded run (commit or commit + uncommitted
fingerprint, trigger types, who started it), builds on the run list and detail, and the Build and CI execution stages.

**Built (v2 Phase 6):** Manual Validation — the Test Lead's sampling policy, samples of eligible critical-flow cases
(ceil of the percent, with a recorded reason per case: failing, changed files, per feature, priority), locked samples
and audited re-samples, assignment with due dates and overdue marks, the tester's task with hidden automation results,
append-only results with evidence uploads, reconciliation into Passed / Failed / Blocked / Mismatch, confirm-failure
and retest decisions, authorized exceptions that never change a result, the release status of suites and requirements,
and the Manual validation and Result reconciliation stages.

**Built (v2 Phase 7):** the runtime fixture (actual browser and versions per run, local and CI), the Build & CI
Intelligence page (latest CI, scheduled, manual, push and pull-request runs; cron schedules with On time / Late /
Missed; the last 10 build trends; build comparison with per-test and per-feature labels and compatibility warnings;
the browser and environment matrix and failures per browser), runtime on run detail, the application release on
builds, and the Suite Control Center's Compare builds link.

**Built (v2 Phase 8):** the executive overview on Overview (overall release status with readiness and approvals
side by side, KPI cards, feature health with drill-down, latest CI and build trends, quality analytics), the final
release decision for suites and requirements (approve only when READY, tied to the build, outdated when the build or
readiness changes, append-only and audited, Test Lead only), and the Final release approval lifecycle stage.

**Built (v2 Phase 9):** defect links from failures and cases (append-only, audited), the Defects and gaps sections on
Traceability, the Test data failure category, builds / features / agent workflows / possible cause on failure groups,
flake rate on intermittent tests, change impact between two commits linked from build comparison, notifications for
twelve events (feed on by default, email and Teams off until a Test Lead turns them on, once per occurrence), and
release history.

**Built (Agent Execution Manager):** a Start and Stop control on the Test plan, Test cases and Automation tabs for
all four agent commands. It shows live status, the activity log, duration and errors, and the run history page lists
every run. Refused prompts are recorded as "Needs a person", with a way to resume. Each run lists the files it changed,
with review links. There is one run at a time, the `agents.start` permission, and `DASHBOARD_AGENTS=off`. The
generator and healer hand their gates to people as proposals: a two-step `/automate-requirement`, and fixes and
case statuses applied only on approval. The planner and the case writer were checked end to end with real Claude Code
runs in a throwaway clone.

**Not built, and not planned:**

- Copying CI screenshots and traces into the dashboard: they stay in GitHub until the artifact expires.
- Scheduled Jira syncs: Jira data changes only when a person clicks Refresh. (GitHub runs and CI results do update
  every hour: see [CI results](#ci-results-from-github-actions-phase-7).)
- Creating Jira issues from the dashboard: defects are linked, never created.
