# Raise and edit a requisition — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

The app runs on shared demo data. Cases that save or submit add records everyone sees. Give every new requisition a
unique ending (your initials and the time) so you can find your own.

### RAISE-01 — Requester raises a requisition and saves it as a draft (S-08)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests". This case adds a record to the shared data.

**Steps:**
1. Click "New purchase requisition".
2. In "Requirement" (the title) type "Crew room consumables — Dublin" followed by your initials and the time.
3. In "Entity" choose "ASL Airlines (Ireland) Ltd".
4. Choose a "Cost centre" and set "Purchase category" to "IT".
5. Open "Catalogue item" and check what is offered.
6. Choose "Headset — noise cancelling" and leave "Qty" at 1.
7. In "Required by" enter a date 30 days from today.
8. Make sure the currency of the request is EUR.
9. Click "Save draft".

**Expected:**
- In step 5 the catalogue follows the purchase category: with "IT" selected, IT items are offered.
- A currency can be seen or chosen, and is EUR.
- The record is saved and appears in "My requests" with status "Draft" and a number starting "PR-".

### RAISE-02 — Submitted requisition appears in the workspace with its new status (S-09)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests". This case adds a record to the shared data.

**Steps:**
1. Click "New purchase requisition".
2. Enter a unique "Requirement", "Entity" "ASL Airlines (Ireland) Ltd", any "Cost centre", "Purchase category" "IT" and a "Required by" date 30 days ahead.
3. Choose the catalogue item "MacBook Pro 14" (M4)" with "Qty" 20 (EUR 49,000.00).
4. Click "Submit request".
5. Open the "In progress" or "All" tab and find your requisition.

**Expected:**
- The requisition is listed with status "Waiting for Approval" (a value above EUR 25,000 needs the Budget Holder).
- It is no longer shown as "Draft".

### RAISE-03 — A company in "Other group companies" cannot raise (S-10)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests". If the request is wrongly accepted, a record is added to the shared data.

**Steps:**
1. Click "New purchase requisition".
2. Open "Entity" and read how the companies are grouped.
3. Try to choose "ASL Aviation Holdings DAC".
4. If it can be chosen, fill in all required fields with one headset and click "Submit request".

**Expected:**
- Only the four airline entities can raise; all other companies are grouped under "Other group companies".
- "ASL Aviation Holdings DAC" either cannot be chosen, or the request is refused and no requisition is created.

### RAISE-04 — Records are shown as PR-2026-xxxx although stored as REQ-2026-xxxx (S-11)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests". This case only reads data.

**Steps:**
1. Open any requisition from the list and note the number on the list and on the record page.
2. Look at the address bar.
3. In the interactive API docs (https://api-p2p.dnt.publicvm.com/docs), request the same record with X-Role "Requester", using the REQ- form of the number.

**Expected:**
- The screens show the number as "PR-2026-xxxx".
- The stored number (address bar and API answer) is "REQ-2026-xxxx" with the same digits.

### RAISE-05 — Changing a line on a draft recalculates the tier at once (S-20)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester with your own draft containing 1 "Meeting room video bar" (EUR 2,900.00, tier 1). This case changes shared data.

**Steps:**
1. Open the draft and note its value and tier (the tier is shown in the API answer for the record if the screen does not show it).
2. Edit the requisition, change "Qty" to 3 (EUR 8,700.00) and save without submitting.
3. Read the value and tier again.

**Expected:**
- Before the change the tier is 1.
- Straight after saving, the value is EUR 8,700.00 and the tier is 2, with no submit needed.

### RAISE-06 — A submitted requisition cannot be edited by the Requester (S-41)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, with a requisition that is "Waiting for Approval" (for example one you raised for 20 MacBook Pro 14").

**Steps:**
1. Open the requisition.
2. Look for an "Edit requisition" button or any editable field.

**Expected:**
- There is no "Edit requisition" button and the details are read-only (only "Draft" and "Returned for changes" records can be edited).

### RAISE-07 — "Add attachment" invents a placeholder file (S-110)
- **Status:** Approved
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests". Nothing is saved.

**Steps:**
1. Click "New purchase requisition".
2. Click "Add attachment".
3. Close the form without saving.

**Expected:**
- No file picker opens.
- A made-up file name such as "supporting-document-1.pdf" appears. This is a deliberate limit, not a defect.

## Notes for automation
- Confirmed in the live app (0.1.3): form labels "Requirement", "Requisition type", "Priority", "Entity", "Cost centre", "Purchase category", "Required by", "Business reason", "Catalogue item", "Qty", "GL account"; buttons "Save draft", "Submit request", "Add item", "Add attachment"; the placeholder "supporting-document-1.pdf" (seen on the edit form); PR- display with REQ- address.
- Seen in the live app and differing from the requirement: the form has no currency field; "Entity" shows no "Other group companies" grouping and offers a cost centre for "ASL Aviation Holdings DAC"; the catalogue lists the chosen category first but still offers every other item.
- Not confirmed: anything after saving or submitting (no record was saved). The requirement does not name the four airline entities.
- Closing the form with the Escape key keeps what was typed for the next opening.
