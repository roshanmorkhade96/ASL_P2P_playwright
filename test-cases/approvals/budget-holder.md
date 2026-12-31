# Budget Holder decisions — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

Every case that approves, returns or declines changes shared demo data. Use a request you raised for the case, so
that you do not consume records other testers are using. "A new tier 3 request" means: sign in as Requester, raise
20 "MacBook Pro 14" (M4)" (EUR 49,000.00) with a unique title and click "Submit request".

### APPR-01 — Approve a tier 3 request as "Budgeted" (S-25)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new tier 3 request is "Waiting for Approval"; you are signed in as Budget Holder.

**Steps:**
1. Open the request from "My tasks".
2. Before choosing a classification, check the "Approve" button.
3. Under "Budget classification" choose "Budgeted".
4. Click "Approve".

**Expected:**
- "Approve" cannot be clicked until a classification is chosen.
- After approval the request is "In Ordering" and shows the classification "Budgeted".
- It leaves the Budget Holder's pending list.

### APPR-02 — Approve an over-budget tier 4 request as "Not budgeted" (S-26)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A request of 61 "MacBook Pro 14" (M4)" (EUR 149,450.00) that you raised as Requester is "Waiting for Approval", on a cost centre whose remaining budget is smaller than the request; you are signed in as Budget Holder.

**Steps:**
1. Open the request and read the budget panel.
2. Choose "Not budgeted".
3. Click "Approve".

**Expected:**
- A warning that the request "Exceeds budget" is shown.
- The warning does not stop approval: the request moves to "In Ordering" and shows "Not budgeted".

### APPR-03 — Return a tier 3 request with a comment (S-27)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new tier 3 request is "Waiting for Approval"; you are signed in as Budget Holder.

**Steps:**
1. Open the request.
2. In "Comment" type "Please revise cost centre".
3. Click "Return for changes".
4. Sign in as Requester and open the request.

**Expected:**
- The request reads "Returned for changes" and is back with the Requester.
- The Requester sees "Budget Holder returned your requisition for changes" and the reason "Please revise cost centre".
- "Edit requisition" and "Resubmit" are offered.

### APPR-04 — Return without a comment is blocked (S-28)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new tier 3 request is "Waiting for Approval"; you are signed in as Budget Holder.

**Steps:**
1. Open the request and leave "Comment" empty.
2. Click "Return for changes".

**Expected:**
- The return is refused because a comment is required.
- The request stays "Waiting for Approval".

### APPR-05 — Decline with a comment ends the request for good (S-29)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new tier 3 request is "Waiting for Approval"; you are signed in as Budget Holder.

**Steps:**
1. Open the request.
2. Under "Budget classification" choose "Not budgeted".
3. In "Comment" type "Budget exhausted for this quarter".
4. Click "Decline".
5. Sign in as Requester and open the request.

**Expected:**
- The request reads "Cancelled".
- There is no way to edit, resubmit or reopen it.

### APPR-06 — Decline without a comment is blocked (S-30)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new tier 3 request is "Waiting for Approval"; you are signed in as Budget Holder.

**Steps:**
1. Open the request, choose "Budgeted" and leave "Comment" empty.
2. Click "Decline".

**Expected:**
- The decline is refused because a comment is required.
- The request stays "Waiting for Approval".

### APPR-07 — A returned request is edited, resubmitted and comes back to the Budget Holder (S-31)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A tier 3 request titled "Crew room consumables — Dublin" (plus your initials and time) that you raised and the Budget Holder returned; you are signed in as Requester.

**Steps:**
1. Open the request and click "Edit requisition".
2. Change "Requirement" to "Crew room consumables — Dublin — revised" (keep your unique ending).
3. Click "Save and resubmit".
4. Sign in as Budget Holder and look in "My tasks".

**Expected:**
- The request is "Waiting for Approval" with the new title.
- It is back in the Budget Holder's "My tasks".

### APPR-08 — Budget Holder is never offered approval of their own request (S-107)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Budget Holder, on "My tasks".

**Steps:**
1. Raise a requisition of 20 "MacBook Pro 14" (M4)" (EUR 49,000.00) and click "Submit request".
2. Click "My requests" and open the new request.
3. Look for "Approve", "Return for changes" and "Decline".

**Expected:**
- None of the three actions is offered.
- The request is with Procurement, not waiting for the Budget Holder.

## Notes for automation
- Confirmed in the live app (0.1.3): the panel "Budget Holder · Approve", radios "Budgeted" and "Not budgeted" (the only two), "Comment" with the hint "Required to return or decline — visible to the Requester", buttons "Approve", "Return for changes", "Decline", the "Exceeds budget" warning, the returned-request banner and buttons, and "Edit requisition" / "Save changes" / "Save and resubmit".
- "Approve" and "Decline" are disabled until a classification is chosen. "Return for changes" and, once classified, "Decline" stay clickable with an empty comment: the refusal message was not confirmed because it would have needed a live action.
- At the time of writing the IT budget was already negative, so any IT request shows "Exceeds budget". After a reset check the budget panel before running APPR-02.
