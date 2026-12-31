# 04 — Agentic workflow

This page covers every AI agent and every workflow command in the repository, how one stage enables the next, and which
steps are autonomous and which need a person. Sources:

- Agents: [.claude/agents/](../../.claude/agents/)
- Commands: [.claude/commands/](../../.claude/commands/)
- Gate procedure: [.claude/workflow/gated-automation.md](../../.claude/workflow/gated-automation.md)
- Enforcement: [.claude/settings.json](../../.claude/settings.json), [.claude/hooks/](../../.claude/hooks/)
- Dashboard-started runs: [dashboard/server/agent-runs/](../../dashboard/server/agent-runs/), [dashboard/server/routes/agent-runs.ts](../../dashboard/server/routes/agent-runs.ts)

## Who does what

There are three kinds of actor:

| Actor | What it is | Can it approve? |
| --- | --- | --- |
| **Main thread** | The Claude Code session that runs a slash command. It reads the command and the gate procedure, launches subagents, asks the user at each gate, and applies approved edits. | No. It asks; the user's answer is the approval. Hooks force a confirmation prompt on approval edits. |
| **Subagents** | The four agents below, launched by the main thread with the Agent tool. They cannot ask the user anything. | No. They return drafts and proposals only. |
| **People** | The user in Claude Code (CLI gates) or signed-in Test Lead / Senior QA / Tester in the QA Command Center. | Yes, and only they. |

Agents never call each other. The main thread passes one agent's output to the next agent as input, or the output is a file that the next command reads.

## The four agents

All four run on the `sonnet` model (frontmatter `model: sonnet`). Tools are exactly those listed in each file's `tools:` line.

### test-case-writer — [.claude/agents/test-case-writer.md](../../.claude/agents/test-case-writer.md)

| Item | Detail |
| --- | --- |
| Purpose | Turn a requirement into plain-English, manual-style test cases. |
| Input | Requirement file / Jira snapshot / feature description; requirement ID; reviewer notes; for `/write-cases` the approved plan. |
| Output | Cases in `test-cases/<area>/<feature>.md` with `Status: Draft` (new) or `Needs-update` (changed approved case); a change summary (new, changed, proposed for retirement, already covered, open questions). |
| Claude Code tools | Glob, Grep, Read, Write, Edit |
| MCP tools | `planner_setup_page`, `browser_navigate`, `browser_navigate_back`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_select_option`, `browser_press_key`, `browser_hover`, `browser_wait_for`, `browser_close` |
| Reads | `test-cases/README.md`, every file in `test-cases/`, the requirement, the plan. |
| Writes | `test-cases/**` only. |
| Validation (in its instructions) | Covers happy path, boundaries, validation messages, role differences; never sets Approved/Automated/Deprecated; never deletes a case; requirement wins over the live app, differences go to open questions. |
| Validation (enforced) | Hook rule 2: moving a case into Approved/Automated, or changing the text of an Approved/Automated case, triggers an **ask** — a person must confirm. |
| Needs a person | Yes: Gate 1 (CLI) or case approval in the dashboard. |
| Next stage | Automation (generator, PLAN-ONLY). |

### playwright-test-planner — [.claude/agents/playwright-test-planner.md](../../.claude/agents/playwright-test-planner.md)

| Item | Detail |
| --- | --- |
| Purpose | Explore the app and design scenarios; in this repo mainly to analyse a requirement into a test plan. |
| Modes | **Exploration** (default): saves `test-cases/_exploration/<feature>.plan.md` with `planner_save_plan`; notes only, nothing is automated from them. **REQUIREMENT PLAN** (used by `/plan-requirement`): returns the plan as Markdown and writes no file. |
| Claude Code tools | Glob, Grep, Read, LS |
| MCP tools | `planner_setup_page`, `planner_save_plan`, `browser_click`, `browser_close`, `browser_console_messages`, `browser_drag`, `browser_evaluate`, `browser_file_upload`, `browser_handle_dialog`, `browser_hover`, `browser_navigate`, `browser_navigate_back`, `browser_network_request`, `browser_network_requests`, `browser_press_key`, `browser_run_code_unsafe`, `browser_select_option`, `browser_snapshot`, `browser_take_screenshot`, `browser_type`, `browser_wait_for` |
| Reads | `src/pages/**`, the requirement, reviewer notes. |
| Writes | Nothing in REQUIREMENT PLAN mode (the main thread writes `test-plans/<REQ-ID>.md`). |
| Validation | Instructions: never invent business rules; unknowns go to *Missing information* / *Ambiguities*; apply every reviewer note. The main thread checks rule → scenario coverage before writing. |
| Needs a person | Yes: the Test Lead approves the plan in the dashboard. |
| Next stage | Case generation (`/write-cases`). |

### playwright-test-generator — [.claude/agents/playwright-test-generator.md](../../.claude/agents/playwright-test-generator.md)

| Item | Detail |
| --- | --- |
| Purpose | Turn approved cases into Playwright specs that follow the repo's POM rules. |
| Modes | **PLAN-ONLY** (default): no writes; returns spec → titles, steps mapped to page-object methods, new and changed locators (confirmed on the live page), new fixtures/data. **BUILD**: implements exactly the approved plan. |
| Claude Code tools | Glob, Grep, Read, LS, Edit, MultiEdit, Write |
| MCP tools | `generator_setup_page`, `generator_read_log`, `generator_write_test`, `browser_click`, `browser_drag`, `browser_evaluate`, `browser_file_upload`, `browser_handle_dialog`, `browser_hover`, `browser_navigate`, `browser_press_key`, `browser_select_option`, `browser_snapshot`, `browser_type`, `browser_verify_element_visible`, `browser_verify_list_visible`, `browser_verify_text_visible`, `browser_verify_value`, `browser_wait_for` |
| Reads | `CLAUDE.md`, `src/fixtures/index.ts`, `src/pages/**`, the approved plan. |
| Writes (BUILD) | `tests/**/*.spec.ts`, additions to `src/pages/**`, `src/fixtures/index.ts`, `src/data/*`. Never `test-cases/**`. |
| Validation (instructions) | Import from `@fixtures`; no raw selectors or `new XxxPage(page)` in specs; locator priority role > label > test id > text; assertions only in specs; every title starts with the case ID; only add to page objects. |
| Validation (enforced) | Hook rule 1: writing a spec is **denied** unless every case ID in it is Approved/Automated and it names at least one. Hook rule 3: changing or removing an existing locator line **asks**. |
| Needs a person | Gate 2 (plan) and Gate 3 (code). |
| Next stage | Test run; healer if tests fail. |

### playwright-test-healer — [.claude/agents/playwright-test-healer.md](../../.claude/agents/playwright-test-healer.md)

| Item | Detail |
| --- | --- |
| Purpose | Diagnose failing tests and propose fixes. |
| Mode | **Propose-only**: it edits no file. Its tool list has no Write/Edit at all. |
| Claude Code tools | Glob, Grep, Read, LS |
| MCP tools | `test_run`, `test_debug`, `test_list`, `browser_console_messages`, `browser_evaluate`, `browser_generate_locator`, `browser_network_request`, `browser_network_requests`, `browser_snapshot` |
| Output | One proposal per root cause: tests affected, root cause, category (`locator` / `test-logic` / `expected-value` / `app-defect`), exact old → new text, evidence, blast radius. |
| Validation | Instructions: never weaken an assertion to pass; fix locators in the page object, not the spec; propose `test.fixme()` / `test.fail()` for app defects. |
| Needs a person | Gate 4: each proposal is applied only after approval. |
| Next stage | Re-run (Gate 4 repeats, max 3 rounds), then Gate 3. |

## The six commands

| Command | Starts from | Agents used | Approval gate | Writes |
| --- | --- | --- | --- | --- |
| [/new-requirement](../../.claude/commands/new-requirement.md) `<file \| Jira key \| text>` | CLI | test-case-writer → generator → healer | CLI Gates 1–4 (+5, 6 for a Jira key) | snapshot, cases, specs, page objects |
| [/agentic-test](../../.claude/commands/agentic-test.md) `<feature>` | CLI | same as above, requirement ID `—` | CLI Gates 1–4 | cases, specs, page objects |
| [/heal-tests](../../.claude/commands/heal-tests.md) `[spec \| case ID \| REQ-ID]` | CLI or dashboard | healer | Gate 4 then Gate 3 (CLI) / proposals (dashboard) | approved fixes only |
| [/plan-requirement](../../.claude/commands/plan-requirement.md) `<REQ-ID>` | CLI or dashboard | planner | Dashboard plan approval | `test-plans/<REQ-ID>.md` (Draft) |
| [/write-cases](../../.claude/commands/write-cases.md) `<REQ-ID>` | CLI or dashboard | test-case-writer | Dashboard case approval | Draft / Needs-update cases |
| [/automate-requirement](../../.claude/commands/automate-requirement.md) `<REQ-ID>` | CLI or dashboard | generator (+ healer) | Gate 2 (CLI) or plan proposal (dashboard); Code Changes & Review | specs, page objects; never `git add` |

## Lifecycle: how each stage enables the next

```mermaid
stateDiagram-v2
  [*] --> Requirement
  Requirement --> Planning: snapshot exists (requirements/REQ.md)
  Planning --> PlanReview: test-plans/REQ.md Status Draft
  PlanReview --> Planning: Changes requested (note in Review history)
  PlanReview --> CaseGeneration: Status Approved (dashboard)
  Requirement --> CaseGeneration: /new-requirement, /agentic-test
  CaseGeneration --> CaseReview: cases Status Draft
  CaseReview --> CaseGeneration: Request changes
  CaseReview --> AutomationPlan: Status Approved
  AutomationPlan --> Build: plan approved (Gate 2)
  Build --> Execution: specs + page objects written
  Execution --> CodeReview: typecheck, lint, tests, cases:check
  Execution --> Healing: tests fail
  Healing --> Execution: approved fixes applied
  CodeReview --> Automated: accepted (git add), cases marked Automated
  Automated --> Reporting: local run or CI
  Reporting --> Healing: later failures (/heal-tests)
  Reporting --> [*]
```

| Transition | What enables it | Where it is checked |
| --- | --- | --- |
| Requirement → Planning | `requirements/<REQ-ID>.md` exists (written by the dashboard when the analysis is approved) | `/plan-requirement` step 1; [agent-runs/commands.ts](../../dashboard/server/agent-runs/commands.ts) eligibility |
| Planning → Case generation | Plan header `- **Status:** Approved` | `/write-cases` step 1; dashboard eligibility (`approvedPlanHash`) |
| Cases → Automation | Case `Status: Approved` | Hook rule 1 (deny on spec write); `/automate-requirement` step 1 |
| Automation plan → Build | Gate 2 answer (CLI) or an approved `automation_plan` proposal (dashboard) | Main thread; dashboard writes `approved-plan.md` for the build run |
| Build → Automated | Gate 3 accepted / Code Changes & Review approved after a passing quality run | Main thread; [automation/review.ts](../../dashboard/server/automation/review.ts) |
| Automated → CI | A person commits/pushes (Gate 5 or by hand) | GitHub; `quality-gates.yml` |

## Autonomous vs human-approved

| Step | Autonomous | Needs a person |
| --- | --- | --- |
| Fetch a Jira issue into a snapshot | ✅ (`jira-fetch.mjs`, read-only) | |
| Explore the live app, write Draft cases | ✅ | |
| Approve cases | | ✅ Gate 1 / dashboard |
| Write a Draft test plan | ✅ | |
| Approve a plan | | ✅ dashboard (Test Lead) |
| Propose an automation plan | ✅ | |
| Approve the automation plan | | ✅ Gate 2 / dashboard proposal |
| Write new specs and **add** locators | ✅ (after Gate 2, hook-checked) | |
| Change an existing locator | | ✅ hook asks / dashboard proposal |
| Run typecheck, lint, tests, cases:check | ✅ | |
| Diagnose failures | ✅ (healer) | |
| Apply a fix | | ✅ Gate 4 / dashboard proposal |
| Mark a case Automated | | ✅ hook asks / `case_status` proposal |
| Stage code (`git add`) | | ✅ Gate 3 / Code Changes & Review |
| Commit, push, open PR, merge | | ✅ Gates 5 and 6 (only for Jira-key runs, or when asked) |
| Move Jira card To Do → In Progress | ✅ main thread at Step 0 (Jira-key runs) | |
| Move Jira card In Review / Done | ✅ GitHub Action from PR status | |

## Flow A — CLI gated workflow

Defined in [gated-automation.md](../../.claude/workflow/gated-automation.md).

```mermaid
sequenceDiagram
  actor U as User
  participant M as Main thread
  participant W as test-case-writer
  participant G as generator
  participant H as healer
  participant K as Hooks
  participant Git as git index

  U->>M: /new-requirement REQ or KEY
  M->>Git: Step 0: git status (index = last approved)
  M->>W: requirement + ID
  W->>K: Write test-cases (Draft)
  K-->>W: allowed
  W-->>M: change summary
  M->>U: Gate 1: approve cases?
  U-->>M: Approve
  M->>K: Edit Status: Approved
  K-->>U: ask (hard gate)
  M->>Git: git add test-cases/
  M->>G: PLAN-ONLY
  G-->>M: plan tables
  M->>U: Gate 2: approve plan?
  U-->>M: Approve
  M->>G: BUILD (one agent per spec)
  G->>K: Write spec
  K-->>G: deny unless case Approved
  M->>M: typecheck, test, cases:check
  M->>U: Gate 3: accept diff?
  alt tests fail
    M->>H: failing tests
    H-->>M: proposals
    M->>U: Gate 4: apply each?
  end
  M->>K: Edit Status: Automated
  K-->>U: ask
  M->>Git: git add accepted files
  opt Jira key
    M->>U: Gate 5 open PR? / Gate 6 merge?
  end
```

Rules that make this safe:

- "A gate is passed only by the user's answer to that gate's question" — silence, an earlier approval or a subagent's report is not approval.
- Gate 4 stops after 3 rounds.
- Reject at Gate 3 reverts only the files this run touched (never `git clean`).

## Flow B — dashboard Agent Execution Manager (unattended)

Code: [manager.ts](../../dashboard/server/agent-runs/manager.ts), [commands.ts](../../dashboard/server/agent-runs/commands.ts), [proposals.ts](../../dashboard/server/agent-runs/proposals.ts).

1. A signed-in person with the `agents.start` permission picks one of four commands for a REQ-ID (`POST /api/agent-runs`).
2. **Eligibility** (`commands.ts`): the command must be one of `/plan-requirement`, `/write-cases`, `/automate-requirement`, `/heal-tests`; the REQ-ID must exist; the lifecycle stage must be next and the approval before it given.
3. The manager spawns `claude -p "<command> <REQ-ID>"` with a fixed argument list (no shell):
   `--output-format stream-json`, `--session-id`, `--permission-mode dontAsk`, `--strict-mcp-config --mcp-config .mcp.json`, `--append-system-prompt <headless note>`, `--allowedTools <per-command list>`.
4. **`dontAsk` + allow-list** means any tool outside the list, and every "ask" from the approval hooks, is **refused**, never answered yes. Refusals are shown as "Needs a person".
5. Per-command allow-lists (`allowedTools()`):

| Command | Extra write permission | MCP tools |
| --- | --- | --- |
| `/plan-requirement` | `Edit(test-plans/<REQ-ID>.md)` | browse tools only |
| `/write-cases` | `Edit(test-cases/**)`, `npm run cases:check` | browse tools only |
| `/automate-requirement` step 1 (plan) | its own `proposals.json` only | browse tools only |
| `/automate-requirement` step 2 (build) | `Edit(tests/**)`, `Edit(src/**)`, proposals, checks | browse + `generator_setup_page`, `generator_read_log`, `browser_verify_*`, `test_*`, `browser_generate_locator`, `browser_evaluate` — **not** `generator_write_test`, so specs go through Write/Edit and the hook |
| `/heal-tests` | proposals only | browse + test tools |

6. Decisions the CLI would ask for become **proposals** in `.dashboard/agent-runs/<run-id>/proposals.json`:
   - `automation_plan` — approve lets step 2 build it; reject / request changes go into the plan's review history.
   - `edit` — exact old → new text in a file under `tests/` or `src/`; approving makes the dashboard apply it, then the file goes through Code Changes & Review.
   - `case_status` — approving marks the case Automated.
7. When the run ends, the dashboard validates every proposal (kind, category, case ID format, old text occurs exactly once, max 60) and stores invalid ones with a reason. A person with `code.review` decides each one, naming the content hash they saw (`POST /api/agent-proposals/:id/decision`). Each decision is audited.
8. One run at a time, 90-minute default timeout (`DASHBOARD_AGENT_TIMEOUT_MIN`), Stop kills the process tree, `DASHBOARD_AGENTS=off` disables the feature.

```mermaid
sequenceDiagram
  actor P as Person (agents.start)
  participant D as Dashboard server
  participant C as claude -p (dontAsk)
  participant M as Playwright MCP server
  participant F as proposals.json
  actor R as Reviewer (code.review)

  P->>D: POST /api/agent-runs (command, reqId)
  D->>D: eligibility (stage next, prior approval given)
  D->>C: spawn with allow-list + headless note
  C->>M: browser_* / test_* tool calls
  C->>F: write proposals (plan, edits, case_status)
  C-->>D: stream-json log, exit
  D->>F: ingest + validate proposals
  R->>D: decide proposal (content hash)
  D->>D: apply approved edit / status, audit
```

## Event tracking

[agent-events.mjs](../../.claude/hooks/agent-events.mjs) runs asynchronously on tool use, subagent start/stop, session start/end and prompt submit. It appends one redacted JSON line per event to `.dashboard/events/<date>.jsonl`; it never records prompt text, file contents or command lines, and never blocks. The dashboard's [collector](../../dashboard/server/agents/collector.ts) reads those files into SQLite (offsets stored, duplicates ignored, malformed lines kept in `ingest_error`). `QA_DASHBOARD_EVENTS=off` disables it.

## Findings and gaps

| Finding | Status |
| --- | --- |
| Agents cannot approve: enforced by hooks (ask/deny), the gate procedure, and in the dashboard by `dontAsk` + allow-lists. | Implemented |
| In the **CLI** flow the generator's frontmatter includes `generator_write_test`, an MCP tool that writes a file directly. The approval hook only matches `Write\|Edit\|MultiEdit`, so a spec written by that tool is not checked by hook rule 1 at write time. The agent instructions tell it to refactor with Write/Edit afterwards, and `cases:check` (Gate 3, pre-commit, CI) still catches a spec with an unapproved case. The dashboard build run removes this tool on purpose. | Partially implemented (gap in the CLI path) |
| `guard-shell-writes.mjs` is a heuristic (documented as such); `cd tests && echo x > a.spec.ts` can slip through. The backstop is pre-commit and CI. | Partially implemented |
| Planning coverage checks are instructions to the model, not code. | Partially implemented |
| Agent-to-agent messaging. | Not implemented (by design: the main thread orchestrates) |
