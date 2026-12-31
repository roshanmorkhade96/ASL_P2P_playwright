# Sign-in and session — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. There are no passwords: picking a
role on the login page (https://p2p.dnt.publicvm.com/login) signs you in. None of these cases changes shared data.

### AUTH-01 — Requester lands on "My requests" (S-01)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. In "Sign in as", choose "Requester — Cargo Operations Lead".
2. Click "Continue".

**Expected:**
- The workspace opens with the heading "My requests".
- The top bar shows the role "Requester".

### AUTH-02 — Budget Holder lands on "My tasks" (S-02)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. In "Sign in as", choose "Budget Holder — Belgium Station Director".
2. Click "Continue".

**Expected:**
- The workspace opens with the heading "My tasks".
- The top bar shows the role "Budget Holder".

### AUTH-03 — Procurement lands on "My tasks" (S-03)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. In "Sign in as", choose "Procurement — Strategic Sourcing Manager".
2. Click "Continue".

**Expected:**
- The workspace opens with the heading "My tasks".
- The top bar shows the role "Procurement".

### AUTH-04 — Supplier signs in for an organisation and lands on the supplier portal (S-04)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. In "Sign in as", choose "Supplier — Supplier Account Manager".
2. In "Supplier organisation", choose "AerLynx Cargo Systems".
3. Click "Continue".

**Expected:**
- The supplier portal opens with the heading "Overview".
- The side menu names "AerLynx Cargo Systems" and offers "Overview", "My purchase orders", "My invoices" and "My profile & registration".

### AUTH-05 — Supplier cannot continue without a supplier organisation (S-05)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. In "Sign in as", choose "Supplier — Supplier Account Manager".
2. Open "Supplier organisation" and look for an empty or "none" choice.
3. If there is one, select it and click "Continue".

**Expected:**
- A "Supplier organisation" list is shown and there is no way to reach the portal without an organisation: either no empty choice exists (one organisation is always preselected), or "Continue" is refused.

### AUTH-06 — Closing the tab ends the session (S-06)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, on the login page.

**Steps:**
1. Sign in as "Requester" and note the address of the "My requests" page.
2. Close the browser tab.
3. Open a new tab and go to the address noted in step 1.

**Expected:**
- The Requester is not still signed in: a role has to be picked again on the login page before the workspace can be used.

### AUTH-07 — Two tabs can hold different roles without mixing (S-07)
- **Status:** Automated
- **Approved:** Roshan Morkhade, 2026-12-31
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** tests/auth/sign-in.spec.ts

**Starting point:** Signed out, with two empty browser tabs.

**Steps:**
1. In tab 1, open the login page and sign in as "Requester".
2. In tab 2, open the login page and sign in as "Budget Holder".
3. Return to tab 1 and click "My requests".
4. Return to tab 2 and click "My tasks".

**Expected:**
- Tab 1 still shows the role "Requester" and the heading "My requests".
- Tab 2 still shows the role "Budget Holder" and the heading "My tasks".

## Notes for automation
- Confirmed in the live app (0.1.3): login labels, the three internal landing headings, the supplier portal menu, and that "Supplier organisation" preselects "AerLynx Cargo Systems" with no empty option.
- Not confirmed: AUTH-06 and AUTH-07. The requirement says nothing about session storage; these follow the approved plan. A page reload in the same tab keeps the session.
