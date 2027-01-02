# Lists, filters and alerts

Every list opens newest first and is re-sorted by clicking a column heading. The workspace splits into tabs: Pending your action, Overdue (4+ days), In progress, Completed and All.

The demo data is shared and resets on every deploy, and seeded dates move with the clock, so no case assumes fixed row counts or exact ages. Known behaviour, do not raise: on an approver's own tabs the Status column and filter are hidden; they return on All (see LST-08).

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Lists, filters and alerts"
Spec: tests/workspace/lists.spec.ts

## Cases

### LST-01 — A newly submitted requisition is at the top of the approver's list
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester at 1440px.

**Steps:**
1. Raise and submit a requisition worth about €40,000 so it waits for the Budget Holder. Note the number.
2. Sign out and sign in as Budget Holder, landing on "My tasks", tab "Pending your action".

**Expected:**
- The new requisition is at the top of the list. Newest first is the default order.

### LST-02 — Clicking the Raised heading twice reverses the order and back
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "Purchase requisitions" register with at least three rows.

**Steps:**
1. Note the first and last row.
2. Click the "Raised" column heading once, and note the order and the arrow in the heading.
3. Click "Raised" again, and note the order and the arrow.

**Expected:**
- After the first click the order is reversed (oldest first).
- After the second click it reverses back to newest first.
- The arrow in the heading follows each change.

### LST-03 — Sorting by Value sorts numerically
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px, on the "Purchase requisitions" register, which shows a Value or Total column. The list contains values of different digit lengths (for example €9,000 and €141,600; if the seed has no such pair, see open question).

**Steps:**
1. Click the "Value" column heading.
2. Click it again to reverse the direction.
3. Find a row of about €9,000 and a row of about €141,600 in each direction.

**Expected:**
- Rows order by value, not by the text of the number. €9,000 sorts below €141,600 in ascending order and above it in descending order.

### LST-04 — The entity filter offers all 48 group companies
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px, on the "Purchase requisitions" register.

**Steps:**
1. Open the entity filter.
2. Scroll or search through the options.

**Expected:**
- All 48 group companies are offered, not only the ones present in the rows.

### LST-05 — Filtering by an entity with no rows shows an empty state
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px, on the "Purchase requisitions" register. Pick a group company that has no row in the list (compare the entity filter options with the rows).

**Steps:**
1. Open the entity filter and choose that company.

**Expected:**
- The list is empty with an explanatory line.
- A way to clear the filter is offered; using it brings the rows back.

### LST-06 — Clear filters resets every filter
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px, on the "Purchase requisitions" register. Note the number of rows shown.

**Steps:**
1. Apply two filters (for example Entity and Status).
2. Check that the list narrowed.
3. Click "Clear filters".

**Expected:**
- Every filter resets to its default.
- The full list returns, with the same rows as before filtering.

### LST-07 — No Supplier filter for Budget Holder or Requester
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on the login page, 1440px.

**Steps:**
1. Sign in as Budget Holder and look at the filters on "My tasks" and on "Purchase requisitions".
2. Sign out, sign in as Requester and look at the filters on "My requests".

**Expected:**
- There is no Supplier filter for either role. Neither role picks the supplier.

### LST-08 — Status filter hidden on Pending your action, shown on All
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks".

**Steps:**
1. Open the "Pending your action" tab and look for a Status filter.
2. Open the "All" tab and look for a Status filter.

**Expected:**
- The Status filter is hidden on "Pending your action" and shown on "All". Every row on your own tabs has the same status, so there is nothing to tell apart.

Note: the Status column and filter being hidden on an approver's own tabs is on the "Known behaviour — do not raise" list (under review with the client); do not raise it as a defect.

### LST-09 — Row counts agree with the "items" figure and tab badges
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks".

**Steps:**
1. On each tab (Pending your action, Overdue (4+ days), All), count the rows.
2. Compare the count with the "items" figure beside the tabs and with the tab's badge.
3. Sign in as Requester and repeat on "My requests" (tabs Pending your action, In progress, Completed, All).

**Expected:**
- The row count agrees with the "items" figure, and each tab badge matches its own list.
- Tab names follow the app (reviewer decision, 2026-12-11). Approvers have Pending your action, Overdue (4+ days) and All. The Requester has Pending your action, In progress, Completed and All, with no Overdue tab.

### LST-10 — A requisition waiting 4 or more days shows under Overdue with a red marker
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks". A seeded requisition waiting 4 or more days exists (seed dates move with the clock, so ages vary; a freshly raised one cannot be used on the day).

**Steps:**
1. On "Pending your action", find a requisition waiting 4 or more days and read its marker.
2. Open the "Overdue (4+ days)" tab and find the same requisition.
3. Open the "All" tab and read the same requisition's Status cell.

**Expected:**
- On "Pending your action" its marker reads "Pending N days", where N is 4 or more.
- The requisition appears under "Overdue (4+ days)".
- On "All" its Status cell carries the red marker "Overdue · N days".

### LST-11 — The red overdue banner counts, names the oldest, and can be marked as seen
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks", with at least one overdue requisition (see LST-10).

**Steps:**
1. Read the red banner at the top of the workspace.
2. Click "View all".
3. Return to the workspace and click "Mark these as seen".

**Expected:**
- The banner reads "N requisitions pending for 4+ days · oldest PR-…, N days" (for one, "1 requisition pending…"). The count matches the "Overdue (4+ days)" tab badge.
- "View all" opens the "Overdue (4+ days)" tab.
- "Mark these as seen" dismisses the banner. There is no close icon (reviewer decision, 2026-12-11).
- Marking the banner as seen may change what other testers signed in as Budget Holder see.

### LST-12 — Search by requisition number finds the record and also reaches other record types
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px. Note a requisition number from the register (for example PR-2026-1070 if present) and an order, invoice and supplier name from their registers.

**Steps:**
1. Type the requisition number into the top search box.
2. Clear it and type the name or number of an order, an invoice and a supplier in turn.

**Expected:**
- The requisition is found by its number.
- Searching also reaches orders, invoices and suppliers.

### LST-13 — Searching part of a title lists matches and opens a full page
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-13
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px. Note part of a requisition title from the register.

**Steps:**
1. Type that part of the title in the top search box.
2. Select one of the matches.

**Expected:**
- Matches are listed.
- Selecting one opens the record as a full page (not a side panel).

### LST-14 — Browser Back returns to the list with tab and filters kept
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-14
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks".

**Steps:**
1. Select the "All" tab and apply one filter.
2. Open a record from the list.
3. Click the browser Back button.

**Expected:**
- The list returns with the same tab ("All") and the same filter still applied.

### LST-15 — Procurement registers have their own columns and filters, no empty or duplicate headings
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** LST-15
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement at 1440px.

**Steps:**
1. Open "Purchase orders" and read its column headings and filters.
2. Open "Contracts" and do the same.
3. Open "Suppliers" and do the same.

**Expected:**
- Each register opens with its own columns and filters.
- No column heading is empty and none is duplicated.

## Notes for automation

- Row counts, ages and dates change every day and on every deploy; compare counts on screen with each other (rows against the "items" figure), never to a literal number.
- LST-03 needs two rows with different digit lengths; if the seed lacks them, create two requisitions of different values as Requester first.
- LST-10 and LST-11 depend on seeded aged requisitions; the test must check for them first and skip with a reason if the seed has none.
- The 48 group companies (LST-04) can be asserted as a count of options in the filter list.
