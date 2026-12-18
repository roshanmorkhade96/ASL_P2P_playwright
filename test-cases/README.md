# Test cases (plain English)

This folder is the **source of truth** for what we test. Every automated test in `tests/` belongs to a
case here, and no case is automated until a person has approved it.

Cases are written for people, not for code: a manual tester or business analyst should be able to run
them by hand. No selectors, no code, no test-id names. Technical notes for automation go in the
"Notes for automation" section at the bottom of a file, never in the steps.

## Folder layout

One file per feature, grouped like `tests/`:

```
test-cases/
  auth/login.md              -> tests/auth/login.spec.ts
  workspace/workspace.md     -> tests/workspace/workspace.spec.ts
  requisitions/create.md     -> tests/requisitions/create.spec.ts   (example of a later feature)
```

## Case format

Copy this block. The scripts parse the heading and the `Status` line, so keep their shape exactly.

```markdown
### AUTH-02 — Budget Holder lands on "My tasks"
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-12
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on the login page.

**Steps:**
1. Choose "Budget Holder" in "Sign in as".
2. Click "Continue".

**Expected:**
- The workspace opens with the heading "My tasks".
- The top bar shows the role "Budget Holder".
```

- **ID:** feature prefix + two digits (`AUTH-01`, `WS-02`). IDs are never reused. A new feature picks a new
  prefix. Do not use `PR`, `PO` or `INV` as prefixes: the app numbers its own records that way (`PR-2026-1088`).
- **Priority:** High / Medium / Low.
- **Criticality** (optional, after Priority): `Critical` for a critical business flow, otherwise `Normal`. Cases
  written by `/write-cases <REQ-ID>` always have it; critical cases feed the mandatory manual-validation sample in the
  QA Command Center. A case without the line counts as `Normal`.
- **Requirement:** the requirement or Jira key the case came from (`REQ-12`, `P2P-12`), or `—`.
- **Automated in:** spec file path once automated, otherwise `—`.
- **Approved:** `<name>, <YYYY-MM-DD>` once approved.

## Status lifecycle

| Status | Meaning | Who sets it |
|---|---|---|
| `Draft` | Written by the agent or a person, not reviewed yet | case-writer agent |
| `Approved` | Reviewed and accepted at **Gate 1**; may be automated | you, at the gate |
| `Automated` | Has a passing (or deliberately `test.fail` / `fixme`) test in `tests/` | workflow, after Gate 3 |
| `Needs-update` | The requirement changed; the test may be out of date | case-writer agent on a changed requirement |
| `Deprecated` | No longer applies; its test should be removed | you, at the gate |

Only `Approved` and `Automated` cases may appear in a spec. A hook
(`.claude/hooks/require-approved-cases.mjs`) blocks any agent edit to `tests/**/*.spec.ts` that refers to a
case in any other status, or to an ID that does not exist.

## Linking cases to tests

Each Playwright test title starts with its case ID:

```ts
test('AUTH-02 budget holder lands on my tasks', async ({ loginPage, workspacePage }) => { ... });
```

One case may map to several tests (for example one test per role). Run `npm run cases:check` to list
approved cases with no test, tests with no case, and `Automated` cases whose test is missing.
