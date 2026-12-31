# 05 — MCP server architecture

## The short, accurate answer

**This repository does not contain a custom MCP server.** It uses the MCP server that ships inside Playwright
(`@playwright/test` 1.65): the hidden CLI command `playwright run-test-mcp-server`, named "Playwright Test Runner".
The repository's only MCP configuration is [.mcp.json](../../.mcp.json):

```json
{
  "mcpServers": {
    "playwright-test": {
      "command": "node",
      "args": ["node_modules/@playwright/test/cli.js", "run-test-mcp-server"]
    }
  }
}
```

So "the MCP layer" in this framework means: Claude Code (the MCP client) starts Playwright's test MCP server as a
child process and gives the agents its tools, named `mcp__playwright-test__<tool>`.

Not MCP: Jira (REST scripts in [scripts/jira-*.mjs](../../scripts/)), GitHub (`gh` CLI, GitHub Actions, the
dashboard's REST client), email, Teams and Sheets (Node scripts). The `/new-requirement` command mentions the Atlassian
MCP tools only as a fallback when `JIRA_*` settings are missing; that connector is not configured in this repository.

| Item | Status |
| --- | --- |
| MCP server used by the agents | Implemented (third-party: Playwright) |
| Custom MCP server written for this project | Not implemented |
| Custom MCP tools | Not implemented |
| MCP for Jira / GitHub | Not implemented (REST and `gh` instead) |
| Auth on the MCP server | Not implemented in the server; access is controlled by Claude Code (see "Permissions") |

## Why MCP is used here

The agents are language models. They cannot click a page on their own. MCP gives them a fixed, typed set of tools
that a real Playwright browser and the real test runner execute. That lets them:

- explore the live app and read its **accessibility snapshot** (roles and names — the same thing `getByRole` uses);
- confirm locators on the live page before proposing them (`browser_generate_locator`);
- run and debug the project's own tests (`test_run`, `test_debug`), with the project's `playwright.config.ts`;
- start every exploration from the same signed-in state, through the seed test [tests/seed.spec.ts](../../tests/seed.spec.ts).

Because the server is the test runner itself, the browser an agent uses is configured exactly like the tests' browser
(same config, same project, same fixtures in the seed test).

## How it works

### 1. Initialisation

- Claude Code reads `.mcp.json` when a session starts (the dashboard passes it explicitly with
  `--strict-mcp-config --mcp-config .mcp.json`, so a dashboard run can reach **only** this server).
- It runs `node node_modules/@playwright/test/cli.js run-test-mcp-server`. In
  `node_modules/playwright/lib/program.js` that command builds a server factory named "Playwright Test Runner" with
  the tool schemas from `testBackend.js` and calls `tools.start(...)`.
- With no `--port` option, the transport is **stdio** (JSON-RPC messages over the child process's stdin/stdout). The
  `--port`/`--host` options would switch it to an HTTP/SSE transport; this repository does not use them.
- Options not passed here: `--headless` (so the agents' browser is headed by default) and `--config` (the default
  `playwright.config.ts` is found from the working directory).

### 2. Connection and discovery

- Claude Code is the **MCP client**. It performs the MCP handshake, then calls `tools/list`.
- The server answers with every tool's name, title, description and JSON Schema (converted from Zod).
- Claude Code exposes each tool to the model as `mcp__playwright-test__<name>`. Each agent can only call the ones
  named in its frontmatter `tools:` line.

### 3. Tool registration and schemas

`node_modules/playwright/lib/mcp/test/testBackend.js` registers the tool list:

- `planner_save_plan`, `planner_setup_page`, `planner_submit_plan` — `plannerTools.js`
- `generator_setup_page`, `generator_read_log`, `generator_write_test` — `generatorTools.js`
- `test_list`, `test_run`, `test_debug` — `testTools.js`
- every `browser_*` tool from Playwright's browser tool set, **wrapped**: for action, assertion and input tools the
  wrapper adds a required `intent` string ("the test step description") to the schema.

Schemas are Zod objects. Examples:

| Tool | Input schema (from the source) |
| --- | --- |
| `planner_setup_page` | `project?: string`, `seedFile?: string` |
| `generator_setup_page` | `plan: string`, `project?: string`, `seedFile?: string` |
| `generator_write_test` | `fileName: string`, `code: string` |
| `test_run` | `locations?: string[]`, `projects?: string[]` |
| `test_debug` | `test: { id: string, title: string }` |
| `planner_save_plan` | `overview`, `suites[{ name, seedFile, tests[{ name, file, steps[{ perform?, expect[] }] }] }]`, `name`, `fileName` |

### 4. Execution

`TestServerBackend.callTool(name, args)`:

1. Finds the tool by name; an unknown name throws `Tool not found: … Available tools: …`.
2. Validates the arguments with the tool's Zod schema (`inputSchema.parse(args || {})`).
3. Runs the handler.

The key design point is the **paused seed test**:

- `planner_setup_page` / `generator_setup_page` run the seed test (`tests/seed.spec.ts`, which signs in as Requester
  and opens the workspace) and leave it **paused** at the end.
- Every `browser_*` call is then forwarded into that paused test (`context.sendMessageToPausedTest(...)`), so the
  agent acts on a real Playwright `page` inside the test runner.
- The generator's actions are journaled; `generator_read_log` returns the log (with recommended locators), and
  `generator_write_test` writes a file — only inside a project's `testDir` (`resolveWithinRoot` + `isPathInside`).

### 5. Responses and errors

- A result is MCP content, usually `{ content: [{ type: "text", text: "..." }] }` (snapshots, test output, logs).
- Any exception inside a handler is caught and returned as `{ content: [{ type: "text", text: String(e) }], isError: true }` —
  the agent sees the error text and can react; the server keeps running.
- Setup tools report `isError: true` when the seed test did not reach the paused state (for example when sign-in failed).
- `generator_write_test` throws "Please setup page … first" or "No test runner found …" when called out of order.

### 6. Authentication and permissions

The MCP server has **no authentication or per-tool permission of its own**; it trusts its parent process over stdio.
Control is applied around it:

| Control | Where | Effect |
| --- | --- | --- |
| Agent tool lists | `tools:` frontmatter in [.claude/agents/](../../.claude/agents/) | An agent can call only the MCP tools it lists (e.g. the healer has no write tools at all). |
| Event hook | [.claude/settings.json](../../.claude/settings.json) matches `mcp__playwright-test__.*` for [agent-events.mjs](../../.claude/hooks/agent-events.mjs) | Every MCP call is recorded (redacted) for the dashboard. It never blocks. |
| Approval hooks | `require-approved-cases.mjs` (Write/Edit/MultiEdit), `guard-shell-writes.mjs` (Bash/PowerShell) | They do **not** match MCP tools, so they do not see `generator_write_test` or `planner_save_plan` writes. |
| Dashboard allow-lists | `allowedTools()` in [dashboard/server/agent-runs/manager.ts](../../dashboard/server/agent-runs/manager.ts) + `--permission-mode dontAsk` | A dashboard run may use only the listed MCP tools; `generator_write_test`, `planner_save_plan` and `browser_run_code_unsafe` are not on any list, so specs are written with Write/Edit and the approval hook checks them. |
| `--strict-mcp-config` | dashboard runs | No other MCP server or connector is reachable. |

## Tool reference

Built from the tools the agents actually list. "Validation" means what the server checks; the agent-side rules are in
[04-agentic-workflow.md](04-agentic-workflow.md).

### Setup, plan, generate and test tools

| Tool | Purpose | Input | Output | Validation | Called by |
| --- | --- | --- | --- | --- | --- |
| `planner_setup_page` | Run the seed test and pause, ready for exploration | `project?`, `seedFile?` | seed test output | Zod; `isError` if not paused | planner, test-case-writer |
| `planner_save_plan` | Save an exploration plan as Markdown | plan object, `name`, `fileName` | file written | Zod; path resolved inside the workspace | planner (exploration mode only) |
| `generator_setup_page` | Run the seed test, start the action journal | `plan`, `project?`, `seedFile?` | seed output | Zod; `isError` if not paused | generator |
| `generator_read_log` | Return the journal of performed actions with suggested code | none | log text | must be set up first | generator |
| `generator_write_test` | Write the generated spec file | `fileName`, `code` | "Test written to …" | must be set up; file must be inside a project `testDir` | generator (CLI only; not allowed in dashboard runs) |
| `test_list` | List the project's tests | none | test list | Zod | healer |
| `test_run` | Run tests | `locations?`, `projects?` | run output | Zod | healer |
| `test_debug` | Run one test and pause at the failure | `test: { id, title }` | output; test paused for inspection | Zod | healer |

### Browser tools (forwarded into the paused test)

| Tool | Purpose | Input (main fields) | Output | Called by |
| --- | --- | --- | --- | --- |
| `browser_snapshot` | Accessibility snapshot of the page | none | role/name tree | all four |
| `browser_navigate`, `browser_navigate_back` | Go to a URL / back | `url` | snapshot | planner, writer, generator (navigate) |
| `browser_click`, `browser_hover`, `browser_drag` | Pointer actions | element description + ref, `intent` | snapshot | planner, writer, generator |
| `browser_type`, `browser_press_key`, `browser_select_option`, `browser_file_upload` | Input | element, text/key/values/paths, `intent` | snapshot | planner, writer, generator |
| `browser_handle_dialog` | Accept/dismiss a dialog | `accept`, `promptText?` | snapshot | planner, generator |
| `browser_wait_for` | Wait for text or time | `text?` / `textGone?` / `time?` | snapshot | planner, writer, generator |
| `browser_verify_element_visible`, `browser_verify_list_visible`, `browser_verify_text_visible`, `browser_verify_value` | Assertions recorded into the journal | element / text / value, `intent` | pass/fail | generator |
| `browser_evaluate` | Run a JavaScript function on the page | `function`, element? | result | planner, generator, healer |
| `browser_run_code_unsafe` | Run Playwright code | code | result | planner (CLI only) |
| `browser_console_messages`, `browser_network_request(s)` | Read console and network | filters | messages / requests | planner, healer |
| `browser_generate_locator` | Produce a Playwright locator for an element | element ref | locator expression | healer |
| `browser_take_screenshot` | Screenshot | options | image | planner |
| `browser_close` | Close the page | none | — | planner, writer |

Exact browser-tool argument names come from Playwright's own browser tool set and can change between Playwright
versions; the table lists the main fields.

## Roles, side by side

| Term | In this repository | Example |
| --- | --- | --- |
| **AI agent** | A Claude model run as a subagent with a prompt and a tool list | `playwright-test-healer` |
| **MCP client** | The program that connects to MCP servers and hands their tools to the model | Claude Code (CLI or `claude -p` from the dashboard) |
| **MCP server** | A process that offers tools over MCP | `playwright run-test-mcp-server` started from `.mcp.json` |
| **MCP tool** | One named, schema-checked operation on the server | `browser_snapshot`, `test_run` |
| **Playwright browser** | The real Chromium (default project) page the tools act on, inside the paused seed test | the page signed in as Requester |
| **Playwright Test Runner** | The engine that loads `playwright.config.ts`, runs specs and reporters | `npx playwright test`, or `test_run` through MCP |

## Sequence: an agent explores, then the healer debugs

```mermaid
sequenceDiagram
  participant A as Agent (model)
  participant CC as Claude Code (MCP client)
  participant S as Playwright Test MCP server
  participant TR as Test runner
  participant B as Browser page
  participant APP as ASL P2P app

  CC->>S: spawn over stdio (from .mcp.json)
  CC->>S: initialize + tools/list
  S-->>CC: tool names + JSON schemas
  A->>CC: call planner_setup_page (seedFile tests/seed.spec.ts)
  CC->>S: tools/call planner_setup_page
  S->>TR: run seed test, pause at end
  TR->>B: sign in as Requester
  B->>APP: /login → /app/workspace
  S-->>CC: output (paused)
  A->>CC: call browser_snapshot
  CC->>S: tools/call browser_snapshot
  S->>TR: sendMessageToPausedTest(callTool)
  TR->>B: ariaSnapshot
  S-->>CC: role/name tree
  A->>CC: call test_debug (test id, title)
  CC->>S: tools/call test_debug
  S->>TR: run test, pause on failure
  S-->>CC: error + paused
  A->>CC: call browser_generate_locator
  S-->>CC: getByRole(...) suggestion
  Note over S,CC: any handler exception returns isError true with the text
```

## Findings and gaps

| Finding | Status |
| --- | --- |
| The MCP server is Playwright's, configured in one line; there is no project-specific MCP code to maintain. | Implemented |
| MCP calls are recorded for the dashboard through the event hook. | Implemented |
| MCP tools that write files (`generator_write_test`, `planner_save_plan`) bypass the Write/Edit approval hook. The dashboard removes them from its allow-lists; the CLI flow relies on instructions plus `cases:check` at Gate 3, pre-commit and CI. | Partially implemented |
| No authentication on the MCP server itself (stdio, trusted parent). Acceptable because it is never exposed on a port here. | By design |
| The agents' browser is headed by default (`--headless` not passed). | Observation |
