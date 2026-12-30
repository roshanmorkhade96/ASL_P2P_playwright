# Gated automation workflow

Shared procedure for `/new-requirement`, `/agentic-test` and `/heal-tests`. The **main thread** (you, not a
subagent) runs every gate: subagents cannot ask the user anything, so they only produce drafts and
proposals, and you stop for approval between them.

Never skip a gate, merge two gates into one question, or treat silence, an earlier approval, or a
subagent's report as approval. A gate is passed only by the user's answer to that gate's question.

Requirement Studio runs (`/plan-requirement`, `/write-cases`) use the QA Command Center as their approval gate for
the plan and the cases (Gate 1): a Test Lead approves there, and the dashboard writes the Status / Approved lines. Those
commands use Step 0 below and never approve anything themselves. An approved plan or case is changed only through a
change request approved in the dashboard; when that leaves a plan "Changes requested" or cases "Needs-update", the
next `/plan-requirement` or `/write-cases` run reads the request from the plan's `## Review history`.

Runs started from the QA Command Center (Agent Execution Manager) are unattended: no one can answer a gate's
question there. For `/automate-requirement` and `/heal-tests` the dashboard is the gate instead. Gate 2's plan, Gate 4's
fixes, changed existing locators and marking cases Automated are written as proposals, and a person decides each one in the
dashboard; the dashboard applies what was approved. Gate 3 is Code Changes & Review. The run's instructions say which
steps apply. Such a run never treats its own proposal as approved.

## Step 0 — Clean baseline

1. Run `git status --porcelain`. The git **index** is the "last approved" state: `git diff` (working tree vs
   index) shows exactly what is waiting for review.
2. If there are unstaged changes or untracked files **outside** what this run will touch, ask the user
   (AskUserQuestion) whether to stage them as the baseline (`git add -A`) or stop. Do not stage silently.
3. Note today's date and the approver name: `git config user.name`, or "user" if unset.
4. **Jira card** (only when the run has a Jira key): if you are on `main`, create the work branch
   `git switch -c <key-lowercase>-<slug>` (e.g. `p2p-5-approve-requisition`); the key in the branch name is what
   moves the card later. Then `npm run jira:move -- "In Progress" <KEY>` (To Do → In Progress).

## Jira board — who moves the card

| Column      | Moved by                                                                    |
| ----------- | --------------------------------------------------------------------------- |
| To Do       | the person who creates the issue                                            |
| In Progress | you, at Step 0 (`npm run jira:move`)                                        |
| In Review   | `.github/workflows/jira-pr-status.yml` when the PR is opened (Gate 5)        |
| Done        | `.github/workflows/jira-pr-status.yml` when the PR is merged (Gate 6), only |

Never move a card to In Review or Done yourself, and never ask Jira to: those columns follow the PR.

## Gate 1 — Approve the plain-English test cases

Input: the change summary from the `test-case-writer` agent (new / changed / proposed-for-retirement cases,
plus open questions).

1. Show the user, per case: ID, title, priority, and the steps and expected results **in full** for new or
   changed cases. For changed cases show what changed. List the open questions from the agent.
2. AskUserQuestion — "Do you approve these test cases?":
   - **Approve all**
   - **Approve some** (the user names which IDs in "Other"/notes; the rest stay Draft)
   - **Request changes** (the user's notes go back to `test-case-writer`, then repeat Gate 1)
   - **Reject** (delete the new Draft cases, revert changed ones with `git checkout -- <file>`, stop)
3. On approval, **you** edit the case files: set `Status: Approved` and `Approved: <name>, <date>` for the
   approved IDs, and `Status: Deprecated` for approved retirements. The approval hook will show a
   confirmation prompt for this edit; that prompt is the hard gate, so expect it.
4. `git add test-cases/` — the approved cases are now the baseline.

## Gate 2 — Approve the automation plan (before any code is written)

1. Launch `playwright-test-generator` in **PLAN-ONLY mode** (see its "Modes" section) with the approved
   cases. It explores the live app and returns a proposed plan; it writes no files.
2. Check the plan yourself against `CLAUDE.md` (locator priority, no raw selectors in specs, fixtures).
   For every **changed** existing locator, run Grep to list every spec and page object that uses it.
3. Show the user the plan as tables:
   - **Specs:** case ID → spec file → test title(s) (each title starts with the case ID)
   - **New locators / methods:** page object → name → locator → why this locator (testid / role / text)
   - **Changed locators:** page object → name → old → new → evidence → other specs affected
   - **New page objects / fixtures / test data**
4. AskUserQuestion — "Approve this automation plan?": **Approve** / **Request changes** (re-plan with
   notes) / **Cancel** (stop; approved cases stay Approved for later).

## Build — implement exactly the approved plan

1. **Changed existing locators:** apply them yourself, in the main thread, exactly as approved. The approval
   hook asks for confirmation on each one; that prompt is expected.
2. Launch `playwright-test-generator` in **BUILD mode** with the approved plan, one agent per spec file.
   Run agents in parallel only when they touch different page objects; otherwise run them one after
   another, so two agents never edit the same file.
3. If a generator reports that it needed something outside the plan, do not accept that silently: add it
   to the Gate 3 review and call it out explicitly.

## Gate 3 — Review the code diff

1. Run `npm run typecheck`, `npx playwright test <spec files> --project=chromium` and `npm run cases:check`.
2. Show the user: `git status --short`, then `git diff --stat`, then the full `git diff` for
   `src/pages/**`, `src/fixtures/**` and `src/data/**`, plus the full text of every new spec file
   (untracked files do not appear in `git diff`). Then give the typecheck, test and cases:check results.
   Flag anything that was not in the approved plan.
3. AskUserQuestion — "Accept these code changes?":
   - **Accept** → continue to Gate 4 (if any test failed) or Finish
   - **Request changes** → apply the user's notes yourself or via the generator, then repeat Gate 3
   - **Reject and revert** → `git checkout -- <modified files>` and delete the new files this run created
     (list them first; never `git clean` the whole repo). Approved cases stay Approved.

## Gate 4 — Approve each fix (only if tests fail)

1. Launch `playwright-test-healer` (it is **propose-only**; it edits nothing) on the failing tests.
2. For each proposal show: test, root cause, category (`locator` / `test-logic` / `expected-value` /
   `app-defect`), file, old → new, evidence, other specs affected.
3. AskUserQuestion, one question per proposal (at most 4 per call): **Apply** / **Skip** /
   **Mark test.fixme with this explanation** / **It is an app defect, mark test.fail**.
   - `expected-value` changes mean the app behaves differently from the approved case. Say so plainly, and
     suggest updating the case (→ Needs-update → Gate 1) rather than quietly changing the assertion.
4. Apply the approved fixes yourself (the hook asks again for any locator change), re-run the affected
   specs **and every other spec that uses a changed page object**, and repeat Gate 4 for new failures.
   Stop after 3 rounds and report what is still failing.

## Finish

1. Set every case that now has a passing (or deliberately `fixme`/`fail`) test to `Status: Automated` and
   fill `Automated in:`. The approval hook asks you to confirm this edit.
2. `npm run typecheck` and `npm run cases:check` must pass.
3. `git add` the accepted files so they become the new baseline.
4. Report: requirement, cases (new / changed / retired, with IDs), spec files, page objects and locators
   added or changed, pass / fail / fixme counts, and anything still open.
5. Without a Jira key, or when the user did not ask for a PR, stop here: do **not** commit unless the user
   asks. Otherwise continue with Gate 5.

## Gate 5 — Open the pull request (card → In Review)

Needs the GitHub CLI (`gh auth status`); if it is missing, say so and stop after Finish.

1. Show the user: branch name, the commit message you will use (`<KEY>: <summary>`), and `git diff --cached --stat`.
2. AskUserQuestion — "Commit, push and open a pull request for <KEY>?": **Open PR** / **Not yet** (stop; the
   work stays staged).
3. On **Open PR**: `git commit`, `git push -u origin <branch>`, then
   `gh pr create --base main --title "<KEY>: <summary>" --body <cases, specs, results>`. Opening the PR moves the
   card to In Review (GitHub Action). Give the user the PR link.

## Gate 6 — Merge the pull request (card → Done)

1. `gh pr checks <number> --watch` until the checks finish. If any check fails, show which one and why
   (`gh run view --log-failed`), fix it through the gates above, push, and wait again. Never merge red.
2. AskUserQuestion — "All checks on PR #<number> passed. Merge it into main?": **Merge** / **Not yet** (stop;
   the card stays In Review and the PR stays open).
3. On **Merge**: `gh pr merge <number> --merge --delete-branch`, then `git switch main` and `git pull`.
   The merge moves the card to Done (GitHub Action). This approval in the chat is the PR approval: never
   merge without it, and never merge a PR the user did not ask you to open.
