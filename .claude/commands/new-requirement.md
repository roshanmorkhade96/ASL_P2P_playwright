---
description: New or changed requirement → plain-English test cases (approval) → automation plan (approval) → code (approval) → fixes (approval)
argument-hint: <requirements/file.md|.docx|.pdf | Jira key like P2P-12 | short description>
---

New or changed requirement: **$ARGUMENTS**

Read `.claude/workflow/gated-automation.md` now and follow it exactly. It defines Step 0, Gates 1–4, Build
and Finish. Below is only what is specific to this command.

## 1. Capture the requirement (before Gate 1)
- **File path** (`.md`, `.txt`, `.docx`, `.pdf`): read it. For `.docx` use the docx skill; for `.pdf` use the
  Read tool. If the file is outside `requirements/`, copy its text into `requirements/` (see below).
- **Jira key** (pattern `[A-Z]+-\d+`): run `node scripts/jira-fetch.mjs <KEY>`. It reads the ticket from the
  project's own Jira site (`JIRA_*` in `.env`) and writes the snapshot `requirements/<KEY>-<slug>.md` (date and
  Jira URL at the top) so cases trace to the exact text they were written from; then read that file. Use the
  Atlassian MCP tools (`getAccessibleAtlassianResources`, `getJiraIssue`) only if the script reports missing
  `JIRA_*` settings, and only when the MCP site is the project's Jira site.
- **Free text**: save it as `requirements/REQ-<NN>-<slug>.md` (next free number).
- Requirement ID for the cases: the Jira key, or `REQ-<NN>`.
- Summarise the requirement for the user in 3–6 bullets. If it is too vague to test (no expected
  behaviour stated), ask the user to clarify before going on.

If a snapshot for this requirement already exists, this is a **changed requirement**. Show the user a short
"what changed" between the old snapshot and the new text, then overwrite the snapshot (git keeps the old
one in the index for comparison).

## 2. Draft the cases → Gate 1
Run Step 0, then launch the `test-case-writer` agent with: the requirement file path, the requirement ID,
the feature area if obvious, and (for a changed requirement) the "what changed" summary. Then run
**Gate 1** with its change summary. Cases marked Needs-update go through Gate 1 like new ones.

## 3. Automate → Gates 2, 3, 4 → Finish
Automate only the cases approved at Gate 1 in this run (new ones, and re-approved Needs-update ones whose
tests must change). Follow Gate 2, Build, Gate 3, Gate 4 and Finish from the workflow file.

For approved retirements (Deprecated cases), include deleting their tests in the Gate 2 plan.

## 4. Jira key runs → Gates 5 and 6
For a Jira key, Step 0 moves the card to In Progress, and after Finish run **Gate 5** (open the PR → In
Review) and **Gate 6** (merge after green checks → Done) from the workflow file.
