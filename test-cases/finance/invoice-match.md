# Invoice and three-way match

The supplier can submit an invoice from the portal. Matching and exception resolution belong to SSC/AP, who cannot sign in this release, so those are read-only checks against seeded data. The match compares the invoice against the order and the receipt. Price differences are allowed within 2% of the expected value, capped at €250; anything outside that, or a quantity above what was received, raises an exception. Pack IDs INV-01..INV-10 are written as IVC-01..IVC-10 because the app numbers its own invoices INV-.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Invoice and three-way match"
Spec: tests/finance/invoice-match.spec.ts

## Cases

### IVC-01 — Submit invoice form defaults to received quantities; the supplier enters prices
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded order at "Goods received" and its supplier. Signed in as Supplier for that supplier organisation.

**Steps:**
1. Open the order from "My purchase orders".
2. Choose "Submit invoice". Do not submit.

**Expected:**
- An invoice number is required (the field is marked required).
- "Quantity invoiced" defaults to what was received on each line.
- "Unit price (€)" starts at 0, for the supplier to enter.
- Reviewer decision (2026-12-11): the pack's "prices default to the order price" is out of date.

### IVC-02 — Duplicate invoice number is refused
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** tests/finance/invoice-duplicate.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed out, on the login page. Uses seeded data for the supplier "Atlantic Crew Mobility": order PO-REQ-2026-1055 at "Goods received" (next step "Submit invoice →") and order PO-REQ-2026-1082 at "Invoice received" with invoice number "INV-1082". The refused submission changes nothing. If PO-REQ-2026-1055 has already been invoiced (for example by IVC-03), use another supplier that has both a received order and an invoice number under "My invoices"; as of 2026-12-15 none other qualifies.

**Steps:**
1. Choose "Supplier" in "Sign in as", choose "Atlantic Crew Mobility" in "Supplier organisation" and click "Continue".
2. Click "My invoices" and note the number in the "Invoice" column of PO-REQ-2026-1082 ("INV-1082").
3. Open the order PO-REQ-2026-1055. In the panel "Supplier · Submit invoice" type "INV-1082" in "Invoice number", leave "Quantity invoiced" as it is (560) and type 58 in "Unit price (€)" (a price above 0 is needed, or the form says "Enter a positive quantity and unit price for every invoice line.").
4. Click "Submit invoice".

**Expected:**
- A red toast reads "This supplier invoice number is already linked to another commitment."
- The order does not move to "Invoice received": its status is still "Goods received" and "Submit invoice" is still offered.
- Known behaviour: only a number already used by the same supplier is refused. The same number typed by a different supplier is accepted (live 2026-12-15, with a number first used by Lumière Aviation Services).

### IVC-03 — Submit with a unique invoice number
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-03
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier with a received order (a seeded record at "Goods received") open.

**Steps:**
1. Choose "Submit invoice".
2. Enter an invoice number that has not been used (for example one containing today's date and time) and submit.

**Expected:**
- The invoice is accepted.
- The record moves to "Invoice received".
- The supplier's "Submit invoice" action disappears.

### IVC-04 — "My invoices" lists the supplier's orders with their invoice
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-04
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier. Submit an invoice on a received order as in IVC-03 and note its number.

**Steps:**
1. Before submitting, open "My invoices" and find the received order.
2. Submit the invoice as in IVC-03, then reopen the same order in the portal.
3. Open "My invoices" again and find the order.

**Expected:**
- Before the invoice is submitted, "My invoices" lists the order awaiting an invoice with Invoice "—".
- After submitting, the order's Invoice column shows the invoice. Record what it shows on the first run.
- Reviewer decision (2026-12-11): "My invoices" is a list of orders with their invoice, not a list of submitted invoices.

### IVC-05 — Invoice for a quantity above what was received
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-05
- **Data impact:** Changes shared records
- **Automation:** Manual only — the expected result is open ("either refused or flagged"). Reviewer decision (2026-12-11): run once by hand, write the actual result below, then fix the expected result.
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier with a received order open, at "Submit invoice".

**Steps:**
1. Choose "Submit invoice".
2. Raise one line's quantity above the received quantity.
3. Enter a unique invoice number and submit.

**Expected:**
- Either the submission is refused, or the invoice is accepted and flagged as an exception. Record which, and the exact wording.

### IVC-06 — Exception panel
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement. Uses a seeded record at "Exception".

**Steps:**
1. Open "Purchase orders" and filter to the stage "Exception".
2. Open one record.

**Expected:**
- A side panel titled "N exceptions to resolve" lists each exception on the record (for example "Invoice bank details differ from the verified supplier record." and "Onboarding and bank verification are not complete.").
- The count in the title matches the number of exceptions listed.
- Reviewer decision (2026-12-11): the app's wording replaces the pack's "held before posting and payment" and "resolution owner" text.

### IVC-07 — Flagged lines name their issue
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with a seeded "Exception" record open.

**Steps:**
1. Read the exceptions listed in the "N exceptions to resolve" panel.
2. Check other exception records until the issue types have been seen.
3. Sign in as Supplier "Lumière Aviation Services", open its order at "Exception" and read the line tags.

**Expected:**
- As Procurement, each exception names its issue in the panel (for example bank details that differ, or incomplete onboarding and bank verification).
- As Supplier, a price-flagged line reads "Invoice price outside 2% / €250 tolerance · to be fixed by Supplier".
- Reviewer decision (2026-12-11): the tolerance wording is checked in the supplier view; it does not appear in Procurement's panel.

### IVC-08 — No resolution action for Procurement, Budget Holder or Requester
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded "Exception" record. Sign in once per role. The Requester can only open their own records (see open questions).

**Steps:**
1. As Procurement, open the record and look at the actions.
2. As Budget Holder, open it from "Purchase requisitions" and look at the actions.
3. As Requester, open a record of theirs at Exception, if available, and look at the actions.

**Expected:**
- No resolution action is offered to any of the three. Resolution is SSC/AP's.

### IVC-09 — Supplier can correct an invoice held with them
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-09
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded "Exception" record where the invoice is with the supplier, and that supplier's name. Signed out.

**Steps:**
1. Sign in as Supplier with that supplier organisation.
2. Open the order from "My purchase orders".
3. Choose "Correct invoice", fix the flagged value and submit with a unique invoice number if one is required.

**Expected:**
- "Correct invoice" is offered.
- A corrected invoice can be submitted.

### IVC-10 — Requester sees "Processed" at Exception
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** INV-10
- **Data impact:** Read-only
- **Automation:** Manual only — until a seeded record owned by the Requester is at "Exception" (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. A requisition raised by the Requester that is at "Exception" is needed (seeded; see open questions).

**Steps:**
1. Open "My requests" and open that record.

**Expected:**
- The status reads "Processed".
- The exception is not exposed to the Requester.

### IVC-11 — Price difference inside and outside the 2% / €250 tolerance (addition)
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Manual only — matching is done by SSC/AP, who cannot sign in; only seeded exception data can be read
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement. Seeded exception records whose flagged line shows a price difference.

**Steps:**
1. Open seeded exception records with a price issue.
2. For each, compare the invoiced and expected values and the difference.

**Expected:**
- Every price-flagged line has a difference above the lower of 2% of the expected value and €250 (for example, 2% of €20,000 is €400 so the €250 cap applies; 2% of €5,000 is €100).
- The tolerance edges themselves cannot be tested without SSC/AP access. Reviewer decision (2026-12-11): stays Manual only.

## Notes for automation
- Only invoice submission by the Supplier is driveable (IVC-01 to IVC-05, IVC-09). Everything else reads seeded data and is display-only.
- Invoice numbers must be unique on every run; generate one from the timestamp.
- Submitting an invoice changes the shared record and cannot be undone except by a data reset; pick a different received order each run and do not assume a fixed count.
- Data resets on every deploy.
- Seeded orders at "Goods received" that a supplier can invoice from the portal: PO-REQ-2026-1055 (Atlantic Crew Mobility, 560 units), PO-REQ-2026-1081 (Meridian Advisory Partners). PO-REQ-2026-1054 (AerLynx Cargo Systems) was invoiced on 2026-12-15 while exploring (number "INV-LUM-2209" was accepted, because duplicate numbers are only refused within one supplier), so it no longer shows "Submit invoice →" until the next reset.
- The "Invoice number" box has no accessible label; its accessible name is its placeholder (INV-REQ-2026-<digits>). "Unit price (€)" starts at 0 and must be above 0, or the toast reads "Enter a positive quantity and unit price for every invoice line."
