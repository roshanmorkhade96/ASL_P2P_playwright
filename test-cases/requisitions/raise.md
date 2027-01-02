# Raising a requisition

The Requester raises a purchase requisition with "New purchase requisition". The form opens as a centred dialog. Required fields carry a red asterisk; when a required field is missing the dialog refuses to save and shows the message in a red toast at the top right. Two behaviours are deliberate and often mistaken for defects: the catalogue follows the purchase category (not the cost centre), with items from other categories grouped under "Other categories"; and picking an item whose GL account the selected cost centre cannot charge moves the cost centre to one that can. Retrospective requests ("already purchased") need a justification and an attachment. The demo data is shared and resets on every deploy, so record numbers (for example PR-2026-1070) differ from run to run.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Raising a requisition"
Spec: tests/requisitions/raise.spec.ts

## Cases

### RQN-01 — "Save draft" with nothing filled in asks for a title
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Without filling in anything, click "Save draft".

**Expected:**
- A red toast reads "Enter a requisition title."
- The dialog stays open and no requisition is created (the "My requests" list has no new row).

### RQN-02 — Title only: cost centre is required
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Enter "QA title only" in "Requirement".
2. Clear the cost centre the app has filled in.
3. Click "Save draft".

**Expected:**
- A red toast reads "Select a cost centre."
- Nothing is created.

### RQN-03 — Missing required-by date is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Enter "QA no date" in "Requirement".
2. Choose entity "ASL Airlines UK Ltd" and any cost centre offered for it.
3. Leave "Required by" empty.
4. Click "Save draft".

**Expected:**
- A red toast reads "Enter the required-by date."
- Nothing is created.

### RQN-04 — A line with no description is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Fill the header: Requirement "QA empty line", entity "ASL Airlines UK Ltd", any cost centre offered, a Required by date in the future.
2. Leave the line the form starts with empty (no catalogue item, no description).
3. Click "Save draft".

**Expected:**
- A red toast reads "Name the item you are buying, or choose one from the catalogue."
- Nothing is created.
- Known defect (reviewer, 2026-12-11): release 0.1.3 shows "Add at least one line item." instead. The pack's message is the expected one; this case fails until the app is fixed.

### RQN-05 — A requisition with no lines is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Fill the header: Requirement "QA no lines", entity "ASL Airlines UK Ltd", any cost centre offered, a Required by date in the future.
2. Clear the only line: empty its catalogue item and its description. ("Remove item" is disabled while it is the only line, so the line cannot be deleted.)
3. Click "Save draft".

**Expected:**
- A red toast reads "Add at least one line item."
- Nothing is created.

### RQN-06 — A UK entity prices the requisition in GBP
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-06
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open. Requirement "QA GBP <time>", category "IT", one catalogue item chosen on the line, a Required by date in the future, and an Irish entity chosen first.

**Steps:**
1. Open the entity picker and choose "ASL Airlines UK Ltd".
2. Click "Save draft".
3. Open "QA GBP <time>" from "My requests".

**Expected:**
- On the record page the total and the line's unit price are shown in sterling (£), not euro.
- Reviewer decision (2026-12-11): the form shows no currency or prices, so currency is checked on the saved record page.
- Creates a draft requisition visible to other roles until the next reset.

### RQN-07 — Irish, Belgian or French entity prices the requisition in EUR
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Raise a draft "QA EUR IE <time>" for an Irish airline entity (record its name): category "IT", one catalogue item, a Required by date in the future; click "Save draft".
2. Repeat with a Belgian entity ("QA EUR BE <time>") and a French entity ("QA EUR FR <time>").
3. Open each of the three drafts from "My requests".

**Expected:**
- On each record page the total and the line's unit price are shown in euro (€).
- Reviewer decision (2026-12-11): checked on the saved record page, not on the form.
- Creates three draft requisitions visible to other roles until the next reset.

### RQN-08 — Entity picker searches all 48 group companies
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open.

**Steps:**
1. Open the entity picker and type part of the name of a group company that is not one of the four airlines.
2. Clear the search box and scroll through the list, counting the entries.

**Expected:**
- Typing in the search box finds the group company typed.
- In total, 48 group companies are listed.
- Reviewer decision (2026-12-11): the pack's "airlines first" order and "Other group companies" heading are out of date and are not checked.

### RQN-09 — Other group companies offer no cost centre
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Open the entity picker and pick any group company that is not one of the four airlines.
2. Open the cost centre field.

**Expected:**
- No cost centre is offered for that company, so a requisition cannot be raised against it (Save would be refused with "Select a cost centre.").

### RQN-10 — IT catalogue lists IT items first
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" chosen and one line item added.

**Steps:**
1. Set the purchase category to "IT".
2. Open the catalogue cell on the line.

**Expected:**
- IT items are listed first.
- Items from other categories appear under a group headed "Other categories" (check by eye: the heading may not be read out by assistive technology).
- Known behaviour — do not raise: the catalogue follows the purchase category, not the cost centre.

### RQN-11 — Item whose GL the cost centre cannot charge moves the cost centre
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd", category "IT", one cost centre chosen (record its name) and one line item added. Choose a catalogue item whose GL account that cost centre cannot charge (try items from "Other categories" until the cost centre changes; record the item).

**Steps:**
1. Pick the catalogue item in the line's catalogue cell.
2. Read the cost centre field.

**Expected:**
- The cost centre changes by itself to one that can charge the item's GL account.
- No error toast or message is shown.
- Known behaviour — do not raise: the cost centre moves deliberately.

### RQN-12 — Catalogue item fills the GL account; the saved line is priced in the requisition currency
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-12
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Requirement "QA catalogue <time>", entity "ASL Airlines UK Ltd" (GBP), category "IT", a Required by date in the future.

**Steps:**
1. Pick an item from the line's catalogue cell (record its name).
2. Read the "GL account" box on the line.
3. Click "Save draft" and open "QA catalogue <time>" from "My requests".

**Expected:**
- On the form, the GL account fills in by itself and cannot be edited.
- On the record page, the line shows the item with its unit price in sterling (£).
- Reviewer decision (2026-12-11): the form shows no price, so the price is checked on the saved record page.
- Creates a draft requisition visible to other roles until the next reset.

### RQN-13 — Quantity sets the line and requisition totals
- **Status:** Needs-update
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-13
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/requisitions/raise-totals.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with "Requirement" "QA auto <HH:MM> quantity", entity "ASL Airlines UK Ltd · ASLUK", "Purchase category" "Office & consumables", a "Required by" date at least a month ahead (DD-MM-YYYY) and the catalogue item "Desk — sit / stand" chosen on the line (quantity 1). The form shows no price or total; the totals are read on the saved record.

**Steps:**
1. Change the line's "Qty" to 3.
2. Click "Save draft". A toast reads "Requisition saved as draft" with "The draft is saved in your tasks."
3. Open "QA auto <HH:MM> quantity" from "My requests" (it has status "Draft", next step "Submit →").

**Expected:**
- On the record page the line reads "3 ea · EMA-ADM · category 620100", with the unit price "£581.20 each" and the line total "£1,743.60" (3 × £581.20).
- The total at the top of the record equals that line total, "£1,743.60". (Proposed 2026-12-15, awaiting re-approval: a single-line record shows no "Total" row; that row appears only when the requisition has two or more lines, e.g. PR-2026-1097. Was: "The "Total" row and the total at the top of the record equal that line total".)
- Reviewer decision (2026-12-11): totals are checked on the saved record page. Confirmed live 2026-12-15 that the record shows unit price ("each"), line total and total; the line total is shown on its own, without "each", when the quantity is 1.
- Creates a draft requisition (visible only to its raiser).

### RQN-14 — A removed second line is not counted in the total
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-14
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Requirement "QA remove line <time>", entity "ASL Airlines UK Ltd", a Required by date in the future and one catalogue item chosen on the line (record it).

**Steps:**
1. Click "Add item" and choose a different catalogue item on the second line.
2. Click "Remove item" on the second line.
3. Click "Save draft" and open "QA remove line <time>" from "My requests".

**Expected:**
- The second line disappears from the form.
- The record page lists only the first item, and the requisition total equals that line's value.
- Reviewer decision (2026-12-11): totals are checked on the saved record page.
- Creates a draft requisition visible to other roles until the next reset.

### RQN-15 — Off-catalogue ("Other") line is accepted but carries no price
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-15
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Requirement "QA off-catalogue <time>", entity "ASL Airlines UK Ltd", a Required by date in the future and one catalogue item chosen on the line.

**Steps:**
1. Click "Add item".
2. In the new line's catalogue cell choose "Other — not in the catalogue" and type the description "QA off-catalogue item".
3. Click "Save draft" and open "QA off-catalogue <time>" from "My requests".

**Expected:**
- The draft is saved (no refusal message for the description).
- On the record page the off-catalogue line carries no price, and the requisition total equals the catalogue line's value.
- Reviewer decision (2026-12-11): totals are checked on the saved record page.
- Known behaviour — do not raise: a requisition made only of off-catalogue lines totals €0, falls in tier 1 and is auto-approved and auto-ordered (do not submit this in a test unless it is meant to be created).

### RQN-16 — High priority shows a High marker in every list
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-16
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and completely filled in with valid data (Requirement "QA high priority <time>", entity "ASL Airlines UK Ltd", a cost centre, a future Required by date, one catalogue line).

**Steps:**
1. Set Priority to "High".
2. Click "Save draft".
3. Find the requisition in "My requests" and in every other list it appears in for this role.

**Expected:**
- The requisition shows a High priority marker in every list it appears in.
- Creates a new draft requisition visible to others in the shared demo data until the next reset.

### RQN-17 — Save draft creates a Draft visible only to the raiser
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-17
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** tests/requisitions/raise-totals.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and completely filled in with valid data: "Requirement" "QA auto <HH:MM> draft", entity "ASL Airlines UK Ltd · ASLUK", "Purchase category" "Office & consumables", a "Required by" date at least a month ahead (DD-MM-YYYY), and one line with the catalogue item "Desk — sit / stand" (quantity 1).

**Steps:**
1. Click "Save draft" (do not submit). Read the toast.
2. Open "My requests" and find "QA auto <HH:MM> draft".
3. Click "Sign out", sign in as "Budget Holder" and look for "QA auto <HH:MM> draft" in "My tasks" (tab "All") and in "Purchase requisitions".

**Expected:**
- The toast reads "Requisition saved as draft" with "The draft is saved in your tasks."
- The requisition is created with status "Draft" and next step "Submit →", and appears under "My requests" (tab "Pending your action").
- No approver sees it: it is not in the Budget Holder's "My tasks" or "Purchase requisitions" (the same holds for Procurement, see VIS-01).

### RQN-18 — Editing a draft keeps the changes and the Draft status
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-18
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. Create and save a draft requisition titled "QA draft <time>" (entity "ASL Airlines UK Ltd", a cost centre, a future Required by date, one catalogue line with quantity 1), as in RQN-17.

**Steps:**
1. Open "QA draft <time>" from "My requests".
2. Change "Requirement" to "QA draft edited <time>" and the quantity to 2.
3. Click "Save draft" (do not submit).
4. Reopen the record.

**Expected:**
- The new Requirement text and quantity 2 are shown after reopening.
- The status is still Draft.

### RQN-19 — Submitting a draft changes its status and locks editing
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-19
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. Create and save a draft requisition titled "QA draft <time>" with a small value (for example one catalogue line well under €5,000 equivalent; this would be auto-approved and ordered on submission) as in RQN-17.

**Steps:**
1. Open the draft from "My requests".
2. Submit it.
3. Reopen the record from "My requests".

**Expected:**
- The status changes from Draft (the next status depends on its value: for a value up to €25,000 it is auto-approved and shows as "Processed"; above that it shows "Waiting for Approval").
- The record can no longer be edited.
- Submitting changes data others can see (and may create a purchase order) until the next reset.

### RQN-20 — Retrospective type swaps Required by for "Already received" and makes justification and attachment mandatory
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-20
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Set "Requisition type" to "Retrospective (already purchased)".

**Expected:**
- The "Required by" box is disabled and shows "Already received".
- "Business reason" becomes required (marked with an asterisk).
- A new required field "Invoice" appears, with the button "Attach invoice".

### RQN-21 — Retrospective without justification is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-21
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with "Requisition type" "Retrospective (already purchased)", Requirement "QA retro no justification", entity "ASL Airlines UK Ltd", a cost centre and one catalogue line added.

**Steps:**
1. Leave "Business reason" empty.
2. Click "Save draft".

**Expected:**
- A red toast reads "Provide a justification for this retrospective requisition."
- Nothing is created.

### RQN-22 — Retrospective without attachment is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-22
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with "Requisition type" "Retrospective (already purchased)", Requirement "QA retro no attachment", entity "ASL Airlines UK Ltd", a cost centre and one catalogue line added.

**Steps:**
1. Enter "Invoice received before approval, QA test" in "Business reason".
2. Do not click "Attach invoice".
3. Click "Save draft".

**Expected:**
- A red toast reads "Attach the invoice for the purchase already made."
- Nothing is created.

### RQN-23 — Retrospective under €5,000 goes to Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** REQ-23
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with "Requisition type" "Retrospective (already purchased)", Requirement "QA retro <time>", entity "ASL Airlines UK Ltd", a cost centre, one catalogue line well under €5,000 in value, "Business reason" "Invoice received before approval, QA test" and an invoice added with "Attach invoice".

**Steps:**
1. Click "Submit request".
2. Note the toast.
3. Sign in as Procurement and look for "QA retro <time>" in "My tasks".

**Expected:**
- The toast reads "Retrospective request sent to Procurement".
- The requisition goes to Procurement: it is not sent to an approver (Budget Holder) and no purchase order is raised automatically.
- Known behaviour — do not raise: "Attach invoice" creates a placeholder PDF with no file picker.
- Creates a submitted requisition visible to other roles until the next reset.

### RQN-24 — Required-by date in the past is refused (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Requirement "QA past date", entity "ASL Airlines UK Ltd", a cost centre and one catalogue line added.

**Steps:**
1. Enter yesterday's date in "Required by".
2. Click "Save draft".

**Expected:**
- The pack does not state this rule. Record exactly what the app does (refusal with its wording, or acceptance). Kept by the reviewer on 2026-12-11 (open question 28); the expected result is fixed once the rule is defined.

### RQN-25 — Quantity of zero is not accepted (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and filled in with a valid header and one catalogue line.

**Steps:**
1. Change the quantity to 0.
2. Click "Save draft".

**Expected:**
- The pack does not state this rule. Record exactly what the app does (refusal and wording, quantity reset, or acceptance with a €0 total). Kept by the reviewer on 2026-12-11 (open question 28); the expected result is fixed once the rule is defined.

### RQN-26 — Retrospective with justification and attachment but not "Already received" date is refused (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with "Requisition type" "Retrospective (already purchased)", Requirement "QA retro no received date", entity "ASL Airlines UK Ltd", a cost centre, one catalogue line, "Business reason" "QA test" and an invoice added with "Attach invoice".

**Steps:**
1. Leave "Already received" empty.
2. Click "Save draft".

**Expected:**
- The pack does not state the message for this. Record what the app does. Nothing should be created. Kept by the reviewer on 2026-12-11 (open question 28).
- Note: in release 0.1.3 the "Required by" box is disabled and shows "Already received" for Retrospective requests, so there may be no date to leave empty. If so, record that.

## Notes for automation

- Record numbers (PR-2026-xxxx) and seeded dates change every run and on every deploy; find records by the unique title with a timestamp, never by number.
- The catalogue price table (euro per item; sterling = euro / 1.17 rounded) and the cost-centre rule are in `test-cases/_exploration/2026-12-15-high-priority-flows.md`. Items of different GL accounts need a cost centre that can charge all of them; the form moves the cost centre by itself when an item is picked, and the server refuses a save with "GL account <n> is not valid for cost centre <c>." when the final choice does not fit. Quantity accepts up to three decimals.
- Currency, prices and totals are not on the form (release 0.1.3); RQN-06, RQN-07 and RQN-12 to RQN-15 save a draft and check the record page, so they create draft records.
- Cases that create or submit records (RQN-06, RQN-07, RQN-12 to RQN-19, RQN-23) change data other people see; the demo data is shared and resets on deploy. Create the draft in test setup (through the form) rather than relying on another test.
- The refusal messages appear as a red toast at the top right; assert on the toast text and that the dialog remains open.
- Catalogue item names, GL accounts and cost centres are not given in the pack: pick them from the live app during exploration. For RQN-11, find an item/cost-centre pair where the cost centre changes and store it in `src/data/`.
- Exchange rates are fixed at £1 = €1.17 and $1 = €0.92, which helps compute tiers (RQN-19).
- "Required by" dates should be computed relative to today.
