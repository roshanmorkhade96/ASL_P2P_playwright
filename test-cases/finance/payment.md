# Posting and payment (SSC/AP and Treasury, API only) — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. Use the interactive API docs
(https://api-p2p.dnt.publicvm.com/docs) and set X-Role for each step. These cases move money records in the shared
demo data. After a reset, seeded records exist at every stage; otherwise prepare a matched invoice as in
`finance/invoice-match.md` case MATCH-01.

### PMT-01 — SSC/AP posts an approved invoice to the ledger (S-65)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Approved for payment" that has not been posted.

**Steps:**
1. Send "post" with X-Role "SSC/AP".
2. Read the record.

**Expected:**
- The action succeeds, a locally generated ledger reference is recorded and the history shows "Post to ledger" by SSC/AP.

### PMT-02 — Treasury schedules payment (S-66)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A posted record with no payment scheduled.

**Steps:**
1. Send "schedule" with X-Role "Treasury".
2. Read the record.

**Expected:**
- The status is "Payment scheduled" and the history shows "Schedule payment" by Treasury.

### PMT-03 — Treasury releases a scheduled payment (S-67)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Payment scheduled".

**Steps:**
1. Send "release" with X-Role "Treasury".
2. Read the record.

**Expected:**
- The status is "Payment released" and the history shows "Release payment" by Treasury.

### PMT-04 — Treasury confirms a released payment (S-68)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Payment released".

**Steps:**
1. Send "pay" (confirm payment) with X-Role "Treasury".
2. Read the record with X-Role "SSC/AP".

**Expected:**
- The status is "Paid" and the history shows "Confirm payment" by Treasury.

### PMT-05 — The role that posts cannot schedule the payment (S-69)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Approved for payment" that has not been posted.

**Steps:**
1. Send "post" with X-Role "SSC/AP".
2. Send "schedule" for the same record with X-Role "SSC/AP".
3. Read the record.

**Expected:**
- Posting succeeds; scheduling is refused with a 4xx error.
- No payment is scheduled.

### PMT-06 — A failed payment can be retried and then succeeds (S-70)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Payment released".

**Steps:**
1. Send "fail" (record payment failure) with X-Role "Treasury" and read the record.
2. Send "retry" with X-Role "Treasury".
3. Complete whatever steps the record then offers (release, confirm) as Treasury.

**Expected:**
- After step 1 the status is "Payment failed".
- The retry is accepted and the payment ends as "Paid".

## Notes for automation
- Confirmed by reading a seeded paid record and the reference data: action labels "Post to ledger", "Schedule payment", "Release payment", "Confirm payment", "Record payment failure", "Retry payment" and statuses "Approved for payment", "Payment scheduled", "Payment released", "Paid", "Payment failed".
- Not confirmed: no payment action was sent. The requirement does not say what causes a failure, how many retries are allowed or which stage a retry returns to.
