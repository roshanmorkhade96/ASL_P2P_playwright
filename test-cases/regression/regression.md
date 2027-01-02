# Regression checks

These cover what changed most recently. Run them first on any new build: each one failed in a build that shipped, so every case is High priority. Each case gives a "Background" line (what changed in the shipped build) and then the check.

The demo data is shared and resets on every deploy; every case creates or finds its own record and never assumes fixed counts. Statuses are written in the client's vocabulary: Draft, Waiting for Approval, In Ordering, Processed, Cancelled.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Regression checks"
Spec: tests/regression/regression.spec.ts

## Cases

### REG-01 — Tier 4 requisition reaches Procurement after one Budget Holder approval
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: APR-08

**Background:** A request over €100,000 used to stop at an approver nobody could sign in as.

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €150,000 (tier 4). Note the number.
2. Sign in as Budget Holder, open the requisition from "My tasks" and approve it (choose a budget classification first).
3. Sign in as Procurement and open "My tasks".

**Expected:**
- One approval is enough.
- The requisition reaches Procurement (status "In Ordering", owner Procurement) and is listed on Procurement's "My tasks". It does not disappear into a queue.

### REG-02 — Budget Holder's own requisition goes to Procurement on submission
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-02
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: APR-09

**Background:** A request the Budget Holder raised themselves used to stop the same way as REG-01, at any value.

**Starting point:** Signed in as Budget Holder at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €40,000 as Budget Holder. Note the number.
2. Look at the Budget Holder's "My tasks".
3. Sign in as Procurement and open "My tasks".

**Expected:**
- The requisition is not in the Budget Holder's own approval queue.
- It goes to Procurement on submission and is listed in Procurement's tasks.

### REG-03 — Procurement's register lists requisitions awaiting the Budget Holder
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: VIS-02

**Background:** Procurement's register showed requisitions it had raised itself but hid everyone else's while they were with an approver.

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €40,000 so it waits for the Budget Holder. Note the number.
2. Sign in as Procurement and open the "Purchase requisitions" register.

**Expected:**
- The Requester's requisition, still awaiting the Budget Holder (status "Waiting for Approval"), is listed.

### REG-04 — Budget column present for the Budget Holder on the register
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: VIS-06

**Background:** The Budget column was hidden from the Budget Holder, who fills it in.

**Starting point:** Signed in as Budget Holder at 1440px.

**Steps:**
1. Open "Purchase requisitions" in the side menu.
2. Read the column headings.

**Expected:**
- The Budget column is present.

### REG-05 — No Budget column on Budget Holder's My tasks; Procurement still has one on both pages
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: BUD-12, VIS-06

**Background:** The same column was then removed from the approver's landing page.

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks".

**Steps:**
1. Read the column headings of the table on "My tasks".
2. Sign out and sign in as Procurement.
3. Read the column headings on "My tasks" and on "Purchase requisitions".

**Expected:**
- There is no Budget column on the Budget Holder's "My tasks".
- Procurement still has a Budget column on both "My tasks" and "Purchase requisitions".

### REG-06 — Stepper reads Sourcing at step three
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: SRC-12

**Background:** Step three of a requisition read "Contract", a document it no longer carries.

**Starting point:** Signed in as Procurement at 1440px. A requisition at "In Ordering" exists (seeded, or raise one worth about €40,000 as Requester and approve it as Budget Holder).

**Steps:**
1. Open the requisition and read the record stepper.

**Expected:**
- The stepper reads Sourcing at step three, not "Contract".
- The seven steps are Requisition, Approval, Sourcing, PO, Goods receipt, Invoice, Payment.

### REG-07 — No amber "Your turn" pill on any record
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Background:** An amber "Your turn" pill repeated what the action panel already said.

**Starting point:** Signed in at 1440px. Use the role that holds the action on each record: Budget Holder for a requisition waiting for approval, Procurement for an order and a supplier file, Supplier for an invoice. (Pick records from the seed; the demo data changes daily.)

**Steps:**
1. Open a requisition waiting for you as Budget Holder.
2. Open an order and a supplier file as Procurement.
3. Open an invoice as the supplier "AerLynx Cargo Systems" (or the Procurement role if the supplier has none).

**Expected:**
- No "Your turn" pill appears anywhere.
- The heading naming the role and the action stays.

### REG-08 — Supplier portal has four items and no payment status
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: SUP-01, SUP-02, PAY-05

**Background:** The supplier portal carried a payment status page.

**Starting point:** Signed in as Supplier, supplier organisation "AerLynx Cargo Systems", on the supplier portal.

**Steps:**
1. Read the side menu.
2. Type /supplier?view=payments in the address bar.

**Expected:**
- The sidebar has four items (Overview, My purchase orders, My invoices, My profile & registration) and no payment status.
- /supplier?view=payments falls back to the Overview.

### REG-09 — Order list column is headed Status
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: SUP-03

**Background:** The order list column named "Payment status" was actually the record's stage.

**Starting point:** Signed in as Supplier, supplier organisation "AerLynx Cargo Systems", on "My purchase orders".

**Steps:**
1. Read the column headings of the order list.

**Expected:**
- The column is headed "Status", not "Payment status".
- It still shows where the order stands.

### REG-10 — Approved requisition appears on Procurement's My tasks with Select supplier
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-10
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: APR-07

**Background:** A requisition that was approved did not appear on Procurement's landing page.

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €40,000. Note the number.
2. Sign in as Budget Holder, choose a budget classification and approve it.
3. Sign in as Procurement and open "My tasks".

**Expected:**
- The record is on Procurement's "My tasks" with "Select supplier →" as the next step.

### REG-11 — Every register filter lists real values and narrows the rows
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

Overlaps: LST-04, LST-06, LST-15

**Background:** Filters were reworked across every table.

**Starting point:** Signed in as Procurement at 1440px (Procurement owns the most registers).

**Steps:**
1. Open each register in turn: "Purchase requisitions", "Purchase orders", "Contracts", "Suppliers".
2. On each, open every filter, and choose one value.
3. Clear the filter before moving on.

**Expected:**
- Every filter lists real values (no blank, placeholder or duplicate options).
- Choosing a value narrows the rows to matches, or shows the empty state if none.

### REG-12 — Requisition statuses use the client's wording
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REG-12
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Background:** The status wording was changed to the client's vocabulary.

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and save one requisition as a draft; raise one worth about €40,000 and submit it; raise one worth about €3,000 and submit it (auto-ordered).
2. As Budget Holder, approve the €40,000 one, so it reaches "In Ordering"; then raise, submit and decline another €40,000 one (a comment and budget classification are required).
3. Read the status wording on every list and record page, as Requester, Budget Holder and Procurement.

**Expected:**
- Requisition statuses read Draft, Waiting for Approval, In Ordering, Processed, Cancelled.
- Never "Pending approval", "Supplier selection", "PO issued" or "Declined".
- Known defect (reviewer, 2026-12-11): in release 0.1.3 a declined record's Requester "Next step" column and history event say "Declined". The case stays as written and fails until the app is fixed (see RET-11).

## Notes for automation

- Tier values need a live total check: about €40,000 (over €25,000 to €100,000) and about €150,000 (over €100,000); about €3,000 auto-approves.
- Budget classification (Budgeted or Not budgeted) must be chosen before approve or decline.
- REG-07 depends on seeded orders, invoices and supplier files; discover them at run time.
- REG-12 is a forbidden-text scan across pages; automate as a check of status text on lists and record headers.
- Creating, approving and declining records changes what everyone sees on the shared demo data.
