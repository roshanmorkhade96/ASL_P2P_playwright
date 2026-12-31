# Supplier onboarding — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

Stages: Invited, Draft (supplier), Submitted (Procurement screens), Bank verification (SSC/AP verifies), Bank
verification (Treasury approves), Pending Procurement approval, Approved. These cases change the shared supplier
register: invite a supplier with a unique name (add your initials and the time). SSC/AP and Treasury steps use the
interactive API docs, "supplier action", with X-Role set. Seeded "Canal ColdChain" (SUP-008) starts at "Bank
verification" with no verifier; a reset puts it back (a reset wipes everyone's data, so agree it first).

### ONB-01 — Procurement invites a new supplier (S-71)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Procurement.

**Steps:**
1. Open "Suppliers" and click "Add new supplier".
2. Enter "Official company name" "NovaTech Aviation Supplies" plus your unique ending, choose a category and enter country and contact details.
3. Click "Send invite".

**Expected:**
- The supplier is listed with "Onboarding status" "Invited" and "Bank details" "Not provided".

### ONB-02 — Invited supplier completes and submits the profile (S-72)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A newly invited supplier (ONB-01); signed out.

**Steps:**
1. Sign in as Supplier choosing the new organisation.
2. Open "My profile & registration", fill in company details, documents and a four-digit bank reference, and save without submitting.
3. Check the status, then submit the profile.

**Expected:**
- After saving, the status is "Draft".
- After submitting, the status is "Submitted" and it waits for Procurement's screening.

### ONB-03 — SSC/AP verifies bank details (S-73)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Bank verification" with "Bank details checked by" "Not yet" (Procurement screening done; for example "Canal ColdChain").

**Steps:**
1. Read the supplier with X-Role "SSC/AP" and check the actions offered.
2. Send "Verify bank details" for it with X-Role "SSC/AP".
3. Read the supplier again.

**Expected:**
- "Verify bank details" is available only while no verifier is recorded.
- SSC/AP is recorded as the checker, the supplier stays at "Bank verification" for the Treasury step, and "Verify bank details" is no longer offered.

### ONB-04 — SSC/AP cannot also approve the bank details (S-74)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Bank verification" already verified by SSC/AP, not yet approved (ONB-03 steps 1 and 2).

**Steps:**
1. Send "Approve bank details" with X-Role "SSC/AP".
2. Read the supplier.

**Expected:**
- The call is refused with a 4xx error.
- "Second check by" is still "Not yet".

### ONB-05 — Treasury approves the bank details after verification (S-75)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Bank verification" already verified by SSC/AP (ONB-03 steps 1 and 2).

**Steps:**
1. Send "Approve bank details" with X-Role "Treasury".
2. Read the supplier.

**Expected:**
- "Second check by" shows Treasury.
- The status is "Pending Procurement approval".

### ONB-06 — Treasury cannot approve before SSC/AP has verified (S-76)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Bank verification" with "Bank details checked by" "Not yet" (for example "Canal ColdChain").

**Steps:**
1. Read the supplier with X-Role "Treasury" and check the actions offered.
2. Send "Approve bank details" with X-Role "Treasury".
3. Read the supplier again.

**Expected:**
- "Approve bank details" is not offered, and the call is refused with a 4xx error.
- The supplier is unchanged.

### ONB-07 — Procurement gives final approval (S-77)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Pending Procurement approval" (after ONB-05); signed in as Procurement.

**Steps:**
1. Open "Suppliers" and open the supplier.
2. Approve the supplier (complete any review the screen asks for first).

**Expected:**
- The status is "Approved" and the register shows the bank details as "Verified".

### ONB-08 — Only the last four digits of a bank account are shown (S-78)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Procurement. This case only reads data.

**Steps:**
1. Open "Suppliers" and read the "Bank details" column.
2. Open "AerLynx Cargo Systems" and read "Bank account".
3. Read the same supplier in the API docs with X-Role "SSC/AP".

**Expected:**
- The screen shows "•••• 4417" only.
- The API answer holds four digits only; no full account number appears anywhere.

### ONB-09 — SSC/AP returns a supplier with a comment (S-79)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Bank verification" with no verifier (the step SSC/AP owns).

**Steps:**
1. Send "return to supplier" for it with X-Role "SSC/AP" and the comment "Bank letter is missing".
2. Read the supplier.

**Expected:**
- The status is "Returned" and the comment is recorded in the supplier audit trail.

### ONB-10 — Procurement rejects a supplier awaiting approval (S-80)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier at "Pending Procurement approval"; signed in as Procurement.

**Steps:**
1. Open the supplier.
2. In "Comment" type "Does not meet compliance standard".
3. Click "Reject supplier".

**Expected:**
- The status is "Rejected".
- The supplier does not appear in "Select supplier" lists.

### ONB-11 — A newly approved supplier can be selected for an order (S-81)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A supplier that has just completed every stage and is "Approved" (ONB-07), and a request "In Ordering" with no supplier; signed in as Procurement.

**Steps:**
1. Open the request and open the "Select supplier" list.
2. Select the new supplier.
3. Click "Issue purchase order".

**Expected:**
- The new supplier is in the list, can be selected, and the order is issued.

## Notes for automation
- Confirmed in the live app (0.1.3): "Suppliers" page with "Add new supplier" and fields "Official company name", "Category", "Country", "Contact name", "Contact number", "Contact email", "Send invite"; columns "Onboarding status" and "Bank details"; the supplier page with "Bank details checked by", "Second check by", "Mark prices and terms as reviewed", and Procurement's "Comment", "Return to supplier", "Reject supplier" (seen at "Bank verification"); "•••• 4417".
- Not confirmed: no supplier was created or changed. The labels "Verify bank details" and "Approve bank details" come from the requirement; the API names of the supplier actions are not documented.
- ONB-03 and ONB-06 start at "Bank verification" as the requirement's stage table says; the plan's S-73 and S-76 say "Submitted".
