---
description: Diagnose failing tests and apply locator or test fixes only after approval of each one
argument-hint: [spec file, folder, case ID or REQ-ID; default = whole suite]
---

Heal failing tests for: **$ARGUMENTS** (empty = the whole suite on Chromium).

Read `.claude/workflow/gated-automation.md` now. Run **Step 0**, then:

1. Run the tests: `npx playwright test $ARGUMENTS --project=chromium` (if `$ARGUMENTS` is a case ID such as
   `AUTH-01`, use `-g "AUTH-01"`). If `$ARGUMENTS` is a Requirement Studio ID such as `REQ-2026-001`, run the
   tests of that requirement's cases (every case with `- **Requirement:** $ARGUMENTS`; `-g "ID1|ID2|…"`). If
   everything passes, say so and stop.
2. Run **Gate 4** from the workflow file on the failures. The healer only proposes; you apply each fix only
   after the user approves it.
3. Run **Gate 3** on the resulting diff (typecheck, the affected specs and every spec sharing a changed page
   object, `npm run cases:check`).
4. If an approved fix changed what a test expects, tell the user which case's plain-English text no longer
   matches. Offer to update the case: it goes back to Needs-update and through Gate 1.
5. `git add` the accepted files — except for a REQ-ID run: there the fixes are reviewed in the QA Command Center
   (Code Changes & Review), which stages them on approval, so do not `git add`. Report what was fixed, skipped, marked fixme/fail, and still failing.

**Started from the QA Command Center** (a REQ-ID, unattended): steps 1 and 2 only. Every fix the healer proposes is
written as an `edit` proposal in the run's proposals file instead of being asked about or applied; a person approves or
rejects each one in the dashboard (Gate 4), the dashboard applies the approved ones, and Code Changes & Review checks
and stages them. The run edits no file itself.
