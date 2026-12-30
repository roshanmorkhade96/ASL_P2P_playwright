# Budget check

The spend request form checks the requested value against the available budget for the selected cost
centre. When the value is within the budget, the request proceeds normally. When the value exceeds the
budget, the system flags the spend as "unbudgeted" and adds an extra approval step to the route.
Changing the cost centre re-evaluates the flag. This feature group covers R4, BR3 and AC4.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R4 / BR3 / AC4

**Note on live app gaps (release 0.1.3):** The form has no unbudgeted flag, no real-time budget
check at request time, and no extra approval step derived from the budget check at submission. The
existing "Budget classification" field on the requisition detail page is set by the Budget Holder at
approval time, not by the system at request time. All cases in this file are written against the
requirement and are not testable until the product is built.

## Cases

---

### BGC-01 — Spend within budget shows no unbudgeted flag (S-12)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". The cost centre "DUB-ADM — Dublin
administration & facilities" has a known remaining budget (the exact figure is to be confirmed from
the test data setup; use a figure confirmed from the system before running the test).

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract" (or "One-off purchase").
2. Enter "REQ-2026-001 Within budget test" as the title.
3. Enter a value clearly within the remaining budget for cost centre "DUB-ADM" (for example a value
   well below the known remaining budget figure).
4. Select entity "ASL Airlines (Ireland) Ltd · ASLI" and cost centre "DUB-ADM — Dublin
   administration & facilities".
5. Enter purchase category "Facilities", a "Required by" date at least one month ahead, and a brief
   business reason. Add at least one line item.
6. Read the form for any budget flag or warning message.
7. Click "Save draft".

**Expected:**
- No "unbudgeted" flag, warning or banner appears on the form.
- The draft saves successfully.
- The approval route for this requisition does not include an extra budget-approval step.

**Notes:** Scenario: S-12 (R4 / AC4). Budget values for the DUB-ADM cost centre are not supplied;
the tester must confirm the available budget figure before running. Not testable on release 0.1.3.

---

### BGC-02 — Spend above budget is flagged unbudgeted and extra approval is added (S-13)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". The remaining budget for the chosen
cost centre is known (confirm before running). The test will submit a requisition that exceeds
the budget — this changes the approval queue for the Budget Holder and what everyone sees.

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract" (or "One-off purchase").
2. Enter "REQ-2026-001 Unbudgeted flag test" as the title.
3. Enter a value that exceeds the remaining budget for cost centre "DUB-ADM" (for example a value
   €10,000 above the known remaining budget).
4. Select entity "ASL Airlines (Ireland) Ltd · ASLI" and cost centre "DUB-ADM — Dublin
   administration & facilities".
5. Enter purchase category "Facilities", a "Required by" date at least one month ahead, and a brief
   business reason. Add at least one line item.
6. Read the form for any budget flag or warning before saving.
7. Click "Submit request".
8. After submission, sign in as Budget Holder and open "REQ-2026-001 Unbudgeted flag test" in
   "My tasks". Read the approval route shown.

**Expected:**
- After entering the value above the budget, the form shows an "Unbudgeted" flag or a warning
  that the spend exceeds the cost centre budget.
- After submission, the approval route includes an extra approval step for unbudgeted spend (the
  exact name of the step and who performs it are to be confirmed; the requirement states it needs
  "the extra approval it needs").
- The Budget Holder can see the "Unbudgeted" label on the requisition.
- Submitting a requisition changes what other testers see in the shared demo data.

**Notes:** Scenario: S-13 (R4 / BR3). Critical business flow CF5. The requirement does not specify
who performs the extra approval step (Budget Holder or another role) — this is listed in open
questions. Not testable on release 0.1.3.

---

### BGC-03 — Changing the cost centre re-evaluates the unbudgeted flag (S-14)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Two cost centres with different
remaining budgets are available: one with budget remaining above the test value ("DUB-ADM") and
one already exhausted or with budget below the test value.

**Steps:**
1. Click "New purchase requisition" and choose an intention.
2. Enter "REQ-2026-001 Cost centre budget re-eval test" as the title.
3. Enter a value that exceeds the budget of the second (low-budget) cost centre but is within the
   budget of the first (DUB-ADM).
4. Select entity "ASL Airlines (Ireland) Ltd · ASLI" and cost centre "DUB-ADM". Note whether an
   unbudgeted flag appears.
5. Change the cost centre to the second (low-budget) cost centre. Note whether an unbudgeted flag
   appears now.
6. Change the cost centre back to "DUB-ADM". Note whether the flag disappears.

**Expected:**
- When cost centre is "DUB-ADM" (sufficient budget): no unbudgeted flag is shown.
- When cost centre is changed to the low-budget cost centre: an unbudgeted flag appears.
- When changed back to "DUB-ADM": the flag clears and no longer appears.
- The flag is re-evaluated dynamically whenever the cost centre changes.

**Notes:** Scenario: S-14 (R4). Budget values for each cost centre are not supplied; the tester
must check available budgets before running. Not testable on release 0.1.3.

---

## Notes for automation

- Budget figures by cost centre are not supplied in the test data; they must be read from the system
  before each run, as they change with every submitted or approved requisition on the shared demo data.
- BGC-02 submits a requisition that changes the shared approval queue; run when other testers are
  aware, and name the record with a unique timestamp.
- The extra approval step and who performs it are unspecified in the requirement; the automation
  assertion must be updated once the product is built and the route is confirmed.
- DUB-ADM is confirmed as a cost centre available to the Requester in the live app (release 0.1.3).
