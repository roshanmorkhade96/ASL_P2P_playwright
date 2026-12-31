---
description: Requirement Studio → test cases from the approved plan. Writes Draft cases (Requirement = REQ-ID) for review in the QA Command Center.
argument-hint: <REQ-ID, e.g. REQ-2026-001>
---

Test cases for requirement **$ARGUMENTS** (a Requirement Studio ID from the QA Command Center).

The Test Lead approves cases **in the dashboard**. You only write `Draft` (or `Needs-update`) cases; the approval
hook blocks anything else anyway.

## 1. Check the input
1. `$ARGUMENTS` must look like `REQ-2026-001`. Otherwise stop and say so.
2. Read `test-plans/$ARGUMENTS.md`. Its header must say `- **Status:** Approved`. If not, stop: the plan is not
   approved yet (Requirement Studio → **Test plan**). Do not work from an unapproved plan.
3. Read `requirements/$ARGUMENTS.md` (the requirement text and clarifications). If its header names an
   **Application URL**, that is the build to explore; a dashboard-started run already has it as `BASE_URL`. When run by
   hand and `BASE_URL` (`.env`) differs from it, say so in your report.
4. Read `## Review history` at the end of the plan: lines about cases ("requested changes on case …", "rejected
   case …", "approved change request CR-n … on case …") are reviewer notes. Apply every "requested changes" note
   and every approved change request to that case (keep its ID, Status `Needs-update`); do not bring a rejected case
   back. A change request on the plan means the plan changed: check every case against the approved plan again.
   Never change the text of an Approved or Automated case that no note asks you to change.

## 2. Write the cases
Run Step 0 of `.claude/workflow/gated-automation.md` (clean baseline), then launch the `test-case-writer` agent
with: the plan file, the requirement file, the requirement ID `$ARGUMENTS`, the reviewer notes, and this instruction:

- one or more cases per plan scenario; name the scenario in the case title or notes so it can be traced;
- `- **Requirement:** $ARGUMENTS` on every case;
- `- **Criticality:** Critical` for cases from scenarios marked Critical = Yes, otherwise `Normal`;
- `Status: Draft` for new cases, `Needs-update` for changed approved ones; never anything else.

## 3. Report
Show the agent's change summary (new / changed / covered / open questions) and tell the user the Test Lead reviews
the cases in Requirement Studio → the requirement → **Test cases** (one by one or in bulk). Do not run Gate 1 here:
the dashboard is the approval gate for this command. Do not commit.
