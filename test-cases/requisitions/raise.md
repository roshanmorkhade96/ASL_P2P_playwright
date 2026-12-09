# Raising a requisition

The Requester raises a purchase requisition with "New purchase requisition". The form opens as a centred dialog. Required fields carry a red asterisk; when a required field is missing the dialog refuses to save and shows the message in a red toast at the top right. Two behaviours are deliberate and often mistaken for defects: the catalogue follows the purchase category (not the cost centre), with items from other categories grouped under "Other categories"; and picking an item whose GL account the selected cost centre cannot charge moves the cost centre to one that can. Retrospective requests ("already purchased") need a justification and an attachment. The demo data is shared and resets on every deploy, so record numbers (for example PR-2026-1070) differ from run to run.

Requirement: REQ-01 — requirements/REQ-01-p2p-manual-test-pack.md, section "Raising a requisition"
Spec: tests/requisitions/raise.spec.ts

## Cases

### RQN-01 — Save with nothing filled in asks for a title
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Without filling in anything, click Save.

**Expected:**
- A red toast reads "Enter a requisition title."
- The dialog stays open and no requisition is created (the "My requests" list has no new row).

### RQN-02 — Title only: cost centre is required
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Enter the title "QA title only".
2. Click Save.

**Expected:**
- A red toast reads "Select a cost centre."
- Nothing is created.

### RQN-03 — Missing required-by date is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Enter the title "QA no date".
2. Choose entity "ASL Airlines UK Ltd" and any cost centre offered for it.
3. Leave "Required by" empty.
4. Click Save.

**Expected:**
- A red toast reads "Enter the required-by date."
- Nothing is created.

### RQN-04 — A line with no description is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Fill the header: title "QA empty line", entity "ASL Airlines UK Ltd", any cost centre offered, a Required by date in the future.
2. Add a line item and leave its description empty.
3. Click Save.

**Expected:**
- A red toast reads "Name the item you are buying, or choose one from the catalogue."
- Nothing is created.

### RQN-05 — A requisition with no lines is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Fill the header: title "QA no lines", entity "ASL Airlines UK Ltd", any cost centre offered, a Required by date in the future.
2. Delete every line item (use each row's remove control until none remain).
3. Click Save.

**Expected:**
- A red toast reads "Add at least one line item."
- Nothing is created.

### RQN-06 — Choosing a UK entity switches currency to GBP and reprices lines
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open. Category "IT & software" chosen and one catalogue line already added from the catalogue, with the entity set to an Irish entity so the currency is EUR (note the unit price shown).

**Steps:**
1. Open the entity picker and choose "ASL Airlines UK Ltd".

**Expected:**
- The currency switches to GBP without the user touching it.
- The catalogue line already added is repriced in sterling (its unit price and the totals change from the EUR figures noted before).

### RQN-07 — Irish, Belgian or French entity switches currency to EUR
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" chosen (currency GBP).

**Steps:**
1. Choose an Irish airline entity (record its name) and note the currency.
2. Switch back to "ASL Airlines UK Ltd", then choose a Belgian entity and note the currency.
3. Switch to "ASL Airlines UK Ltd" again, then choose a French entity and note the currency.

**Expected:**
- The currency is EUR after each of the three choices.

### RQN-08 — Entity picker searches all 48 group companies, airlines first
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open.

**Steps:**
1. Open the entity picker without typing and read the list order.
2. Type part of a name that belongs to a company in the "Other group companies" group into the picker's search box.
3. Clear the search box and scroll through the list, counting the entries.

**Expected:**
- The four airline entities are listed first; the remaining companies sit under "Other group companies".
- Typing in the search box finds the group company typed.
- In total, 48 group companies are searchable.

### RQN-09 — Other group companies offer no cost centre
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Open the entity picker and pick any company from "Other group companies".
2. Open the cost centre field.

**Expected:**
- No cost centre is offered for that company, so a requisition cannot be raised against it (Save would be refused with "Select a cost centre.").

### RQN-10 — IT & software catalogue lists IT items first
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" chosen and one line item added.

**Steps:**
1. Set the purchase category to "IT & software".
2. Open the catalogue cell on the line.

**Expected:**
- IT & software items are listed first.
- Items from other categories appear under a group headed "Other categories".
- Known behaviour — do not raise: the catalogue follows the purchase category, not the cost centre.

### RQN-11 — Item whose GL the cost centre cannot charge moves the cost centre
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd", category "IT & software", one cost centre chosen (record its name) and one line item added. Choose a catalogue item whose GL account that cost centre cannot charge (try items from "Other categories" until the cost centre changes; record the item).

**Steps:**
1. Pick the catalogue item in the line's catalogue cell.
2. Read the cost centre field.

**Expected:**
- The cost centre changes by itself to one that can charge the item's GL account.
- No error toast or message is shown.
- Known behaviour — do not raise: the cost centre moves deliberately.

### RQN-12 — Catalogue item fills description, unit, GL account and price in the requisition currency
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" (GBP), category "IT & software" and one line item added.

**Steps:**
1. Pick an item from the catalogue cell.

**Expected:**
- Description, unit, GL account and unit price are filled in.
- The price is shown in the requisition's currency (GBP, £).

### RQN-13 — Changing the quantity updates line and requisition totals
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-13
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" and one catalogue line added, quantity 1 (note the unit price, line total and requisition total).

**Steps:**
1. Change the line's quantity to 3.

**Expected:**
- The line total equals 3 times the unit price.
- The requisition total updates at once to match.

### RQN-14 — Removing a second line drops the total by that line's value
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-14
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" and one catalogue line added (note the requisition total).

**Steps:**
1. Add a second line and choose a catalogue item for it; note the new total and the second line's value.
2. Click the remove control on the second row.

**Expected:**
- The second line disappears.
- The requisition total drops by the second line's value and equals the figure noted at the start.

### RQN-15 — Off-catalogue ("Other") line is accepted but carries no price
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-15
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with entity "ASL Airlines UK Ltd" and one catalogue line added (note the requisition total).

**Steps:**
1. Add a second line.
2. In its catalogue cell choose "Other" and type the description "QA off-catalogue item".

**Expected:**
- The line is accepted (no refusal message for the description).
- The line carries no price, so the requisition total is unchanged.
- Known behaviour — do not raise: a requisition made only of off-catalogue lines totals €0, falls in tier 1 and is auto-approved and auto-ordered (do not submit this in a test unless it is meant to be created).

### RQN-16 — High priority shows a High marker in every list
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** REQ-16
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and completely filled in with valid data (title "QA high priority <time>", entity "ASL Airlines UK Ltd", a cost centre, a future Required by date, one catalogue line).

**Steps:**
1. Set Priority to "High".
2. Save as a draft (the Save draft route).
3. Find the requisition in "My requests" and in every other list it appears in for this role.

**Expected:**
- The requisition shows a High priority marker in every list it appears in.
- Creates a new draft requisition visible to others in the shared demo data until the next reset.

### RQN-17 — Save draft creates a Draft visible only to the raiser
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-17
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and completely filled in with valid data (title "QA draft <time>", entity "ASL Airlines UK Ltd", a cost centre, a future Required by date, one catalogue line).

**Steps:**
1. Save without submitting (the Save draft route).
2. Open "My requests" and find "QA draft <time>".
3. Sign out, sign in as Budget Holder and look in "My tasks" and "Purchase requisitions" for "QA draft <time>".

**Expected:**
- The requisition is created with status Draft and appears under "My requests".
- No approver sees it (it is not in the Budget Holder's lists).

### RQN-18 — Editing a draft keeps the changes and the Draft status
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-18
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. Create and save a draft requisition titled "QA draft <time>" (entity "ASL Airlines UK Ltd", a cost centre, a future Required by date, one catalogue line with quantity 1), as in RQN-17.

**Steps:**
1. Open "QA draft <time>" from "My requests".
2. Change the title to "QA draft edited <time>" and the quantity to 2.
3. Save (without submitting).
4. Reopen the record.

**Expected:**
- The new title and quantity 2 are shown after reopening.
- The status is still Draft.

### RQN-19 — Submitting a draft changes its status and locks editing
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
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
- **Requirement:** REQ-01
- **Pack ID:** REQ-20
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and empty.

**Steps:**
1. Set Request type to "Retrospective (already purchased)".

**Expected:**
- The "Required by" field is replaced by "Already received".
- Justification and an attachment become mandatory (marked required).

### RQN-21 — Retrospective without justification is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-21
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Request type "Retrospective (already purchased)", title "QA retro no justification", entity "ASL Airlines UK Ltd", a cost centre, "Already received" date filled in and one catalogue line added.

**Steps:**
1. Leave the justification empty.
2. Click Save.

**Expected:**
- A red toast reads "Provide a justification for this retrospective requisition."
- Nothing is created.

### RQN-22 — Retrospective without attachment is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-22
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Request type "Retrospective (already purchased)", title "QA retro no attachment", entity "ASL Airlines UK Ltd", a cost centre, "Already received" date filled in and one catalogue line added.

**Steps:**
1. Enter the justification "Invoice received before approval, QA test".
2. Do not add an attachment.
3. Click Save.

**Expected:**
- A red toast reads "Attach the invoice for the purchase already made."
- Nothing is created.

### RQN-23 — Retrospective under €5,000 goes to Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** REQ-23
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Request type "Retrospective (already purchased)", title "QA retro <time>", entity "ASL Airlines UK Ltd", a cost centre, "Already received" date filled in, one catalogue line well under €5,000 in value, the justification "Invoice received before approval, QA test" and an attachment added with "Add attachment".

**Steps:**
1. Submit the requisition.
2. Note the toast.
3. Sign in as Procurement and look for "QA retro <time>" in "My tasks".

**Expected:**
- The toast reads "Retrospective request sent to Procurement".
- The requisition goes to Procurement: it is not sent to an approver (Budget Holder) and no purchase order is raised automatically.
- Known behaviour — do not raise: "Add attachment" creates a placeholder PDF with no file picker.
- Creates a submitted requisition visible to other roles until the next reset.

### RQN-24 — Required-by date in the past is refused (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with title "QA past date", entity "ASL Airlines UK Ltd", a cost centre and one catalogue line added.

**Steps:**
1. Enter yesterday's date in "Required by".
2. Click Save.

**Expected:**
- The pack does not state this rule. Record exactly what the app does (refusal with its wording, or acceptance); see open question 2.

### RQN-25 — Quantity of zero is not accepted (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open and filled in with a valid header and one catalogue line.

**Steps:**
1. Change the quantity to 0.
2. Click Save.

**Expected:**
- The pack does not state this rule. Record exactly what the app does (refusal and wording, quantity reset, or acceptance with a €0 total); see open question 3.

### RQN-26 — Retrospective with justification and attachment but not "Already received" date is refused (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** —
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, "New purchase requisition" dialog open with Request type "Retrospective (already purchased)", title "QA retro no received date", entity "ASL Airlines UK Ltd", a cost centre, one catalogue line, the justification "QA test" and an attachment added.

**Steps:**
1. Leave "Already received" empty.
2. Click Save.

**Expected:**
- The pack does not state the message for this. Record what the app does; see open question 4. Nothing should be created.

## Notes for automation

- Record numbers (PR-2026-xxxx) and seeded dates change every run and on every deploy; find records by the unique title with a timestamp, never by number.
- Cases that create or submit records (RQN-16 to RQN-19, RQN-23) change data other people see; the demo data is shared and resets on deploy. Create the draft in test setup (through the form) rather than relying on another test.
- The refusal messages appear as a red toast at the top right; assert on the toast text and that the dialog remains open.
- Catalogue item names, GL accounts and cost centres are not given in the pack: pick them from the live app during exploration. For RQN-11, find an item/cost-centre pair where the cost centre changes and store it in `src/data/`.
- Exchange rates are fixed at £1 = €1.17 and $1 = €0.92, which helps compute tiers (RQN-19).
- "Required by" dates should be computed relative to today.
