---
description: Requirement Studio → automation for the approved cases of a requirement. Writes specs and page-object changes for review in the QA Command Center (Code Changes & Review).
argument-hint: <REQ-ID, e.g. REQ-2026-001>
---

Automation for requirement **$ARGUMENTS** (a Requirement Studio ID from the QA Command Center).

The code is reviewed and approved **in the dashboard** (Code Changes & Review): a reviewer approves each file after
a passing quality run, and approving stages exactly the reviewed content (`git add`). You write code; you never
`git add`, commit, push or merge it.

## 1. Check the input
1. `$ARGUMENTS` must look like `REQ-2026-001`. Otherwise stop and say so.
2. Find the cases of this requirement: every case in `test-cases/**` with `- **Requirement:** $ARGUMENTS`.
   Only cases with `- **Status:** Approved` are automated. Cases that are Draft, Needs-update or Deprecated are
   not: list them and say they need approval in the dashboard first. If there are no approved cases, stop.
   Cases already `Automated` are left alone unless a review note (below) names them. When a Test Lead has locked the
   scope in the dashboard, Draft cases of this requirement are deferred on purpose — do not flag them as blocking.
3. Read `test-plans/$ARGUMENTS.md` (the approved plan, for context and priorities) and `requirements/$ARGUMENTS.md`.
   If the requirement names an **Application URL**, tests must run against that build: a dashboard-started run already
   has it as `BASE_URL`; when run by hand and `BASE_URL` (`.env`) differs, say so before running any test. Never put
   the URL in a spec or page object (specs use relative paths; the base URL comes from the config).
4. Read `## Review history` at the end of the plan: lines such as "… requested changes on code tests/…" or
   "… rejected code src/…" are reviewer notes on earlier generated code. Apply every requested change; for a rejected
   file, rethink the approach the note criticises instead of writing the same code again.

## 2. Plan and build
Read `.claude/workflow/gated-automation.md`. Run **Step 0** (clean baseline), then:

1. **Gate 2** as written: `playwright-test-generator` in **PLAN-ONLY mode** with the approved cases, check the plan
   against `CLAUDE.md`, show the tables and ask the user to approve the plan. Reuse existing page objects, fixtures
   and utilities; every test title starts with its case ID.
2. **Build** as written (BUILD mode, one agent per spec file). Never overwrite an approved or protected file: the
   approval hook asks before any change to an existing locator, and a "no" there means the plan must change.
3. Run `npm run typecheck`, `npm run lint`, `npx playwright test <new or changed specs> --project=chromium` and
   `npm run cases:check`. Do **not** run specs that create, submit or approve records without asking the user first
   (shared demo data). If tests fail, run **Gate 4** (the healer proposes; you apply only approved fixes).

## 3. Mark the cases
Set every case that now has a passing (or deliberately `fixme`/`fail`) test to `- **Status:** Automated` and fill
`- **Automated in:**` with the spec path. The approval hook asks the user to confirm this edit; that prompt is
expected.

## 4. Hand over for review
Do **not** run Gate 3's `git add`, and do not run Finish step 3. Instead report:
- the files written or changed (`git status --short -- tests src`), the test titles and their case IDs;
- typecheck, lint, test and cases:check results, and anything that was outside the approved plan;
- that the reviewer now opens QA Command Center → **Code Changes & Review**, filters on `$ARGUMENTS`, runs the
  quality checks and approves, rejects or requests changes per file. Requested changes come back as notes in the
  plan's review history: run `/automate-requirement $ARGUMENTS` again to apply them.

Never commit, push or merge.

## Started from the QA Command Center
A run started from the dashboard (Automation tab) is unattended, so nobody can answer a prompt. It runs in two
steps, and the decisions you would ask for become **proposals** in the run's proposals file, which people decide in
the dashboard:
- **Step 1 (plan):** Step 0 and Gate 2 steps 1-3 only; the plan becomes one `automation_plan` proposal. No code.
- **Step 2 (build):** starts only after a person approved that plan in the dashboard (this replaces Gate 2 step 4).
  Build exactly the approved plan. A changed existing locator, every healer fix (Gate 4) and every case to mark
  Automated (section 3) are written as proposals and never applied by the run; the dashboard applies each one a
  person approves.
The instructions the run receives say exactly which steps apply.
