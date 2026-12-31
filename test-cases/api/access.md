# API access and refusals — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. Use the interactive API docs
(https://api-p2p.dnt.publicvm.com/docs). The X-Role header picks the role.

### API-01 — Listing records returns only what the role may see (S-94)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The API docs. Read only.

**Steps:**
1. List records with X-Role "Requester".
2. List records with X-Role "CFO".

**Expected:**
- Both calls succeed.
- The Requester's answer holds only records the Requester is allowed to see, in the Requester's status words; it holds no more than the CFO's answer.

### API-02 — A valid action by the right role succeeds (S-95)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A tier 3 request you raised is "Waiting for Approval". This case changes shared data.

**Steps:**
1. Send the "return" action for it with X-Role "Budget Holder" and a comment.
2. Read the record.

**Expected:**
- HTTP 200 and the record reads "Returned for changes".

### API-03 — A role acting on a stage it does not own is refused (S-96)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A tier 3 request you raised is "Waiting for Approval". If a call wrongly succeeds, shared data changes.

**Steps:**
1. Send "approve" with X-Role "Procurement" (cover must be off).
2. Send "issuePO" with X-Role "Budget Holder".
3. Send "approve" with X-Role "CFO".
4. Read the record.

**Expected:**
- Each call is refused with a 4xx error.
- The record is still "Waiting for Approval".

### API-04 — Reset restores the seeded data (S-97)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Every other tester has agreed: this wipes all data for everyone.

**Steps:**
1. Raise a requisition with a unique title as Requester.
2. Call reset.
3. List records and suppliers.

**Expected:**
- Reset succeeds.
- Your requisition is gone and the seeded world is back: 58 requisitions and 13 suppliers.

### API-05 — A Requester cannot approve a requisition through the API (S-108)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A tier 3 request you raised is "Waiting for Approval". If the call wrongly succeeds, shared data changes.

**Steps:**
1. Send "approve" for it with X-Role "Requester", with the classification "Budgeted".
2. Read the record.

**Expected:**
- The call is refused with a 4xx error.
- The record is still "Waiting for Approval".

## Notes for automation
- Confirmed by reading the API: X-Role defaults to "CFO" when it is left out on reading calls; action names come from `/api/meta`; record edit is a separate PUT operation.
- Not confirmed: no action or reset was sent. A login stub means any client can claim any role; that is a documented limit.
