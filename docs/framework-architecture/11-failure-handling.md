# 11 — Failure handling and recovery

This document covers what the code actually does when something goes wrong: retries, logs, error states, recovery,
and where nothing is done. Each answer names the file that implements it.

## Principles that recur in the code

1. **Never fail open on guarded files.** If the approval hook crashes while checking a spec, case, page object, plan
   or snapshot, it asks the person instead of letting the edit through
   ([require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs), `catch` block).
2. **Side channels never break the main job.** Jira comments, Teams, Sheets, the event hook and the runtime-info
   fixture are built to skip or warn rather than fail a test run.
3. **Errors are redacted.** The dashboard passes every stored or returned error through `redact()`
   ([dashboard/server/integrations.ts](../../dashboard/server/integrations.ts)), which removes the values of
   secret-named variables.
4. **A failed read never replaces good data.** The GitHub refresh replaces its cache only if every request worked.
5. **Nothing is retried silently in a loop.** Retries are bounded: Playwright retries twice in CI, a failed CI import
   is tried again at the next import, and an agent run is restarted by a person.

```mermaid
flowchart TD
  F[Failure] --> Q{Where?}
  Q -->|Test step| R[Playwright: retries 2 in CI<br/>trace/video on retry, screenshot on failure]
  R --> C[Allure categories +<br/>dashboard classify.ts signature]
  Q -->|Agent run| A[manager.ts status:<br/>failed / needs_human / cancelled / interrupted]
  A --> P[Person re-runs, or continues<br/>in Claude Code]
  Q -->|External API<br/>Jira · GitHub · Teams · Sheets| E[Warn / exit code;<br/>cache kept; retry next time]
  Q -->|Gate check| G[Commit refused / CI red /<br/>edit denied or asked]
```

## Failure by failure

| Failure | What the code does | Where | Recovery | Gaps |
|---|---|---|---|---|
| **Jira connection failure (test results)** | `jira-sync.mjs`: "Jira errors never fail the run: they become warnings in the log and the job summary". A missing configuration means nothing is done. `JIRA_DRY_RUN=1` prints instead of calling | [scripts/jira-sync.mjs](../../scripts/jira-sync.mjs), [scripts/jira-api.mjs](../../scripts/jira-api.mjs) (`throw new Error(\`${method} ${url} -> ${status} …\`)` on non-2xx) | Re-run `npm run jira:sync`, or the next CI run | No retry or backoff on a temporary Jira outage |
| **Jira failure (fetching a requirement)** | `jira-fetch.mjs` exits 1 with `jira-fetch: <message>`, or 2 on bad usage. Dashboard: 409 "Jira is not available" when Jira is not configured | [scripts/jira-fetch.mjs](../../scripts/jira-fetch.mjs), [requirements/store.ts](../../dashboard/server/requirements/store.ts) | `/new-requirement` may fall back to the Atlassian MCP tools, only if `JIRA_*` is missing | No partial-fetch handling |
| **Jira card move (PR status)** | Runs only from `jira-pr-status.yml`; a run that isn't configured does nothing | [.github/workflows/jira-pr-status.yml](../../.github/workflows/jira-pr-status.yml) | `npm run jira:move -- "<status>" <KEY>` by hand | — |
| **MCP connection failure** | No custom MCP server code exists. The server is Playwright's own (`.mcp.json` → `run-test-mcp-server`). Claude Code reports a failed tool call; the event hook records `PostToolUseFailure` events for `mcp__playwright-test__*`. Dashboard runs use `--strict-mcp-config`, so only this server is reachable | [.mcp.json](../../.mcp.json), [.claude/settings.json](../../.claude/settings.json), [.claude/hooks/agent-events.mjs](../../.claude/hooks/agent-events.mjs) | The agent stops or retries by its own judgment; a person re-runs | No health check of the MCP server before a run |
| **Agent execution failure** | The Agent Execution Manager sets the run's status: `cancelled` (stopped by a person), `failed` (timed out, Claude Code could not start, ended without a result, or reported an error), `needs_human` (an approval hook asked, which `dontAsk` refuses), else `completed`. The default timeout is 90 minutes; Stop ends the whole process tree. A run active when the dashboard stopped becomes `interrupted` at the next start. The lifecycle stage moves to `failed` with the reason ("The last /write-cases run failed") | [agent-runs/manager.ts](../../dashboard/server/agent-runs/manager.ts), [lifecycle/sync.ts](../../dashboard/server/lifecycle/sync.ts) | A person starts a new run, or continues the session in Claude Code. Run rows are never deleted. The log keeps the last 400 lines, redacted | No automatic retry (deliberate) |
| **Invalid agent output** | Proposals (`proposals.json`) are checked when the run ends; an entry that breaks the rules is kept as **invalid**, with the reason. A plan-phase run with no valid automation plan becomes `failed`. (Proposed new text in a change request is checked by `proposalProblem()` in lifecycle/files.ts.) An unreadable proposals file adds "Its proposals could not be read" to the error | [agent-runs/proposals.ts](../../dashboard/server/agent-runs/proposals.ts), manager.ts, [lifecycle/changes.ts](../../dashboard/server/lifecycle/changes.ts) | A person rejects it or re-runs | Free-form Markdown (plans, cases) is only checked structurally (`parsePlan()`, case headings), not for meaning |
| **Malformed event lines** | The event collector stores malformed spool lines in `ingest_error` instead of dropping them, ignores duplicate event IDs, and resumes from stored file offsets after a restart | [agents/collector.ts](../../dashboard/server/agents/collector.ts) | Automatic | — |
| **Missing requirement information** | The commands stop: `/plan-requirement` without `requirements/<REQ-ID>.md` ("the analysis is not approved yet"), `/write-cases` without an Approved plan, `/automate-requirement` with no Approved cases. `/new-requirement` asks the user when the requirement is too vague. Plans list gaps under "Missing information" | [.claude/commands/](../../.claude/commands/), [agent-runs/commands.ts](../../dashboard/server/agent-runs/commands.ts) (`eligibility()` refuses the run up front) | Clarify in Requirement Studio (Test Lead clarifications), then re-run | A vague requirement is judged by the agent, not by code |
| **Test case generation failure** | The `/write-cases` run fails, so the stage `case_generation` moves to `failed`. Cases that are badly formatted are not parsed: a heading not matching `### ABC-01 — Title` is skipped, and a missing or unknown Status fails `cases:check` | lifecycle/sync.ts, [scripts/case-catalog.mjs](../../scripts/case-catalog.mjs) | Re-run `/write-cases` | A malformed heading is skipped silently, not reported |
| **Approval rejection** | `reject` / `request_changes` on a plan, case or code file is stored append-only, with the note added to the plan's `## Review history`. The lifecycle goes back (`reworkFrom()`) to the agent stage. The next `/write-cases`, `/automate-requirement` or `/heal-tests` run reads and applies the notes. Rejected code is left in place, never reverted by the dashboard | [lifecycle/reviews.ts](../../dashboard/server/lifecycle/reviews.ts), [automation/review.ts](../../dashboard/server/automation/review.ts), [lifecycle/stages.ts](../../dashboard/server/lifecycle/stages.ts) | Agent reworks; person decides again | — |
| **Stale approval (file changed after review)** | Every decision names the content hash the person saw. A changed file is refused with 409. A file changed after its code review makes the requirement note "N file(s) changed after review: review them again" | reviews.ts, review.ts, lifecycle/sync.ts | Review again | — |
| **Automation generation failure** | The generator run fails, so the `automation` stage is `failed`. A spec for an unapproved case is **denied** by the hook before it is written | manager.ts, [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs) | Re-run, or approve the missing case first | — |
| **TypeScript compilation failure** | `tsc --noEmit` fails the pre-commit hook (`set -e`), the CI `gates` job, and the dashboard quality run (check `typecheck` failed, output kept, ANSI codes stripped, capped at 20,000 characters). Code that hasn't passed a quality run cannot be approved | [.githooks/pre-commit](../../.githooks/pre-commit), [quality-gates.yml](../../.github/workflows/quality-gates.yml), [automation/quality.ts](../../dashboard/server/automation/quality.ts) | Fix and re-run. `git commit --no-verify` bypasses locally, but CI still runs | — |
| **Quality run invalidated** | If a checked file changes during the run, the run is marked `error`, so a result always belongs to the content it checked | quality.ts | Run again | — |
| **Playwright test failure** | CI: `retries: 2`. Trace and video on the first retry, screenshot on failure; locally, artifacts are kept on failure. Allure categories group assertion failures, timeouts and broken tests. The dashboard classifies each failure with ordered regex rules (network, environment, locator, timeout, automation, test-data, assertion, else unknown) and groups failures by `fingerprint()` | [playwright.config.ts](../../playwright.config.ts), [failures/classify.ts](../../dashboard/server/failures/classify.ts) | `/heal-tests`: the healer proposes fixes, applied only after approval (Gate 4) | "product" is never chosen automatically; a person decides |
| **Browser crash / launch failure** | No dedicated handling. Playwright fails the test; the dashboard classifies "Failed to launch", "Executable doesn't exist" and "Host system is missing dependencies" as **environment**. CI installs browsers with `npx playwright install --with-deps` | classify.ts, [_run-playwright.yml](../../.github/workflows/_run-playwright.yml) | Retries (CI) may recover; else fix the environment | No pre-flight browser check; no crash-specific retry |
| **Runtime info cannot be read** | The `runtime-info` worker fixture never fails a test: anything it cannot read is left out, and the app-release read has a 10-second timeout | [src/fixtures/runtime-info.ts](../../src/fixtures/runtime-info.ts) | The dashboard shows "Unknown" | — |
| **Stale results mixed into a report** | `global-setup.ts` deletes `allure-results/` at the start of every run | [src/config/global-setup.ts](../../src/config/global-setup.ts) | Automatic | — |
| **GitHub API failure (dashboard)** | `syncGitHub()` replaces the cached pull requests and runs only when every request worked, and returns `{ ok: false, message }` (502 to the UI, audited `github.sync error`). CI import: a failed run import (network, permission) is stored as `error` and **tried again next time**. Imported, no-artifact, expired and no-results outcomes are remembered and not retried. The hourly CI sync never throws; it records the last outcome and skips a turn while an import is running | [external/github.ts](../../dashboard/server/external/github.ts), [ci/import.ts](../../dashboard/server/ci/import.ts), [ci/auto-sync.ts](../../dashboard/server/ci/auto-sync.ts) | Next Refresh / Import / hourly update | No backoff for GitHub rate limits beyond the hourly interval |
| **CI/CD failure** | Jobs have `timeout-minutes` (e.g. 30 for test jobs). Report, upload and Jira steps run with `if: !cancelled()`, so results are kept when tests fail. `quality-gates.yml`'s e2e uses `fail-fast: false`. A failed GitHub Pages deploy (`continue-on-error: true`) prints a warning, and the Teams card links to the downloadable Allure artifact instead. Teams and Sheets steps exit 0 when not configured; Teams exits 1 if the webhook answers with an error | [daily-regression.yml](../../.github/workflows/daily-regression.yml), [_run-playwright.yml](../../.github/workflows/_run-playwright.yml), [scripts/notify-teams.mjs](../../scripts/notify-teams.mjs), [scripts/sheets-sync.mjs](../../scripts/sheets-sync.mjs) | Re-run the workflow; the dashboard imports the result | Merges (pushes) don't notify anyone, by design |
| **Flaky tests** | A test that passed on a retry after failing is counted as **flaky**: by the dashboard (`groupAttempts()` in [runs/allure.ts](../../dashboard/server/runs/allure.ts)), [scripts/run-summary.mjs](../../scripts/run-summary.mjs), and the Teams card ("Flaky (passed on retry)"). `jira-sync.mjs` treats flaky as **FAIL** for the story. Tests that change shared data are kept out of Firefox and WebKit and out of parallel runs (`@creates-data`, `@isolated`) to avoid one cause of flakiness | as listed; [playwright.config.ts](../../playwright.config.ts) projects | Heal or quarantine by hand | No automatic quarantine, and no flakiness rate threshold |
| **Dashboard sign-in abuse** | 5 failed sign-ins lock the username for 5 minutes; sessions last 12 hours | [auth/users.ts](../../dashboard/server/auth/users.ts) | Wait 5 minutes, or reset the password with the CLI | — |
| **Hook bug** | The approval hook asks on any internal error for a guarded file. The shell guard treats an unparseable payload as "no opinion", and the file hook, pre-commit and CI still apply | [require-approved-cases.mjs](../../.claude/hooks/require-approved-cases.mjs), [guard-shell-writes.mjs](../../.claude/hooks/guard-shell-writes.mjs) | — | The shell guard is a heuristic: `cd tests && echo x > a.spec.ts` slips through (stated in the file). Pre-commit and CI are the backstop |

## Sequence: an agent run that needs a person

```mermaid
sequenceDiagram
  actor P as Person
  participant D as Dashboard (manager.ts)
  participant C as Claude Code (dontAsk)
  participant H as Approval hook
  P->>D: Start /automate-requirement REQ-…
  D->>D: eligibility() · fixed args · allow-list
  D->>C: spawn (timeout 90 min)
  C->>H: Edit src/pages/X.ts (changes a locator)
  H-->>C: "ask"
  C-->>C: dontAsk refuses
  C->>C: writes an "edit" proposal instead
  C-->>D: result
  D->>D: ingestProposals() · status needs_human or completed
  D-->>P: "Needs a person" / proposals to decide
  P->>D: approve proposal (content hash)
  D->>D: apply edit → Code Changes & Review
```

## Missing mechanisms (recommendations, not implemented)

1. **Retries with backoff** for Jira, GitHub and Teams calls. Today a temporary outage is simply reported, and the
   next run or refresh tries again.
2. **A pre-flight check** before a run or an agent run: are the browsers installed, is the base URL reachable, does
   the MCP server answer?
3. **Flaky-test policy:** a threshold or automatic quarantine, and a flakiness trend per test, on top of today's
   per-run count.
4. **Format validation of cases:** report headings that look like cases but don't parse, and require the Starting
   point, Steps, Expected and Requirement sections.
5. **Content-level validation of agent output**, for example cross-checking plan scenarios against case
   references. Today a person does this at approval.
6. **Alerting on merge / CI failure:** pushes don't notify by design. Dashboard notifications exist but are off until
   a Test Lead turns them on per event.
