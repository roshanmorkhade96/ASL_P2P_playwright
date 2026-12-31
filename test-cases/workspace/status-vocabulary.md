# Status words per role — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. The same record legitimately reads
differently to different roles. These cases only read data.

### VOC-01 — Finished order reads "Approved" to the Requester and "Purchase order released" to Procurement (S-82)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record at the end of the line, for example seeded PR-2026-1087 "IT service desk — Q3".

**Steps:**
1. Sign in as Requester, open the record (search for its number) and read the status.
2. Sign in as Procurement, open the same record and read the status.

**Expected:**
- The Requester reads "Approved" and never "Approved for payment" or "Paid".
- Procurement reads "Purchase order released", not "Paid".

### VOC-02 — "Processed" for the Requester, full status for SSC/AP (S-83)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record ordered and further along but not finished, for example seeded PR-2026-1054 "Cold chain containers" (goods received).

**Steps:**
1. Sign in as Requester, open the record and read the status.
2. In the API docs read the same record with X-Role "SSC/AP".

**Expected:**
- The Requester reads "Processed".
- SSC/AP sees the full word for the stage, such as "Goods received" or "Invoice received".

## Notes for automation
- Confirmed in the live app (0.1.3): PR-2026-1087 reads "Approved" for Requester and "Purchase order released" for Procurement. PR-2026-1054 reads "Goods received" in the supplier portal; its Requester and SSC/AP wording were not checked.
- Other testers can move these records; pick another record at the same stage if so.
