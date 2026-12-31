---
description: Requirement Studio → test plan. Writes test-plans/<REQ-ID>.md (Status Draft) for the Test Lead to review in the QA Command Center.
argument-hint: <REQ-ID, e.g. REQ-2026-001>
---

Test plan for requirement **$ARGUMENTS** (a Requirement Studio ID from the QA Command Center).

This is the first agent step of the dashboard lifecycle (v2). The Test Lead approves the plan **in the dashboard**,
not here: never set the plan's Status to anything but `Draft`, and never approve anything yourself.

## 1. Check the input
1. `$ARGUMENTS` must look like `REQ-2026-001`. Otherwise stop and say so.
2. Read `requirements/$ARGUMENTS.md`. It is written by the dashboard when the Test Lead approves the analysis and
   holds the exact requirement text plus the Test Lead's clarifications. If it does not exist, stop: the analysis is
   not approved yet ("Approve for planning" in Requirement Studio).
   If its header names an **Application URL**, that is the build to explore. A run started from the dashboard already
   has it as `BASE_URL`; when run by hand, compare it with `BASE_URL` (`.env`) and, if they differ, say so in your report
   instead of quietly exploring another build.
3. If `test-plans/$ARGUMENTS.md` exists, read it, especially `## Review history` at the end: each "requested
   changes", "rejected" or "approved change request CR-n … on the plan" line is a reviewer note you must apply in this
   new version. Keep the review history as it is. An Approved plan is locked: rewrite it only when its Status is
   "Changes requested" or "Rejected".

## 2. Plan
Launch the `playwright-test-planner` agent in **REQUIREMENT PLAN mode** (see its "Modes" section) with: the
requirement file path, the REQ-ID, the reviewer notes (if any) and the template below. It **must explore the live
app** before writing the plan: at least one `browser_navigate` to the landing screen of every role named in the
requirement, a `browser_snapshot` to read the real labels, and enough clicks to confirm the entry points the
scenarios will touch. Record what it saw at the top of its report (role → landing URL → observed screen title and
primary actions) so a reviewer can tell the plan is grounded in reality, not the requirement doc alone. It returns
the plan as Markdown and writes no files.

Check the result yourself before writing it:
- every requirement rule maps to at least one scenario (the "Requirement ref" column);
- missing or unclear points are listed under **Missing information** / **Ambiguities**, never filled in by guessing;
- critical business flows are marked `Yes` in the "Critical" column;
- nothing in it is code, selectors or test IDs.

## 3. Write the file
Write `test-plans/$ARGUMENTS.md` with exactly this shape (the dashboard reads these headings; keep their names):

```markdown
# Test plan — <REQ-ID> — <requirement title>

- **Requirement:** <REQ-ID> version <n> (from requirements/<REQ-ID>.md)
- **Status:** Draft
- **Approved:** —

## Analysis
### Functional requirements
### Non-functional requirements
### Business rules
### Acceptance criteria
### User roles
### Dependencies
### Missing information
### Ambiguities
### Critical business flows

## Features and components
(features → sub-features → testable components)

## Scenarios
| ID | Scenario | Type | Requirement ref | Critical | Test data |
| --- | --- | --- | --- | --- | --- |
| S-01 | ... | positive / negative / boundary / edge | rule or acceptance criterion | Yes / No | ... |

## Test data

## Test strategy
(levels, what is automated vs manual, shared demo data impact, risks)

## Review history
(kept from the previous version; the dashboard appends reviewer decisions here)
```

Write `None stated.` under a heading with nothing to say, never leave it empty or invent content.

## 4. Report
Tell the user: the file written, the number of scenarios (how many critical), the open questions, and that the Test
Lead now reviews it in Requirement Studio → the requirement → **Test plan**. Do not commit.
