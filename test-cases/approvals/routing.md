# Approval routing by value

The tier is worked out from the requisition total in euros, every time it is read; it is never stored. A band runs from its floor **exclusive** to its ceiling **inclusive**, so exactly €25,000 is tier 2 and one cent more is tier 3.

| Tier | Value in euros | Who approves |
|---|---|---|
| 1 | up to €5,000 | Nobody. Approved on submission and the order is raised in the same step |
| 2 | over €5,000 to €25,000 | Nobody. Same as tier 1 |
| 3 | over €25,000 to €100,000 | Budget Holder |
| 4 | over €100,000 | Budget Holder |

A requisition raised in sterling or dollars is converted before the tier is read, at £1 = €1.17 and $1 = €0.92 (fixed, assumed rates: known behaviour, do not raise). A **Retrospective** request goes straight to Procurement, whatever it is worth. Nobody approves their own request.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Approval routing by value"
Spec: tests/approvals/routing.spec.ts

Cases that submit or approve requisitions create and change records everyone sees; the demo data is shared and resets on every deploy. Statuses use the client vocabulary: Draft, Waiting for Approval, In Ordering, Processed, Cancelled.

## Cases

### APR-01 — Tier 1 (about €3,000) is approved on submission and ordered
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-tiers.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case submits a small order that is approved at once; a purchase order is issued to CloudDock Aviation IT on the shared demo data.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> tier 1 video bar" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" (it bills in EUR) and the category "IT". On the line choose the catalogue item "Meeting room video bar" and leave "Qty" at 1 (€2,900.00).
2. Click "Submit request". Read the toast.
3. Open the new requisition from "My requests" and read the status, the order number and "History".

**Expected:**
- Approved on submission: the toast reads "Requisition approved automatically — purchase order issued" with "Approved on submission, no approver required. Purchase order PO-REQ-2026-xxxx issued to CloudDock Aviation IT."
- The record shows status "Processed", the total "€2,900.00" and the order number PO-REQ-2026-xxxx (same digits as the PR number).
- No approver is involved: "History" shows "Draft created" and "Submit request" (text: "Approved on submission, no approver required. ..."), and no Budget Holder entry.

### APR-02 — Tier 2 (about €20,000) is approved on submission
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-02
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition in EUR with catalogue lines totalling about €20,000.
2. Submit it; note its number.

**Expected:**
- Same as a tier 1 request: the toast says the purchase order was issued, and the record is at Processed with a PO number.
- No approver is involved.

### APR-03 — Exactly €25,000 is still auto-approved
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-tiers.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case submits an order that is approved at once; a purchase order is issued to Northlight Communications on the shared demo data. The form shows no price or total, so the total is read on the record after submitting.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> exactly 25000" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI". Set "Purchase category" to "Marketing & communications". On the line choose the catalogue item "Trade event stand (per event)" and set "Qty" to 2 (2 × €12,500.00). The cost centre changes by itself to DUB-MKT.
2. Click "Submit request". Read the toast.
3. Open the new requisition from "My requests" and read the total, the status and the order number.

**Expected:**
- The toast reads "Requisition approved automatically — purchase order issued" with "Approved on submission, no approver required. Purchase order PO-REQ-2026-xxxx issued to Northlight Communications."
- The record shows the total "€25,000.00", status "Processed" and the order number. €25,000 is the top of tier 2, so it is still auto-approved.

### APR-04 — €25,000.01 goes to the Budget Holder
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-04
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-tiers.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case submits an order that waits for the Budget Holder; it stays in the Budget Holder's queue on the shared demo data (decline it afterwards as "Not budgeted" with a comment to clear the queue). The catalogue prices are whole euros, so €25,000.01 is only reachable with fractional quantities (the app accepts up to three decimals). The form shows no total, so the total is read on the record.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> exactly 25000.01" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI". Set "Purchase category" to "Travel & logistics".
2. On the first line choose "Crew hotel transfer" and set "Qty" to 431.015 (€58.00 each, €24,998.87).
3. Click "Add item"; on the second line choose "Crew shuttle rotation" and set "Qty" to 0.015 (€62.00 each, €0.93).
4. Click "Add item"; on the third line choose "Courier shipment — documents" and set "Qty" to 0.005 (€42.00 each, €0.21). The cost centre is DUB-CRW (it changes by itself).
5. Click "Submit request". Read the toast.
6. Open the new requisition from "My requests" and read the total, the status and "Current owner".

**Expected:**
- The record total reads "€25,000.01" (€24,998.87 + €0.93 + €0.21).
- The toast reads "Requisition submitted for approval" with "Now with the Budget Holder."
- The status reads "Waiting for Approval" and "Current owner" is Budget Holder.
- No purchase order is issued (no order number on the record).

### APR-05 — About €40,000 appears on the Budget Holder's tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-05
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise and submit a requisition totalling about €40,000; note its number.
2. Sign out and sign in as Budget Holder.
3. On "My tasks", find the requisition under "Pending your action".

**Expected:**
- The requisition is listed under "Pending your action".
- Its next step reads "Approve →".

### APR-06 — Budget Holder approval sends the request to Procurement
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-06
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-approval.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition and approves it as Budget Holder, which changes what everyone sees on the shared demo data (a new item in Procurement's "Select supplier" queue).

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> approve to ordering" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request" and note the requisition number.
2. Click "Sign out" and sign in as "Budget Holder". On "My tasks" open the requisition (next step "Approve →").
3. Under "Budget classification" choose "Budgeted" and click "Approve". The toast reads "Requisition approved" with "Approved as budgeted."
4. Read the status chip and "Current owner" on the record.

**Expected:**
- The status moves to "In Ordering".
- "Current owner" becomes Procurement.
- The classification tag "Budgeted" is shown beside the total, and the approval panel is gone (no "Approve" button).

### APR-07 — Approved requisition shows on Procurement's tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-07
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, approve it with "Budgeted". Then sign in as Procurement. This changes what every tester sees.

**Steps:**
1. Open "My tasks" as Procurement.
2. Find the approved requisition.

**Expected:**
- The requisition is in the list.
- Its next step reads "Select supplier →".

### APR-08 — Tier 4 (about €150,000) needs one approval only
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-08
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". The case raises and approves a requisition, which changes what every tester sees.

**Steps:**
1. Raise and submit a requisition in EUR totalling about €150,000; note its number.
2. Sign in as Budget Holder, open it, choose "Budgeted" and approve it.
3. Sign in as Procurement and open "My tasks".

**Expected:**
- One approval is enough: the status moves to In Ordering and the owner is Procurement, exactly as for a tier 3 request.
- The requisition is on Procurement's "My tasks" with "Select supplier →". It does not stop at a second approver.

### APR-09 — Budget Holder's own requisition goes straight to Procurement
- **Status:** Approved
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-09
- **Data impact:** Creates records
- **Automation:** Manual only — reviewer decision (2026-12-11, open question 27): run once by hand and record where the requisition goes, then fix the expected result
- **Automated in:** —
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Budget Holder on "My tasks". The case raises its own requisition, which lands in Procurement's "Select supplier" queue on the shared demo data.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> budget holder own" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00).
2. Click "Submit request". Read the toast and note the requisition number.
3. Open "My tasks", under "Pending your action" look for the requisition, then open it from "Purchase requisitions" and read the status, "Current owner" and "Budget classification".
4. Click "Sign out", sign in as "Procurement" and open "My tasks".

**Expected:**
- The toast reads "Requisition sent to Procurement" with "Raised by the budget holder who funds it, so it needs no separate approval. Sent to Procurement to be sourced."
- The requisition does not appear in the Budget Holder's own approval queue ("Pending your action"), and no "Approve" panel is shown on it.
- The record shows status "In Ordering" and "Current owner" Procurement.
- It is classified from the live budget position without anyone choosing: the classification tag reads "Budgeted" (live 2026-12-15, with the line "IT budget: €61,530.00 remaining · within budget").
- On Procurement's "My tasks" the requisition is listed with "Select supplier →".

### APR-10 — History explains why the Budget Holder's own request needed no approval
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-10
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder. Raise and submit a requisition totalling about €40,000; note its number.

**Steps:**
1. Open the requisition's history.
2. Read the entry created at submission.

**Expected:**
- The entry explains that it was raised by the budget holder who funds it, so it needed no separate approval.

### APR-11 — Budget Holder's own €2,000 requisition is auto-approved (tier 1)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-11
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder.

**Steps:**
1. Raise a requisition in EUR totalling about €2,000.
2. Submit it; note its number.

**Expected:**
- Tier 1 behaviour as usual: approved on submission and the order is raised (status Processed, PO number shown).

### APR-12 — £90,000 converts to about €105,300 and is tier 4
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-12
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-tiers.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case submits an order that waits for the Budget Holder; it stays in the Budget Holder's queue on the shared demo data (decline it afterwards as "Not budgeted" with a comment to clear the queue). The form shows no price, so the sterling total is read on the record.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> GBP 90000" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Choose the entity "ASL Airlines UK Ltd · ASLUK" (the cost centre changes by itself to EMA-ADM). Set "Purchase category" to "Office & consumables". On the line choose the catalogue item "Desk — sit / stand" and set "Qty" to 155 (£581.20 each).
2. Click "Submit request". Read the toast, then open the requisition from "My requests" and read the total.
3. Click "Sign out" and sign in as "Budget Holder". On "My tasks" find the requisition and read its "Value".
4. Open the requisition and read the total at the top and the sub-panel "Office & consumables budget" in the "Budget Holder · Approve" panel.

**Expected:**
- The Requester's record total reads "£90,086.00" (the app shows sterling for a UK entity).
- The toast reads "Requisition submitted for approval" with "Now with the Budget Holder."; the status is "Waiting for Approval".
- On "My tasks" the requisition is listed with "Value" "£90,086.00" and next step "Approve →".
- In the sub-panel, "This requisition" reads "€105,400.62" (£90,086.00 × 1.17). That is over €100,000, so it is tier 4 and routed by its euro value; tier 3 and tier 4 both go to the Budget Holder, so the euro figure in the panel is the on-screen proof of the conversion.

### APR-13 — Retrospective request of €1,000 goes to Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-13
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition worth about €1,000 and set Request type to "Retrospective (already purchased)".
2. Enter a justification and add the invoice attachment.
3. Submit it; note its number.
4. Sign in as Budget Holder and check "My tasks"; sign in as Procurement and check "My tasks".

**Expected:**
- The request is sent to Procurement ("Retrospective request sent to Procurement") to have an order put behind it.
- It is never auto-ordered (no PO number at submission) and never queued with the Budget Holder.

### APR-14 — A second approval attempt by the same role is refused
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-14
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-approval.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition and approves it as Budget Holder, which changes what everyone sees on the shared demo data.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> second approval" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request" and note the requisition number.
2. Click "Sign out" and sign in as "Budget Holder". On "My tasks" open the requisition, choose "Budgeted" under "Budget classification" and click "Approve".
3. Go back (browser Back), then reopen the requisition from "Purchase requisitions" in the side menu. Look for "Approve", "Return for changes" and "Decline".
4. Open "My tasks" and look for the requisition under "Pending your action".

**Expected:**
- No second approval is possible: one approval per role per round. On the reopened record (status "In Ordering") the panel "Budget Holder · Approve" with its buttons is no longer offered.
- The requisition is no longer listed under "Pending your action".

### APR-15 — Procurement can read a requisition waiting for the Budget Holder but not act
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** APR-15
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Procurement.

**Steps:**
1. Open "Purchase requisitions" and open that requisition.
2. Read the whole record and look for action buttons.

**Expected:**
- The record can be read in full.
- No action button is offered; it is read-only until the Budget Holder's approval lands.

### APR-16 — £21,367 (about €24,999) is tier 2 and auto-approved (addition)
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition for ASL Airlines UK Ltd (GBP) with one line totalling £21,367.00 (about €24,999.39 at £1 = €1.17).
2. Submit it; note its number.

**Expected:**
- Auto-approved: the purchase order is issued and the record is at Processed with a PO number, because the euro value is just under €25,000.

### APR-17 — £21,368 (about €25,001) is tier 3 and goes to the Budget Holder (addition)
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition for ASL Airlines UK Ltd (GBP) with one line totalling £21,368.00 (about €25,000.56 at £1 = €1.17).
2. Submit it; note its number.

**Expected:**
- The status reads Waiting for Approval and the request goes to the Budget Holder, because the euro value is just over €25,000.

### APR-18 — $27,173 (about €24,999) is tier 2 and auto-approved (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Manual only — depends on an entity and catalogue prices that bill in USD; confirm availability first
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition in USD (choose an entity that bills in USD) with one line totalling $27,173.00 (about €24,999.16 at $1 = €0.92).
2. Submit it; note its number.

**Expected:**
- Auto-approved: Processed with a PO number, because the euro value is just under €25,000.

### APR-19 — $27,174 (about €25,000.08) is tier 3 and goes to the Budget Holder (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Manual only — depends on an entity and catalogue prices that bill in USD; confirm availability first
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition in USD with one line totalling $27,174.00 (about €25,000.08 at $1 = €0.92).
2. Submit it; note its number.

**Expected:**
- The status reads Waiting for Approval and the request goes to the Budget Holder.

### APR-20 — Retrospective request over €25,000 still goes to Procurement, not the Budget Holder (addition)
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/approvals/routing-tiers.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case submits a retrospective request that lands in Procurement's "Select supplier" queue on the shared demo data.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> retrospective 39200" in "Requirement". Set "Requisition type" to "Retrospective (already purchased)" ("Required by" now shows "Already received"). Type "Invoice received before approval, QA test" in "Business reason". Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Attach invoice" (it adds a placeholder invoice).
2. Click "Submit request". Read the toast and note the requisition number.
3. On "My requests" read the row's status.
4. Click "Sign out", sign in as "Budget Holder", open "My tasks" and look under "Pending your action" for the requisition.
5. Click "Sign out", sign in as "Procurement", open "My tasks" and look for the requisition.

**Expected:**
- The toast reads "Retrospective request sent to Procurement" with "Raised after the purchase. Sent to Procurement to put an order behind it."
- On "My requests" the row carries the marker "Retrospective" and status "In Ordering".
- The request goes straight to Procurement, whatever it is worth: on Procurement's "My tasks" it is listed with next step "Select supplier →".
- It does not appear in the Budget Holder's "Pending your action". (It is listed on the Budget Holder's "Purchase requisitions" register, read-only, status "In Ordering"; the register lists records the Budget Holder does not have to act on.)

## Notes for automation
- Exact-cent totals (APR-03, APR-04, APR-16..19): the form shows no total, but the saved record does. The catalogue price table, the way to reach exact totals and the fractional-quantity route for €25,000.01 are in `test-cases/_exploration/2026-12-15-high-priority-flows.md`. Quantity accepts up to three decimals. Read the total on the record page after submitting.
- Currency follows the entity: "ASL Airlines UK Ltd · ASLUK" prices in sterling (unit price = euro price / 1.17, rounded to the cent). The Budget Holder's record panel shows the euro value ("This requisition €105,400.62").
- The page renders a desktop table and a hidden mobile card for every row, so a text such as a requisition title matches two elements; scope locators to the table row.
- "About" amounts are targets; assert the tier outcome (status, owner), not the exact total.
- Rates are fixed: £1 = €1.17, $1 = €0.92. Use `parseMoney` for "€29,700.00" style values.
- PR numbers, PO numbers and counts change on every run and deploy; capture the number from the screen after submission.
- Each role needs its own sign-in (role is in `sessionStorage`); approvals create state shared with other tests, so use freshly created requisitions only.
