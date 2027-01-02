# Phone and tablet layout

The touch layout starts below 1024px. There is one breakpoint, so 1023px and 390px behave the same way; 1024px and above is the desk layout. Test at 390px (iPhone-sized) and 768px, in both themes. Cases state the width and theme they start in; default theme is the light theme unless the case says otherwise.

Known behaviour, do not raise: the printable purchase order keeps A4 width on a phone (RWD-09). The demo data is shared and resets on every deploy, so no case assumes fixed rows.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Phone and tablet layout"
Spec: tests/layout/responsive.spec.ts

## Cases

### RWD-01 — My tasks at 390px shows cards
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder, browser width 390px, light theme, on "My tasks" with at least one row.

**Steps:**
1. Look at the list on the page.
2. Look at one card.

**Expected:**
- Every table is a list of cards.
- The first column is the card heading and the rest are labelled lines.

### RWD-02 — My tasks at 1024px shows the desk table
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder, browser width 1024px, light theme, on "My tasks".

**Steps:**
1. Look at the list on the page.

**Expected:**
- The desk table returns with column headings.

### RWD-03 — Sidebar is a drawer behind the menu control at 390px
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder, browser width 390px, on "My tasks".

**Steps:**
1. Look for the sidebar on the page.
2. Tap the menu control at the top left.

**Expected:**
- The sidebar is not shown permanently; it is behind the menu control at the top left.
- Tapping the control opens it as a drawer over the page.

### RWD-04 — No horizontal scrolling at 390px
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, browser width 390px.

**Steps:**
1. Open each of "My tasks", "Purchase requisitions", "Purchase orders", "Contracts" and "Suppliers".
2. On each page try to scroll sideways.

**Expected:**
- Nothing scrolls horizontally.
- No row is cut off at the right edge.

### RWD-05 — New requisition form is a full-screen sheet at 390px
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester, browser width 390px, light theme, on "My requests". Do not save the form.

**Steps:**
1. Open "New purchase requisition".
2. Add a line item and look at it.

**Expected:**
- The form fills the screen as a sheet.
- The item lines stack into labelled blocks rather than a clipped grid.

### RWD-06 — No zoom on focusing a text field on iOS
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-06
- **Data impact:** Read-only
- **Automation:** Manual only — needs a real iPhone or iOS simulator; desktop browsers do not reproduce the iOS focus zoom
- **Automated in:** —
- **Approved:** —

**Starting point:** An iPhone or iOS simulator, signed in as Requester, on the "New purchase requisition" form.

**Steps:**
1. Tap into the title text field.
2. Tap into other text fields in turn.

**Expected:**
- The page does not zoom in on focus. Fields are 16px on touch screens for this reason.

### RWD-07 — Table toolbar folds filters behind a Filters control at 390px
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, browser width 390px, on "Purchase requisitions".

**Steps:**
1. Look at the table toolbar.
2. Tap the Filters control.

**Expected:**
- The search box stays visible and the rest of the filters fold behind a "Filters" control.
- Tapping the control reveals the filters.

### RWD-08 — A requisition at 390px reads as a full page with a reachable action panel
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder, browser width 390px, with a requisition waiting for the Budget Holder (for example one worth about €40,000 raised by Requester; or one on "Pending your action").

**Steps:**
1. Open the requisition from "My tasks".
2. Scroll down the page to the action panel.

**Expected:**
- The whole record reads as a full page.
- The action panel is reachable without horizontal scrolling.

### RWD-09 — Printable purchase order keeps A4 width at 390px
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, browser width 390px, on "Purchase orders" with at least one order.

**Steps:**
1. Open an order and open its print view.
2. Look at the document and scroll within it.

**Expected:**
- The document keeps its A4 width and scrolls inside its own box. This is deliberate.

Note: this is on the "Known behaviour — do not raise" list; do not raise the A4 width as a defect.

### RWD-10 — Top bar items line up on one row on a desktop window
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-10
- **Data impact:** Read-only
- **Automation:** Manual only — "same height" and "fully visible" are visual judgements; only the one-row part may be automated
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder at 1440px, on "My tasks". The notification bell shows a count.

**Steps:**
1. Look at the top bar.
2. Compare the search, theme, bell, account chip and sign-out controls.
3. Sign in as Requester, then as Supplier, and look at the top bar each time.

**Expected:**
- Search, theme, bell, account chip and sign-out line up on one row, all the same height.
- The notification count is fully visible.
- The bell is shown only for roles with tasks (Budget Holder and Procurement). The Requester and Supplier top bars have no bell, and their other controls still line up on one row (reviewer decision, 2026-12-11).

### RWD-11 — Card and form layouts in dark mode
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-11
- **Data impact:** Read-only
- **Automation:** Manual only — "legible contrast" and "no white panels" are visual judgements
- **Automated in:** —
- **Approved:** —

**Starting point:** Browser width 390px, dark theme (switch with the moon icon). Signed in as Budget Holder for the first part and as Requester for the second.

**Steps:**
1. As Budget Holder, open "My tasks" and repeat the RWD-01 check.
2. As Requester, open "New purchase requisition" and repeat the RWD-05 check.
3. Look for any white or unthemed panels.

**Expected:**
- Same layout as in light mode (cards; full-screen sheet with stacked lines).
- Text contrast is legible.
- No white panels are left behind.

### RWD-12 — Landscape phone on a record page reflows without clipping
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** RWD-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on a phone (or a browser emulating one, 390px wide), with a record page open.

**Steps:**
1. Open any requisition from "My tasks".
2. Rotate the phone to landscape (for example 844px by 390px).

**Expected:**
- The layout reflows with no clipped content.

### RWD-13 — Breakpoint: 1023px is touch layout, 1024px is desk layout (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** — (addition; the pack states the breakpoint but has no case for the exact edge)
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder, light theme, on "My tasks" with at least one row.

**Steps:**
1. Set the browser width to 1023px and look at the list and the sidebar.
2. Set the browser width to 1024px and look at the list and the sidebar.

**Expected:**
- At 1023px the touch layout applies: cards, and the sidebar behind the menu control.
- At 1024px the desk layout applies: table with column headings and the sidebar shown permanently.

## Notes for automation

- Use viewport sizes 390x844, 768x1024, 1023 and 1024 wide. Landscape (RWD-12): 844x390.
- RWD-04 horizontal overflow can be asserted by comparing the page's scroll width with its client width.
- Dark theme is chosen with the moon icon and persists across reloads; set it at the start of each dark case.
- RWD-06 requires a real iOS device or simulator; Chromium emulation does not reproduce focus zoom.
