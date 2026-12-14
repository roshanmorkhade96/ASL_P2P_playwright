# Return, resubmit and decline

An approver has three answers: approve, return for changes, or decline. Both return and decline demand a comment, because the requester has to be told why. A returned requisition becomes editable again and belongs to the person who raised it. A declined one is shown as **Cancelled** and is the end of the road: there is no reopen and no clone (known behaviour, do not raise).

Requirement: REQ-01 — requirements/REQ-01-p2p-manual-test-pack.md, section "Return, resubmit and decline"
Spec: tests/approvals/return-decline.spec.ts

Every case here creates requisitions and changes their status for everyone; the demo data is shared and resets on every deploy. Only requisitions over €25,000 reach the Budget Holder, so each case raises one of about €40,000 first. Status wording: Draft, Waiting for Approval, In Ordering, Processed, Cancelled (never "Declined").

## Cases

### RET-01 — Return is refused without a comment
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. Then sign in as Budget Holder.

**Steps:**
1. Open the requisition from "My tasks".
2. Leave the comment empty and press Return.

**Expected:**
- Refused with "Add a comment before returning the request."
- The requisition stays Waiting for Approval.

### RET-02 — Return with a comment sends it back for changes
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-02
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder. The case returns it, which changes what everyone sees.

**Steps:**
1. Open the requisition, type the comment "Please reduce the quantity" and press Return.
2. Go back to "My tasks".

**Expected:**
- The status becomes Returned for changes.
- The requisition leaves the Budget Holder's task list.

### RET-03 — Requester sees the returned request, Resubmit and the comment
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-03
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, return it with the comment "Please reduce the quantity". Then sign in as Requester (the same role that raised it).

**Steps:**
1. Open "My requests" and find the requisition.
2. Open it and read the record and its history.

**Expected:**
- The requisition is on the Requester's list with "Resubmit" offered.
- The Budget Holder's comment "Please reduce the quantity" is readable in the record.

### RET-04 — Only the person who raised it can act on a returned record
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** RET-04
- **Data impact:** Creates records, Changes shared records
- **Automation:** Manual only — only one Requester can sign in, so Procurement and Budget Holder stand in as the "other roles" (reviewer, 2026-12-11)
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, return it with a comment.

**Steps:**
1. Still as Budget Holder, open the returned requisition and look for any action.
2. Sign in as Procurement, open "Purchase requisitions" and look for the returned requisition.
3. If it is listed or reachable, open it and look for any action.

**Expected:**
- No action is offered; only the person who raised it can change it.
- Returned requests are not listed in Procurement's register (see VIS-03 in the pack).

### RET-05 — Editing a returned request below €25,000 recalculates the tier and auto-approves
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-05
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition in EUR totalling about €40,000; note its number. As Budget Holder, return it with the comment "Please reduce the quantity". Then sign in as Requester.

**Steps:**
1. Open the returned requisition from "My requests" and change a line quantity so the total drops below €25,000 (for example to about €20,000).
2. Press Resubmit.

**Expected:**
- The tier is recalculated on the new total: the request is auto-approved (purchase order issued, status Processed with a PO number).
- It does not go back to the Budget Holder.

### RET-06 — Resubmitting a returned request unchanged goes back to the Budget Holder
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-06
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, return it with a comment. Then sign in as Requester.

**Steps:**
1. Open the returned requisition, change nothing and press Resubmit.
2. Sign in as Budget Holder and open "My tasks".

**Expected:**
- The status is Waiting for Approval again.
- It appears in the Budget Holder's queue as a fresh item under "Pending your action".

### RET-07 — A returned-then-resubmitted request can be approved
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-07
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000. As Budget Holder, return it with a comment. As Requester, resubmit it unchanged. Then sign in as Budget Holder. The case approves it, which changes what every tester sees.

**Steps:**
1. Open the requisition from "My tasks", choose "Budgeted" and press Approve.

**Expected:**
- Approval is allowed; it is not refused as a repeat approval. The earlier return does not count as an approval already given.
- The status moves to In Ordering.

### RET-08 — History lists the return and the resubmit in order
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** RET-08
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, return it with the comment "Please reduce the quantity". As Requester, resubmit it. Remain signed in as Requester.

**Steps:**
1. Open the record's history.
2. Read the entries after the original submission.

**Expected:**
- Both the return and the resubmit are listed, in that order.
- Each shows its comment, the actor role and a timestamp.

### RET-09 — Decline is refused without a comment
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-09
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder.

**Steps:**
1. Open the requisition.
2. Choose a classification ("Not budgeted"), leave the comment empty and press Decline.

**Expected:**
- Refused with "Add a comment before declining the request."
- The status stays Waiting for Approval.

### RET-10 — Decline is not possible without a budget classification
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-10
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder.

**Steps:**
1. Open the requisition.
2. Type the comment "Not needed this year", leave the classification empty and look at the Decline button.

**Expected:**
- Decline stays disabled until a classification is chosen.
- The status stays Waiting for Approval.
- Reviewer decision (2026-12-11): the app disables the button rather than showing "Select whether this requisition is budgeted or not budgeted."

### RET-11 — Decline with comment and classification shows Cancelled everywhere
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-11
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder. The case declines it, which changes what every tester sees.

**Steps:**
1. Open the requisition, choose "Not budgeted", type the comment "Not needed this year" and press Decline.
2. Read the status on the record, on "Purchase requisitions", and then as Requester on "My requests".

**Expected:**
- The status reads Cancelled on every screen, never "Declined".
- Known defect (reviewer, 2026-12-11): in release 0.1.3 the status chip reads "Cancelled", but the Requester's "Next step" column and the history event say "Declined". The case stays as written and fails until the app is fixed.

### RET-12 — Cancelled record is readable by all three internal roles and editable by none
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** RET-12
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, decline it with "Not budgeted" and the comment "Not needed this year". Then open it in turn as Requester, Budget Holder and Procurement.

**Steps:**
1. As Requester, open the cancelled requisition from "My requests".
2. Sign in as Budget Holder and open it from "Purchase requisitions".
3. Sign in as Procurement and open it from "Purchase requisitions".

**Expected:**
- All three can read the record.
- No role can edit it and no action button (reopen, clone, resubmit, approve) is offered to any role.

### RET-13 — Cancelled record is listed in Procurement's register
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** RET-13
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, decline it. Then sign in as Procurement.

**Steps:**
1. Open "Purchase requisitions" and look for the noted requisition number.

**Expected:**
- It is listed with status Cancelled. Procurement sees what was declined as well as what was approved.

## Notes for automation
- Every case needs a fresh requisition above €25,000; build it through the UI as Requester, then switch role (role lives in `sessionStorage`, one sign-in per role).
- Capture the PR number from the screen after submitting; it changes every run.
- Resubmit price changes (RET-05) depend on catalogue prices; read the total on screen and reduce quantity until it is under €25,000.
- RET-04 cannot be run as written; see open questions in the change summary.
