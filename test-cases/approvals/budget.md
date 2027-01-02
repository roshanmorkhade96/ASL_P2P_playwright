# Budget check and classification

Only the Budget Holder sees budget figures. The Requester raises the need; funding is the approver's decision, so no allocation, availability or classification appears on a Requester's screen. The classification is **Budgeted** or **Not budgeted**, and the Budget Holder must choose one before the first approval or decline goes through. It is advisory: an over-budget request is never blocked. Procurement reads the decision on the register (Budget column) but sees no budget panel.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Budget check and classification"
Spec: tests/approvals/budget.spec.ts

The demo data is shared and resets on every deploy. Requisitions with a total over €25,000 wait for the Budget Holder; requisitions up to €25,000 are auto-approved and never reach the Budget Holder's queue (see routing.md). "Known behaviour — do not raise" in the pack applies: an over-budget request is approved without objection.

## Cases

### BUD-01 — Budget Holder sees the budget panel beside My tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on the login page.

**Steps:**
1. Choose "Budget Holder" in "Sign in as" and click "Continue".
2. On "My tasks", read the budget panel beside the task table.

**Expected:**
- The panel shows the available budget for the financial year.
- The panel shows the committed, pending and after-approval figures.
- Below those figures there is a bar for each category.

### BUD-02 — Panel "pending" figure agrees with the requisitions awaiting the Budget Holder
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks". At least one requisition is Waiting for Approval (if none, first sign in as Requester, raise and submit one totalling about €40,000, then sign in as Budget Holder).

**Steps:**
1. Note the "pending" figure on the budget panel.
2. On "My tasks", under "Pending your action", add up the totals of every requisition listed (convert any £ or $ amounts at £1 = €1.17 and $1 = €0.92).
3. Compare the two numbers.

**Expected:**
- The pending figure equals the total of the requisitions awaiting the Budget Holder.
- Requisitions that are already ordered (In Ordering or Processed) are not part of the pending figure.

### BUD-03 — Approving moves the value from pending to committed
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-03
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** tests/approvals/shared-state-isolated.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition and then, as Budget Holder, approves it. That changes the budget figures and the task lists everyone sees on the shared demo data; run it when nobody else is approving, because the panel is the same for everybody.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> budget move" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00).
2. Click "Submit request". The toast reads "Requisition submitted for approval" with "Now with the Budget Holder." Note the requisition number.
3. Click "Sign out" and sign in as "Budget Holder". On "My tasks", read the budget panel on the right and note the "Pending" figure (for example "€974.3k") and the line "IT: ... of €600.0k remaining" under "By category" (for example "IT: €390.3k of €600.0k remaining").
4. Open the requisition from the list (its next step reads "Approve →"). Under "Budget classification" choose "Budgeted" and click "Approve". The toast reads "Requisition approved" with "Approved as budgeted."
5. Return to "My tasks" and read the "Pending" figure and the IT line again.

**Expected:**
- "Pending" has fallen by the requisition's value: by €39,200.00, shown as 39.2k (for example €974.3k becomes €935.1k).
- The IT remaining figure has fallen by the same 39.2k (for example €390.3k becomes €351.1k).
- "Committed" has risen by the same amount. It is shown in millions with one decimal (for example "€1.8m" became "€1.9m"), so the rise may not be visible; do not rely on it.

### BUD-04 — Approve is not possible without a classification
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-04
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/budget-classification.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition (it stays Waiting for Approval and is never approved here).

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> approve disabled" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request" and note the requisition number.
2. Click "Sign out" and sign in as "Budget Holder". On "My tasks", open the requisition (next step "Approve →").
3. In the panel titled "Budget Holder · Approve", without choosing "Budgeted" or "Not budgeted", look at the buttons "Approve", "Return for changes" and "Decline".
4. Choose "Budgeted" under "Budget classification" and look at the "Approve" button again. Do not press it.

**Expected:**
- At step 3 "Approve" and "Decline" are disabled; "Return for changes" is enabled.
- At step 4 "Approve" is enabled.
- The record does not move: its status is still "Waiting for Approval" and it is still listed under "Pending your action" on "My tasks".
- Reviewer decision (2026-12-11): the app enforces the rule by disabling the button rather than showing "Select whether this requisition is budgeted or not budgeted." Confirmed live on 2026-12-15: that message does not appear.

### BUD-05 — Approve as Budgeted; Budget column reads Budgeted
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-05
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Budget Holder. The case approves it, which changes what every tester sees.

**Steps:**
1. Open the requisition, choose "Budgeted" and press Approve.
2. Open the "Purchase requisitions" register from the side menu and find the requisition.

**Expected:**
- The record moves on (status In Ordering, owner Procurement).
- Its Budget column in the register reads "Budgeted".

### BUD-06 — Approve as Not budgeted is accepted
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-06
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Budget Holder. The case approves it, which changes what every tester sees.

**Steps:**
1. Open the requisition, choose "Not budgeted" and press Approve.
2. Find the requisition in the "Purchase requisitions" register.

**Expected:**
- The approval is accepted; nothing blocks an unbudgeted approval.
- The record moves on to In Ordering and its Budget column reads "Not budgeted".

### BUD-07 — Decline is not possible without a classification
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Budget Holder.

**Steps:**
1. Open the requisition.
2. Type a comment in the comment box (so the missing comment is not the reason), leave the classification empty and look at the Decline button.

**Expected:**
- Decline stays disabled until a classification is chosen, the same as Approve.
- The record does not move; it stays Waiting for Approval.
- Reviewer decision (2026-12-11): the app disables the button rather than showing "Select whether this requisition is budgeted or not budgeted."

### BUD-08 — History names the classification on the approval event
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-08
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Sign in as Budget Holder, open it, choose "Budgeted", type the comment "Funded from FY budget" and approve it. This changes what every tester sees.

**Steps:**
1. Open the approved requisition's history.
2. Read the approval event.

**Expected:**
- The approval event names the classification, for example "Budgeted.", alongside the comment "Funded from FY budget".

### BUD-09 — Requester sees no budget information
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests", with at least one requisition raised by the Requester (if none, raise and submit one first).

**Steps:**
1. Open one of your own requisitions and read the whole record.
2. Return to "My requests" and read the register.

**Expected:**
- No budget figures, allocation, availability or classification appear anywhere on the record.
- There is no Budget column.
- There is no budget panel on the register.
- Probable defect (reviewer, 2026-12-11): in release 0.1.3 the Requester's record page shows a "Budget classification" row (for example "Not budgeted", or "Set by the Budget Holder at approval"). The case stays as written and fails until the app is fixed.

### BUD-10 — Procurement sees the Budget column but no budget panel
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on the login page.

**Steps:**
1. Sign in as Procurement.
2. Open "Purchase requisitions" from the side menu.
3. Read the column headings and look for a budget panel.

**Expected:**
- The Budget column is present.
- No budget panel (available, committed, pending figures) is shown.

### BUD-11 — Over-budget approval is allowed
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-11
- **Data impact:** Creates records, Changes shared records
- **Automation:** Manual only — needs a requisition larger than a category's remaining budget; the seed figures change and cannot be relied on
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks"; read the remaining budget for one category in the panel. Then, as Requester, raise and submit a requisition in that category whose total is greater than that remaining budget (use a large value over €100,000 if needed); note its number. Sign in as Budget Holder again. This changes what every tester sees.

**Steps:**
1. Open the requisition, choose "Budgeted" and press Approve.
2. Return to "My tasks" and read the budget panel.

**Expected:**
- The approval is allowed through; nothing refuses it.
- The figures go negative or the category bar fills.
- Known behaviour (do not raise): an over-budget requisition is approved without objection.

### BUD-12 — My tasks has no Budget column
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** BUD-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks".

**Steps:**
1. Read the column headings of the task table.
2. Read the budget panel beside the table.

**Expected:**
- There is no Budget column in the table.
- The panel beside the table carries the budget figures. (The column was removed in the current release; the Budget column is still on the "Purchase requisitions" register.)

## Notes for automation
- Requisitions over €25,000 are needed to reach the Budget Holder; raise them as Requester first, then sign in as Budget Holder (the signed-in role lives in `sessionStorage`, so each role needs its own sign-in).
- Panel figures change with every run and deploy; compare before and after values, never fixed numbers.
- Amounts that must reach a tier ("about €40,000") depend on catalogue prices; build the total from catalogue items and quantities and read the total on screen.
- BUD-11 depends on seeded category budgets; keep it manual unless a stable category is confirmed.
