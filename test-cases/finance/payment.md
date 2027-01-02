# Payment stages

Posting belongs to SSC/AP, and scheduling, release and confirmation belong to Treasury. Neither role can sign in this release, so payment is a display-only area. The seed carries records at every payment state.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Payment stages"
Spec: tests/finance/payment.spec.ts

## Cases

### PAY-01 — Payment states exist in the seed; settled records read "Purchase order released"
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement, on "My tasks".

**Steps:**
1. Open "Purchase orders".
2. Look for records at each stage: "Approved for payment", "Payment scheduled", "Payment released" and "Payment failed".
3. Open a settled (paid) record and read its status and the action offered.

**Expected:**
- The four payment states exist in the seeded data, each with its own status wording.
- There is no "Paid" status. A settled record reads "Purchase order released" for Procurement (and "Approved" for the Requester; see PAY-03).
- Procurement is offered "Renew contract" on the settled record; this is intended.
- Reviewer decision (2026-12-11): "Paid" is dropped from this case.

### PAY-02 — Procurement sees a paid record as "Purchase order released"
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Procurement. Uses a seeded record at "Paid".

**Steps:**
1. Open "Purchase orders" and open a record at "Paid".
2. Read its status.

**Expected:**
- The status reads "Purchase order released" (Procurement's wording for a settled request).

### PAY-03 — Requester sees the same paid record as "Approved"
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-03
- **Data impact:** Read-only
- **Automation:** Manual only — until a seeded paid record owned by the Requester exists (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester. A seeded paid record raised by the Requester is needed (see open questions).

**Steps:**
1. Open "My requests" and open that paid record.
2. Read its status.

**Expected:**
- The status reads "Approved" (the requester's word for a request that is granted and closed).

### PAY-04 — No payment actions for any demo role
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-04
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Seeded records at each payment state. Sign in once per role: Requester, Budget Holder, Procurement, Supplier.

**Steps:**
1. As each role, open a record at each payment state that the role can reach and look at the actions.

**Expected:**
- No payment action (post, schedule, release, confirm) is offered anywhere to any of the four roles.

### PAY-05 — Supplier portal has no payment status
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-05
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed out. Sign in as Supplier, supplier organisation AerLynx Cargo Systems.

**Steps:**
1. Read the sidebar.
2. Look through the Overview, "My purchase orders" and "My invoices" for any payment status page or column.

**Expected:**
- There is no payment status page and no payment-status column.
- The sidebar reads "Overview", "My purchase orders", "My invoices", "My profile & registration".

### PAY-06 — Paid order shows only the order's own status to the supplier
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** PAY-06
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** A seeded paid order and its supplier name (read as Procurement). Signed out.

**Steps:**
1. Sign in as Supplier with that supplier organisation.
2. Open the paid order from "My purchase orders".

**Expected:**
- The order's own status is shown.
- Nothing on the page claims to tell the supplier when they will be paid.

## Notes for automation
- Display-only area on seeded data; identify records by stage filter, not by number.
- Seeded dates move with the calendar; do not assert on them.
- Data resets on every deploy; payment states may change after a restart.
