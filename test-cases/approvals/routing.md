# Approval routing by value

The tier is worked out from the requisition total in euros, every time it is read; it is never stored. A band runs from its floor **exclusive** to its ceiling **inclusive**, so exactly €25,000 is tier 2 and one cent more is tier 3.

| Tier | Value in euros | Who approves |
|---|---|---|
| 1 | up to €5,000 | Nobody. Approved on submission and the order is raised in the same step |
| 2 | over €5,000 to €25,000 | Nobody. Same as tier 1 |
| 3 | over €25,000 to €100,000 | Budget Holder |
| 4 | over €100,000 | Budget Holder |

A requisition raised in sterling or dollars is converted before the tier is read, at £1 = €1.17 and $1 = €0.92 (fixed, assumed rates: known behaviour, do not raise). A **Retrospective** request goes straight to Procurement, whatever it is worth. Nobody approves their own request.

Requirement: REQ-01 — requirements/REQ-01-p2p-manual-test-pack.md, section "Approval routing by value"
Spec: tests/approvals/routing.spec.ts

Cases that submit or approve requisitions create and change records everyone sees; the demo data is shared and resets on every deploy. Statuses use the client vocabulary: Draft, Waiting for Approval, In Ordering, Processed, Cancelled.

## Cases

### APR-01 — Tier 1 (about €3,000) is approved on submission and ordered
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and fill in the header (title, cost centre, required-by date) with an entity that bills in EUR.
2. Add catalogue lines so the total is about €3,000.
3. Submit the requisition; note its number.

**Expected:**
- Approved on submission: the toast says the purchase order was issued.
- The record is at Processed and shows a PO number.
- No approver is involved.

### APR-02 — Tier 2 (about €20,000) is approved on submission
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition in EUR with one line totalling exactly €25,000.00 (check the requisition total on screen reads €25,000.00).
2. Submit it; note its number.

**Expected:**
- Still auto-approved: the purchase order is issued and the record is at Processed with a PO number. €25,000 is the top of tier 2.

### APR-04 — €25,000.01 goes to the Budget Holder
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-04
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition in EUR with one line totalling €25,000.01 (check the requisition total on screen).
2. Submit it; note its number.

**Expected:**
- The status reads Waiting for Approval.
- No purchase order is issued; the request goes to the Budget Holder.

### APR-05 — About €40,000 appears on the Budget Holder's tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-06
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Budget Holder. The case approves it, which changes what every tester sees.

**Steps:**
1. Open the requisition from "My tasks", choose a budget classification ("Budgeted") and approve it.
2. Read the status and current owner on the record.

**Expected:**
- The status moves to In Ordering.
- The current owner becomes Procurement.

### APR-07 — Approved requisition shows on Procurement's tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-09
- **Data impact:** Creates records
- **Automation:** Manual only — reviewer decision (2026-12-11, open question 27): run once by hand and record where the requisition goes, then fix the expected result
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder.

**Steps:**
1. Click "New purchase requisition", fill in the header and add catalogue lines totalling about €40,000.
2. Submit it; note its number.
3. Open "My tasks" and look under "Pending your action".
4. Sign in as Procurement and open "My tasks".

**Expected:**
- The requisition does not appear in the Budget Holder's own approval queue.
- It goes straight to Procurement (visible with "Select supplier →"), classified from the live budget position.

### APR-10 — History explains why the Budget Holder's own request needed no approval
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-12
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition for the entity ASL Airlines UK Ltd (the currency switches to GBP) with catalogue lines totalling £90,000.
2. Submit it; note its number.
3. Sign in as Budget Holder and find it on "My tasks".

**Expected:**
- £90,000 is about €105,300 (at £1 = €1.17), so it is tier 4 and goes to the Budget Holder (Waiting for Approval).
- The £100,000 line is not the boundary: the request is routed by its euro value.

### APR-13 — Retrospective request of €1,000 goes to Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** APR-14
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder. The case approves it, which changes what every tester sees.

**Steps:**
1. Open the requisition, choose "Budgeted" and approve it.
2. Go back (browser Back or reopen the requisition from the register) and try to approve it a second time.

**Expected:**
- The second attempt is refused: one approval per role per round. Either no Approve action is offered or the attempt is rejected.

### APR-15 — Procurement can read a requisition waiting for the Budget Holder but not act
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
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
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a requisition totalling about €40,000 with Request type "Retrospective (already purchased)", a justification and the invoice attachment.
2. Submit it; note its number.
3. Sign in as Budget Holder and check "My tasks"; sign in as Procurement and check "My tasks".

**Expected:**
- The request goes straight to Procurement, whatever it is worth.
- It does not appear in the Budget Holder's "Pending your action".

## Notes for automation
- Exact-cent totals (APR-03, APR-04, APR-16..19) depend on catalogue unit prices and whether quantities can reach the target; check the line unit price is editable or find an item/quantity combination first. Read the requisition total from the screen before submitting.
- "About" amounts are targets; assert the tier outcome (status, owner), not the exact total.
- Rates are fixed: £1 = €1.17, $1 = €0.92. Use `parseMoney` for "€29,700.00" style values.
- PR numbers, PO numbers and counts change on every run and deploy; capture the number from the screen after submission.
- Each role needs its own sign-in (role is in `sessionStorage`); approvals create state shared with other tests, so use freshly created requisitions only.
