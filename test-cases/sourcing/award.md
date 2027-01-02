# Sourcing and award

An approved requisition sits at "In Ordering", owned by Procurement, who choose the supplier. Awarding writes a 12-month supply agreement and signs it, after which the only action left is to issue the order. Two rules apply: the supplier must have completed onboarding and bank verification, and the award may not exceed the approved total (the request has to go back for reapproval instead).

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Sourcing and award"
Spec: tests/sourcing/award.spec.ts

## Cases

### SRC-01 — Procurement sees "Select supplier" on an In Ordering requisition
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-01
- **Data impact:** Creates records
- **Automation:** Manual only (or API) — no quote cards are shown until quotes exist in the seed data (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. A requisition at "In Ordering" is needed; the steps create one.

**Steps:**
1. As Requester, create and submit a requisition of about €40,000 (over €25,000, so it needs approval). Note the requisition number.
2. Sign out and sign in as Budget Holder. Open the requisition from "My tasks", choose "Budgeted" and approve it.
3. Sign out and sign in as Procurement. Open the requisition from "My tasks".

**Expected:**
- The status reads "In Ordering".
- The action offered is "Select supplier".
- Any quotes on file are shown as read-only cards (no way to edit them).

### SRC-02 — Award to a verified supplier
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-02
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with a requisition at "In Ordering" open (create one as in SRC-01).

**Steps:**
1. Choose "Select supplier".
2. Pick a supplier that has completed onboarding and bank verification (for example AerLynx Cargo Systems) and confirm the award.

**Expected:**
- The supplier is recorded on the requisition.
- A supply agreement is created and signed.
- The action offered changes to "Issue purchase order".

### SRC-03 — A supplier that has not completed onboarding or bank verification is not offered
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/sourcing/award.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition and has it approved, so there is a requisition at "In Ordering". It adds an item to Procurement's "Select supplier" queue on the shared demo data and awards nothing. Seeded suppliers with incomplete onboarding: SkyBridge ULD Services and Canal ColdChain.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> supplier list" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request".
2. Click "Sign out", sign in as "Budget Holder", open the requisition from "My tasks", choose "Budgeted" under "Budget classification" and click "Approve".
3. Click "Sign out", sign in as "Procurement", open the requisition from "My tasks" (next step "Select supplier →"). The panel is titled "Procurement · Select supplier".
4. Open the dropdown "Select supplier" and read every supplier offered. Do not choose one.

**Expected:**
- Exactly 11 suppliers are offered: AerLynx Cargo Systems, Atlantic Crew Mobility, BrightPath Training, Brussels RampWorks, CloudDock Aviation IT, Harbour Office Supplies, Lumière Aviation Services, Manche Engine Analytics, Meridian Advisory Partners, Northbank Aero Parts and Northlight Communications.
- SkyBridge ULD Services and Canal ColdChain are not in the list; only approved suppliers are offered.
- The button "Select supplier" stays disabled until a supplier is chosen, and the requisition stays at "In Ordering".
- Reviewer decision (2026-12-11): the app prevents the award by not offering unverified suppliers, so the refusal "The chosen supplier must complete onboarding and bank verification first." is not reached from the screen.

### SRC-04 — Award to a quote above the approved total is refused
- **Status:** Approved
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-04
- **Data impact:** Read-only
- **Automation:** Manual only (or API) — no quotes are shown until quotes exist in the seed data (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Procurement, with an "In Ordering" requisition open that has a quote on file worth more than its approved total (a seeded record; see open questions).

**Steps:**
1. Choose "Select supplier".
2. Choose the quote worth more than the approved total and confirm.

**Expected:**
- The award is refused with "Quote exceeds approved commitment. Return and amend the request for reapproval before choosing a supplier."
- The requisition stays at "In Ordering"; no supplier is recorded.

### SRC-05 — Award to a quote below the approved total rescales line prices
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-05
- **Data impact:** Changes shared records
- **Automation:** Manual only — the exact rescaled prices are not specified; the pack asks the tester to record what is seen
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with an "In Ordering" requisition open that has a quote on file worth less than its approved total. Note each line's unit price and the record total first.

**Steps:**
1. Choose "Select supplier".
2. Choose the lower quote and confirm.
3. Read the line prices and the record total.

**Expected:**
- The award is accepted.
- Every line's unit price is scaled down pro-rata so that the record total equals the quote. Record the line prices you see.
- Known behaviour, do not raise: awarding below the approved total silently rescales every line's unit price pro-rata.

### SRC-06 — Supply agreement terms
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with a requisition that has just been awarded (as in SRC-02) open.

**Steps:**
1. Open the supply agreement created by the award.
2. Read its dates, payment terms and signature state.

**Expected:**
- The agreement runs 12 months from today.
- Payment terms are shown in days.
- The notice date is 60 days before the end date.
- The agreement reads as signed.

### SRC-07 — Catalogue supplier needs no choosing
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with an "In Ordering" requisition open that already carries a supplier from the catalogue (see open questions on how to obtain one).

**Steps:**
1. Open the requisition and look at the supplier on it.
2. Award it without choosing a different supplier.

**Expected:**
- The award is allowed without choosing; the catalogue supplier is contracted for that category.
- The action moves on to "Issue purchase order".

### SRC-08 — Issue the purchase order
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-08
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/sourcing/award.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". The case raises its own requisition, has it approved, awards it and issues the order, which adds a purchase order for CloudDock Aviation IT (and a new open item in its portal) on the shared demo data.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> issue order" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request" and note the requisition number.
2. Click "Sign out", sign in as "Budget Holder", open the requisition from "My tasks", choose "Budgeted" under "Budget classification" and click "Approve".
3. Click "Sign out", sign in as "Procurement" and open the requisition from "My tasks". In the panel "Procurement · Select supplier" choose "CloudDock Aviation IT" in "Select supplier" and click "Select supplier". The toast reads "Supplier selected" with "Now with the Procurement." The panel is now titled "Procurement · Issue purchase order".
4. Click "Issue purchase order". Read the toast, then the status chip, the order number and "Current owner".
5. Click "Sign out", sign in as "Supplier" with the supplier organisation "CloudDock Aviation IT" and click "My purchase orders". Find the order and read its "Acknowledgement" and "Next step".

**Expected:**
- The toast reads "Purchase order issued" with "Now with the Supplier."
- A PO number appears beside the status: "PO-REQ-2026-xxxx" (same digits as the PR number).
- The status becomes "Processed" and "Current owner" is Supplier.
- The supplier acknowledgement is set to pending: in the portal the order's "Acknowledgement" reads "Awaiting acknowledgement" and its next step is "Acknowledge PO →".

### SRC-09 — An ordered requisition cannot be edited
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. Submit a requisition of about €3,000; it is auto-ordered and reaches "Processed" with a PO number.

**Steps:**
1. Open the requisition under "My requests".
2. Try to edit it (title, quantity or any line).

**Expected:**
- The edit is refused or no edit control is offered.
- Only draft and returned requisitions are editable.

### SRC-10 — Budget Holder cannot act on sourcing
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** An "In Ordering" requisition exists (create as in SRC-01, stopping after the Budget Holder approval). Signed in as Budget Holder.

**Steps:**
1. Open the requisitions register ("Purchase requisitions") and open the "In Ordering" requisition.

**Expected:**
- The record is readable in full.
- No action is offered. Sourcing is Procurement's.

### SRC-11 — Requester sees only "Processed" after ordering
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-11
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000; it is auto-ordered. Note the requisition number.
2. Open it under "My requests" and read the status and any stage information.

**Expected:**
- The status reads "Processed".
- None of the finance stages that follow (goods receipt, invoice, payment) are shown to the Requester.

### SRC-12 — Stepper reads "Sourcing" and has seven steps
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** SRC-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with an approved ("In Ordering") requisition open.

**Steps:**
1. Read the record stepper at the top of the record.

**Expected:**
- Step 3 reads "Sourcing", not "Contract".
- The seven steps are: Requisition, Approval, Sourcing, PO, Goods receipt, Invoice, Payment.

### SRC-13 — Award at exactly the approved total is accepted (addition)
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Changes shared records
- **Automation:** Manual only — needs a quote exactly equal to the approved total, which may not exist in seeded data
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with an "In Ordering" requisition open that has a quote equal to its approved total.

**Steps:**
1. Choose "Select supplier", choose the quote equal to the approved total and confirm.

**Expected:**
- The award is accepted (the limit is "may not exceed", so equal is allowed).
- Line prices are unchanged and the record total equals the approved total.

## Notes for automation
- Data is shared and resets on every deploy; create a fresh requisition (about €40,000, tier 3) per test instead of relying on seeded ones.
- Tiers: up to €25,000 auto-approves and auto-orders; over €25,000 goes to the Budget Holder, who must choose "Budgeted" or "Not budgeted" before approving.
- Requisition and PO numbers change every run; read them from the screen.
- Cases needing quotes (SRC-04, SRC-05, SRC-13), an unverified supplier (SRC-03) or a catalogue supplier (SRC-07) depend on seeded data; confirm what exists before automating.
