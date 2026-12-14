# Sign-in, roles and navigation

Sign-in has no password: on /login the tester picks a role in "Sign in as" (Requester, Budget Holder, Procurement or Supplier; Supplier also needs a supplier organisation) and clicks "Continue". Each role gets a different landing page and a different sidebar. A role that types the address of a page it does not own is sent back to its own landing page rather than shown an error. The session belongs to one browser tab. Test in Chrome at 1440px.

Requirement: REQ-01 — requirements/REQ-01-p2p-manual-test-pack.md, section "Sign-in, roles and navigation"
Spec: tests/auth/sign-in.spec.ts

## Cases

### SGN-01 — Requester lands on "My requests" with a minimal sidebar
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /login.

**Steps:**
1. Choose "Requester" in "Sign in as".
2. Click "Continue".

**Expected:**
- The page opens headed "My requests".
- The sidebar offers "My requests" and "New purchase requisition" only.
- No registers and no suppliers entry appear in the sidebar.

### SGN-02 — Budget Holder lands on "My tasks" with the approver sidebar
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /login.

**Steps:**
1. Choose "Budget Holder" in "Sign in as".
2. Click "Continue".

**Expected:**
- The page opens headed "My tasks".
- The sidebar lists: My tasks, New purchase requisition, My requests, Purchase requisitions, Out of office.

### SGN-03 — Procurement lands on "My tasks" with extra registers
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /login.

**Steps:**
1. Choose "Procurement" in "Sign in as".
2. Click "Continue".

**Expected:**
- The page opens headed "My tasks".
- The sidebar contains the Budget Holder entries plus "Purchase orders", "Contracts" and "Suppliers".

### SGN-04 — Supplier organisation is filled in already; Continue signs in
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /login.

**Steps:**
1. Choose "Supplier" in "Sign in as".
2. Read "Supplier organisation" without changing it.
3. Click "Continue".

**Expected:**
- "Supplier organisation" already has an organisation selected (in release 0.1.3, "AerLynx Cargo Systems").
- The supplier is signed in and the supplier portal "Overview" opens for that organisation.
- Reviewer decision (2026-12-11): the pack's "cannot continue without an organisation" is out of date.

### SGN-05 — Supplier lands on the supplier portal, not the internal app
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /login.

**Steps:**
1. Choose "Supplier" in "Sign in as".
2. Choose "AerLynx Cargo Systems" in "Supplier organisation".
3. Click "Continue".

**Expected:**
- The supplier portal opens (address /supplier, "Overview"), not the internal workspace.
- No internal sidebar (My tasks, Purchase requisitions and so on) appears anywhere on the page.

### SGN-06 — Requester typing /app/po is redirected to the landing page
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Type /app/po in the address bar (same site) and press Enter.

**Expected:**
- The browser ends on the Requester landing page, "My requests".
- No purchase-order register is shown and no error page appears.

### SGN-07 — Requester typing /app/suppliers is redirected to the landing page
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-07
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Type /app/suppliers in the address bar (same site) and press Enter.

**Expected:**
- The browser ends on the Requester landing page, "My requests".
- No suppliers register and no error page appear.

### SGN-08 — Budget Holder can open /app/pr
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** SGN-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks".

**Steps:**
1. Type /app/pr in the address bar (same site) and press Enter.

**Expected:**
- The "Purchase requisitions" register opens. This role owns that page, so there is no redirect.

### SGN-09 — Session survives a page reload
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks".

**Steps:**
1. Press F5 to reload the page.

**Expected:**
- The same page ("My tasks") reloads.
- The user is not returned to /login.

### SGN-10 — A second browser tab asks for sign-in
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** SGN-10
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester in the first browser tab.

**Steps:**
1. Open a second browser tab and go to the same site (the app address, for example the workspace page).

**Expected:**
- The new tab asks the user to sign in (the login page). A session belongs to one tab.
- The first tab is still signed in.

### SGN-11 — Sign out returns to /login and Back does not reopen the workspace
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-11
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click the sign-out icon at the top right.
2. Press the browser Back button.

**Expected:**
- After step 1 the login page (/login) opens.
- After step 2 the workspace is not reopened; the user stays on or is returned to /login.

### SGN-12 — Theme choice survives a reload and stays legible
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-01
- **Pack ID:** SGN-12
- **Data impact:** Read-only
- **Automation:** Manual only — "text stays legible in both themes" is a judgement by eye; the persistence half can be automated separately if wanted
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click the moon icon to switch the theme.
2. Reload the page.
3. Visit "My requests" and "New purchase requisition" in this theme, then switch back to the original theme and visit the same pages.

**Expected:**
- After the reload the chosen theme is still applied.
- Text stays legible in both themes on every page visited.

### SGN-13 — Supplier typing /app/workspace is sent back to the supplier portal
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** SGN-13
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier, supplier organisation "AerLynx Cargo Systems", on the portal "Overview".

**Steps:**
1. Type /app/workspace in the address bar (same site) and press Enter.

**Expected:**
- The browser ends on the supplier portal ("Overview" at /supplier).
- The internal workspace is not shown and no error page appears.

## Notes for automation

- The signed-in role is held in sessionStorage, so a new tab or new browser context starts signed out (SGN-10). Direct navigation with `page.goto` to a protected address after sign-in keeps the session within the same tab.
- For SGN-04, check that the URL stays on /login; the exact wording of the "supplier first" prompt was not given in the pack, so confirm it in the live app before asserting text.
- SGN-12: the theme is likely stored in localStorage or a cookie; assert on the toggled state after reload, not on colours.
- All cases are read-only; no shared records are created.
