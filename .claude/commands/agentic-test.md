---
description: Explore a feature with no written requirement → plain-English cases (approval) → automation (approvals at every step)
argument-hint: <feature to cover, e.g. "purchase requisitions" or a URL path>
---

Cover the feature **$ARGUMENTS** by exploring the live app (there is no written requirement).

Read `.claude/workflow/gated-automation.md` now and follow it exactly. It defines Step 0, Gates 1–4, Build
and Finish.

1. Run Step 0.
2. Launch the `test-case-writer` agent with: "Requirement: explore the feature '$ARGUMENTS' in the live app
   and write cases for what it does today. Requirement ID: `—`." Tell it to put anything that looks like a
   defect under open questions, not into expected results.
3. Run Gate 1, Gate 2, Build, Gate 3, Gate 4 (if needed) and Finish from the workflow file.

For a written requirement or a Jira issue, use `/new-requirement` instead.
