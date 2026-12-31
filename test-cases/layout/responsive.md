# Mobile layout — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. The breakpoint is 1024 px: below it,
tables become card lists and form rows stack. Set the browser window's inner width with the browser's device toolbar.
These cases change no data.

### RESP-01 — At exactly 1024 px the list is still a table (S-100)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Set the width to 1024 px.

**Expected:**
- The requisitions are shown as a table with column headings, because cards appear only below 1024 px. (The approved plan expects cards here.)

### RESP-02 — At 1023 px the list becomes cards (S-101)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Set the width to 1023 px.

**Expected:**
- Each requisition is a card; nothing is cut off and the page does not scroll sideways.

### RESP-03 — At 1025 px the list is a table (S-102)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Set the width to 1025 px.

**Expected:**
- The requisitions are shown as a table with column headings.

### RESP-04 — Form rows stack below 1024 px (S-103)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester with "New purchase requisition" open.

**Steps:**
1. Set the width to 1024 px and look at rows that hold several fields, such as "Requisition type" and "Priority".
2. Set the width to 1023 px and look again.
3. Close the form without saving.

**Expected:**
- At 1024 px the multi-column rows are still side by side.
- At 1023 px they stack in a single column and every field is usable. (The approved plan expects stacking at 1024 px too.)

## Notes for automation
- Not confirmed in the live app: the window could not be resized during writing.
