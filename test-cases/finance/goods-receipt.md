# Goods receipt

Recording a receipt cannot be driven from the screen in this release: it belongs to the Receiver, and only Requester, Budget Holder, Procurement and Supplier can sign in. The seed data contains records already at goods receipt, so display and downstream behaviour can still be checked. Do not raise a defect for the missing action.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Goods receipt"
Spec: tests/finance/goods-receipt.spec.ts

## Cases

### GR-01 — Purchase orders register lists records at "Goods received"
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, on "My tasks". Uses seeded records at "Goods received".

**Steps:**
1. Open "Purchase orders" in the side menu.
2. Filter the register by the stage "Goods received".

**Expected:**
- At least three seeded records are listed.

### GR-02 — Ordered and received quantities per line
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier for "AerLynx Cargo Systems", on the supplier portal. A seeded order at "Goods received" exists (in release 0.1.3, "Cold chain containers").

**Steps:**
1. Open "My purchase orders" and open the order at "Goods received".
2. Open the "Items & invoice check" tab and read its lines. Repeat for other received orders until one with a partly received line is found.

**Expected:**
- Ordered, delivered and invoiced quantities are shown per line (for example "Ordered 12 ea", "Delivered 12 / 12", "Invoiced 0").
- A partly received line shows the shortfall.
- Reviewer decision (2026-12-11): quantities are checked in the supplier view. Procurement's record page does not show them.

### GR-03 — Stepper shows Goods receipt reached
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-03
- **Data impact:** Read-only
- **Automation:** Manual only — until one manual run records what "reached" looks like (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with a seeded record at "Goods received" open.

**Steps:**
1. Read the stepper at the top of the record.

**Expected:**
- "Goods receipt" is marked as reached.
- "Invoice" and "Payment" are not marked as reached.
- Check by eye and record what "reached" looks like. In release 0.1.3 the "Goods receipt" step still shows its number ("5"), not a tick, until the record reaches Invoice received. Fix this expected result after the manual run.

### GR-04 — No role offered "Record goods receipt"
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded record at "Goods received". Sign in once per role: Procurement, Budget Holder, then Requester. The Requester can only open records they raised, so for that role use a requisition they raised that is at goods receipt if one exists (see open questions).

**Steps:**
1. As Procurement, open the record and look at the actions.
2. As Budget Holder, open it from "Purchase requisitions" and look at the actions.
3. As Requester, open a record of theirs at goods receipt and look at the actions.

**Expected:**
- None of the three is offered "Record goods receipt".

### GR-05 — Supplier is offered "Submit invoice" after receipt
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded order at "Goods received" and the name of its supplier (read from the Procurement view). Signed out.

**Steps:**
1. Sign in as Supplier with the supplier organisation named on that order.
2. Open "My purchase orders" and open the order.

**Expected:**
- The order is listed.
- The supplier is offered "Submit invoice", because receipt has happened. Do not complete the submission in this case.

### GR-06 — Requester still sees "Processed" at goods receipt
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** GR-06
- **Data impact:** Read-only
- **Automation:** Manual only — until a seeded record owned by the Requester is at goods receipt (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. A requisition raised by the Requester that is at goods receipt is needed (a seeded one; see open questions).

**Steps:**
1. Open "My requests" and open that record.

**Expected:**
- The status still reads "Processed".
- Receipt and later stages are not shown to the Requester.

## Notes for automation
- All cases use seeded records; confirm what exists on the day. Seeded dates move with the calendar, so never assert on date values.
- Receiver cannot sign in, so there is no way to create a goods receipt from the UI.
- Locate records by stage filter, not by fixed numbers (PR/PO numbers change on every deploy).
