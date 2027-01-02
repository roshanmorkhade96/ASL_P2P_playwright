# Supplier portal and registration

The portal is a separate site at /supplier, with its own four-item sidebar and no internal navigation. A supplier who has not finished onboarding is prompted to complete it, and cannot be awarded work until bank verification is done. Onboarding runs: invitation and profile, submitted for screening, bank verification under dual control, Procurement approval, supplier approved.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Supplier portal and registration"
Spec: tests/supplier/portal.spec.ts

## Cases

### SUP-01 — Portal sidebar has four items
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on the login page.

**Steps:**
1. Choose "Supplier" in "Sign in as", choose supplier organisation AerLynx Cargo Systems and click "Continue".
2. Read the sidebar.

**Expected:**
- The sidebar shows "Overview", "My purchase orders", "My invoices" and "My profile & registration", and nothing else.

### SUP-02 — Old payments link falls back to Overview
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier, AerLynx Cargo Systems, on the portal.

**Steps:**
1. In the same tab, change the address to /supplier?view=payments.

**Expected:**
- The portal falls back to the Overview. No empty titled page opens.

### SUP-03 — "My purchase orders" status column is headed "Status"
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-03
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier, AerLynx Cargo Systems.

**Steps:**
1. Open "My purchase orders" and read the column headings.

**Expected:**
- The status column is headed "Status", not "Payment status".

### SUP-04 — Overview shows only the supplier's own work
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier, AerLynx Cargo Systems, on the Overview.

**Steps:**
1. Read the Overview: orders and what is waiting on the supplier.
2. Compare with "My purchase orders" and, as Procurement, with the Purchase orders register filtered to this supplier.

**Expected:**
- The Overview shows the supplier's own orders and what is waiting on them.
- Nothing belonging to another supplier appears.

### SUP-05 — Incomplete onboarding prompt
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out.

**Steps:**
1. Sign in as Supplier with supplier organisation "SkyBridge ULD Services" (seeded, onboarding incomplete).

**Expected:**
- A prompt shows the onboarding stage ("Invited") and how many items are outstanding (for example "14 of 19 items still need your attention").
- The prompt has a route into the profile ("Finish registering →").
- Reviewer decision (2026-12-11): SkyBridge ULD Services is the test supplier. Canal ColdChain shows "ASL is checking your profile" instead.

### SUP-06 — Profile page for an incomplete supplier
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier for a supplier organisation with incomplete onboarding (as SUP-05).

**Steps:**
1. Open "My profile & registration".

**Expected:**
- The onboarding steps are listed with the current one marked.
- The editable fields are open.

### SUP-07 — An incomplete supplier is not offered for award
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, with an "In Ordering" requisition open (create one: Requester submits about €40,000, Budget Holder approves).

**Steps:**
1. Open the "Select supplier" list.
2. Look for "SkyBridge ULD Services" (onboarding incomplete).

**Expected:**
- SkyBridge ULD Services is not offered. A supplier can be awarded only once onboarding and bank verification are complete.
- Reviewer decision (2026-12-11): unverified suppliers are not offered, so the refusal "The chosen supplier must complete onboarding and bank verification first." is not reached from the screen.

### SUP-08 — Registration form fields
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-08
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out. Open /register.

**Steps:**
1. Read the registration form.

**Expected:**
- It asks for the official company name, what you supply, country of registration, contact name and contact email.

### SUP-09 — Registration with a missing field is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-09
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /register.

**Steps:**
1. Fill every field except "contact email" (leave it empty) and submit.
2. Repeat, leaving a different single field empty each time (company name, what you supply, country, contact name).

**Expected:**
- Each submission is refused, naming the missing field. The exact messages are not given in the pack; record them (see open questions).
- No supplier is created.

### SUP-10 — Complete registration creates an invited supplier
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-10
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out, on /register.

**Steps:**
1. Enter a company name unique to this run (for example "Test Supplier" plus the date and time), what you supply, a country, a contact name and a contact email, and submit.

**Expected:**
- The registration is accepted.
- The supplier appears as invited, not yet approved.

### SUP-11 — Suppliers register lists the new registration, with no risk rating
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-11
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Register a new supplier as in SUP-10 and note its name. Then sign in as Procurement.

**Steps:**
1. Open "Suppliers" in the side menu.
2. Find the new registration.

**Expected:**
- The new registration is listed with its onboarding stage.
- No risk rating appears anywhere in the register or the supplier file.

### SUP-12 — Supplier file opens as a full page
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-12
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, on the Suppliers register.

**Steps:**
1. Open a supplier (for example AerLynx Cargo Systems).

**Expected:**
- It opens as a full page, not a side panel.
- Nothing in the app opens in a drawer.

### SUP-13 — Supplier cannot reach another supplier's order by URL
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** SUP-13
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. Submit a requisition of about €3,000 and note the PO number and supplier. Then sign in as a different supplier.

**Steps:**
1. As the other supplier, open one of their own orders and note the address.
2. Edit the address to point to the first supplier's order (replace the order identifier).

**Expected:**
- Access is refused or the order is not found; its content is not shown.
- Supplier actions are limited to the supplier's own issued purchase orders.

## Notes for automation
- Supplier sign-in needs a "Supplier organisation"; default AerLynx Cargo Systems.
- Supplier registration creates a record visible to everyone, so use unique company names per run; records disappear on a data reset.
- The session lives in the tab (sessionStorage); navigate within the same page for URL checks.
- Cases needing an incomplete-onboarding supplier (SUP-05..07) depend on seed data or the SUP-10 registration; confirm what exists.
