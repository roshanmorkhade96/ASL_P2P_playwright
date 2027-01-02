# Visibility and permissions

The purchase requisition register is one page, but it does not show the same rows to everybody. Any internal role always sees what it raised itself.

| Role | Sees |
|---|---|
| Requester | What they raised, and anything currently waiting on them |
| Budget Holder | Anything waiting on them, anything they have touched, and every low-value request once it leaves the raiser's hands — it is still their money |
| Procurement | Everything that has been submitted, including requisitions still with an approver and ones that were declined. Not other people's drafts, not returned requests |
| Supplier | Their own issued purchase orders only |

Columns differ too: the Requester does not see the budget decision, the supplier, the company or the total; the Budget Holder does not see the supplier, which is Procurement's to choose.

The demo data is shared and resets on every deploy, so every case below creates or finds its own record and never assumes fixed row counts. Where a case needs a requisition waiting for the Budget Holder, raise one as Requester worth about €40,000 (over €25,000, so it goes to the Budget Holder) and note its number (for example PR-2026-1070).

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Visibility and permissions"
Spec: tests/access/visibility.spec.ts

## Cases

### VIS-01 — A draft raised by the Requester is not listed for Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px. No record needed beforehand.

**Steps:**
1. Open "New purchase requisition", fill the header and one catalogue line, and save without submitting (the Save draft route). Note the requisition number.
2. Sign out, then sign in as Procurement.
3. Open the "Purchase requisitions" register and look for the noted number.

**Expected:**
- The draft is not listed. Drafts belong to the raiser.

### VIS-02 — A submitted requisition appears for Procurement, awaiting the Budget Holder, with no action
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-02
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px. No record needed beforehand.

**Steps:**
1. Raise and submit a requisition worth about €40,000 so it waits for the Budget Holder. Note the number.
2. Sign out, then sign in as Procurement.
3. Open the "Purchase requisitions" register and reload the page.
4. Find the noted number and open it.

**Expected:**
- The requisition is listed, showing as awaiting the Budget Holder (status "Waiting for Approval").
- No action button is offered to Procurement on it.

### VIS-03 — A returned requisition drops out of Procurement's register
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px. No record needed beforehand.

**Steps:**
1. Raise and submit a requisition worth about €40,000. Note the number.
2. Sign in as Procurement, open the "Purchase requisitions" register and confirm the number is listed.
3. Sign in as Budget Holder, open the requisition, enter a comment and return it (status "Returned for changes").
4. Sign in as Procurement again and open the "Purchase requisitions" register, reloading the page.

**Expected:**
- Before the return, the requisition is listed (step 2).
- After the return, it is no longer in the register while it sits with the requester.

### VIS-04 — Procurement and Budget Holder see the same record, only columns and actions differ
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-04
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A requisition worth about €40,000 raised and submitted by Requester, waiting for the Budget Holder. Note its number.

**Steps:**
1. Sign in as Procurement, open the "Purchase requisitions" register, open the requisition and note its title, number, total and status.
2. Sign out, sign in as Budget Holder, open the "Purchase requisitions" register, open the same requisition.
3. Compare the register columns and the actions offered in both views.

**Expected:**
- Both roles show the same record with the same number, title, total and status.
- Only the columns and the available action differ (Budget Holder is offered Approve; Procurement is offered no action).

### VIS-05 — Requester does not see the Budget, Supplier, Entity and Total columns
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px, on "My requests". At least one request of this Requester is listed.

**Steps:**
1. Read the column headings of the list on "My requests".
2. Look for the headings Budget, Supplier, Entity and Total.

**Expected:**
- None of the four columns is shown.

### VIS-06 — Budget Holder has no Supplier column; Budget column is on the register, not on My tasks
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks".

**Steps:**
1. Read the column headings of the table on "My tasks".
2. Open "Purchase requisitions" in the side menu and read the column headings of that register.
3. Look for a Supplier column in both places and a Budget column in both places.

**Expected:**
- No Supplier column on either page (Supplier is Procurement's to choose).
- The Budget column is on the "Purchase requisitions" register but not on "My tasks".

Overlaps: REG-04, REG-05, BUD-12

### VIS-07 — Budget Holder sees a low-value request raised by someone else once submitted
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €3,000 (under €5,000). It is approved on submission and no approver touches it. Note the number.
2. Sign out and sign in as Budget Holder.
3. Open "Purchase requisitions" and look for the noted number.

**Expected:**
- The requisition is visible to the Budget Holder once submitted, even though no approver touched it.

### VIS-08 — Requester cannot open another person's record by editing the address
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-08
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/access/visibility-direct-link.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Procurement at 1440px, on "My tasks". The case raises its own record: a small order of about €3,000 that is approved on submission and ordered at once (a purchase order goes to CloudDock Aviation IT on the shared demo data).

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> procurement own request" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT" as they are. On the line, choose the catalogue item "Meeting room video bar" and leave the quantity at 1 (€2,900.00).
2. Click "Submit request". Read the toast and note the purchase order number it names (for example PO-REQ-2026-1111). The record's address is /app/pr/REQ- followed by the same digits (for example /app/pr/REQ-2026-1111).
3. Click "Sign out", then on the login page choose "Requester" in "Sign in as" and click "Continue".
4. In the address bar type the record address from step 2 and press Enter. Wait until the page has finished loading.

**Expected:**
- The toast at step 2 reads "Requisition approved automatically — purchase order issued".
- At step 4 the main area shows only "You don't have access to this item." The record was never the Requester's and is not waiting on them.
- No title, amount, status or item of the record is shown.
- The same text is shown briefly while any record is still loading (also for the Requester's own records), so judge it only once loading has finished.

### VIS-09 — Procurement can see a declined requisition, read-only
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-09
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €40,000. Note the number.
2. Sign in as Budget Holder, open it, choose a budget classification, enter a comment and Decline it.
3. Sign in as Procurement, open "Purchase requisitions" and find the noted number.
4. Open it.

**Expected:**
- The requisition is listed (status "Cancelled").
- It is read-only: no action button is offered.

### VIS-10 — Records sourced from AMOS or Airpas are listed and read-only
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px. Seeded data holds records sourced from AMOS or Airpas (the demo data resets on deploy; if none is found, see open question).

**Steps:**
1. Open "Purchase requisitions" and find records sourced from AMOS and from Airpas.
2. Open one of each.
3. Sign in as Budget Holder and Requester in turn and open the same records if they are visible.

**Expected:**
- The records are listed and read-only.
- No action is offered to any role.

### VIS-11 — Supplier portal shows orders and invoices only
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** VIS-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier, supplier organisation "AerLynx Cargo Systems", on the supplier portal "Overview".

**Steps:**
1. Read the side menu and open each item: Overview, My purchase orders, My invoices, My profile & registration.
2. Look on every page for a requisition number (PR-2026-xxxx pattern) or any internal approval information.

**Expected:**
- The portal shows orders and invoices only.
- No requisition number and no internal approval appear anywhere.
- Probable defect (reviewer, 2026-12-11): in release 0.1.3 the supplier's order page shows "Requested by", "Current owner", the cost centre, "Budget classification" and an "Audit trail" tab, and the requisition number appears in the page address. The case stays as written and fails until the app is fixed.

## Notes for automation

- Raising a requisition worth about €40,000 as Requester needs a catalogue line or quantity chosen so the total is over €25,000 and under €100,000; check the live total before submitting.
- Requisition numbers (PR-2026-xxxx) differ every run; capture the number from the created record, do not hard-code it.
- Seeded AMOS/Airpas records (VIS-10) exist only in the seed; the data resets on deploy, so the test must discover them rather than assume IDs.
- VIS-01..03 and VIS-07..09 create records that other people see on the shared demo data.
