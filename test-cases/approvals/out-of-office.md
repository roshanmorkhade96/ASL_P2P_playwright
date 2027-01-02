# Out of office cover

The Budget Holder can hand approvals to another role while away. Cover is live only between the start and end dates, and the covering role acts in the Budget Holder's place without becoming them. Of the roles the Budget Holder may choose, only **Procurement** can sign in during the demo, so every case uses Procurement as the cover.

Requirement: REQ-2027-001 — requirements/REQ-01-p2p-manual-test-pack.md, section "Out of office cover"
Spec: tests/approvals/out-of-office.spec.ts

WARNING: out of office is one setting shared by everybody. While it is active it changes what every tester sees (Procurement's tasks, the Budget Holder's dialog). Every case that turns it on must turn it off again at the end, using "Out of office" as Budget Holder (turn the cover off or end it by whatever control the dialog offers). If a case fails midway, switch cover off before leaving. Run these cases one at a time, not alongside other testers. The demo data resets on every deploy.

## Cases

### OOO-01 — Out of office dialog offers a covering role and a date range
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-01
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder on "My tasks". Out of office is not active.

**Steps:**
1. Click "Out of office" in the side menu.
2. Read the dialog, then close it without saving.

**Expected:**
- A dialog opens offering a covering role and a date range (start and end dates).
- Nothing is changed by opening and closing it.

### OOO-02 — Procurement is offered as cover; Requester is not
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-02
- **Data impact:** Read-only
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder with the "Out of office" dialog open.

**Steps:**
1. Open the list of covering roles.
2. Read every role offered, then close the dialog without saving.

**Expected:**
- Procurement is among the roles offered.
- The Requester is not offered: raisers never cover approvals.

### OOO-03 — Setting cover to Procurement for a week is confirmed
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-03
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Budget Holder. Out of office is not active. This case turns cover on, which changes what every tester sees; it ends the cover at the end.

**Steps:**
1. Open "Out of office".
2. Choose Procurement as the covering role, set the start date to today and the end date to one week ahead, and save.
3. Reopen "Out of office" and read it.
4. Turn the cover off (end it) and confirm the dialog no longer shows it as active.

**Expected:**
- The save is confirmed, and the dialog shows that out of office is active (Procurement, today to a week ahead).
- After step 4 out of office is no longer active.

### OOO-04 — Procurement sees a notice and the Budget Holder's work
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-04
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000 so it is Waiting for Approval; note its number. As Budget Holder, set cover to Procurement from today to a week ahead and save. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Sign in as Procurement and open "My tasks".
2. Read the top of the page and the task list.
3. Sign in as Budget Holder, open "Out of office" and end the cover.

**Expected:**
- A notice says the Budget Holder is out of office until the end date.
- The Budget Holder's work (including the noted requisition) is in Procurement's tasks.
- After step 3 the cover is ended.

### OOO-05 — Waiting requisition appears in Procurement's list with Approve offered
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-05
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, set cover to Procurement from today to a week ahead and save. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Sign in as Procurement and open "My tasks".
2. Find the noted requisition.
3. Sign in as Budget Holder and end the cover.

**Expected:**
- The requisition, which was waiting for the Budget Holder, is in Procurement's list.
- "Approve →" is offered as its next step.

### OOO-06 — Procurement approves under cover and the record moves on
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-06
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** tests/approvals/shared-state-isolated.spec.ts
- **Approved:** roshanmorkhade96, 2026-12-15

**Starting point:** Signed in as Requester on "My requests". Out of office is not active. The case raises its own requisition, turns cover on and approves under cover. Out of office is one setting shared by everybody, so run this case alone, and end the cover in the last step even if an earlier step fails.

**Steps:**
1. Click "New purchase requisition". Enter "QA auto <HH:MM> cover approve" in "Requirement" and a "Required by" date at least a month ahead (DD-MM-YYYY). Leave the entity "ASL Airlines (Ireland) Ltd · ASLI" and the category "IT". On the line choose the catalogue item "MacBook Pro 14" (M4)" and set "Qty" to 16 (€39,200.00). Click "Submit request" and note the requisition number.
2. Click "Sign out" and sign in as "Budget Holder". Click "Out of office" in the side menu.
3. In the dialog, under "Who will cover for you?" choose "Procurement". Leave "First day away" (today) and "Last day away" (a week later) as they are. Click "Turn on out of office". The toast reads "Out of office set" with "Procurement will cover your work until <last day>." The side-menu button now reads "Out of office On".
4. Click "Sign out" and sign in as "Procurement". On "My tasks" read the notice at the top, then open the requisition (next step "Approve →").
5. In the panel "Budget Holder · Approve" choose "Budgeted" under "Budget classification" and click "Approve". The toast reads "Requisition approved" with "Approved as budgeted."
6. Read the status, "Current owner" and "History" on the record.
7. Click "Sign out" and sign in as "Budget Holder". In the banner "You're out of office until <last day>. Procurement is covering your work." click "Change or end", then click "I'm back — end out of office". The toast reads "Welcome back" with "Your work comes straight to you again." and the side-menu button reads "Out of office" without "On".

**Expected:**
- At step 4 the notice reads "You're covering for Budget Holder until <last day>. Their work is in your tasks." and the requisition is in the list.
- The approval at step 5 is accepted.
- The record moves on exactly as a Budget Holder approval would: status "In Ordering", "Current owner" Procurement (the "Procurement · Select supplier" panel is offered), the classification tag "Budgeted".
- The latest "History" entry reads "Approved", by "Procurement for Budget Holder", with the text "Budgeted. (On behalf of the Budget Holder, who is out of office.)".
- After step 7 out of office is no longer active.

### OOO-07 — History names Procurement acting on behalf of the Budget Holder
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-07
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000. As Budget Holder, set cover to Procurement from today to a week ahead. As Procurement, approve the requisition with "Budgeted". Remain signed in as Procurement. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Open the approved requisition's history.
2. Read the approval event.
3. Sign in as Budget Holder and end the cover.

**Expected:**
- The event names Procurement acting on behalf of the Budget Holder, who is out of office.

### OOO-08 — Procurement sees budget figures while covering
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-08
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Budget Holder, set cover to Procurement from today to a week ahead and save. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Sign in as Procurement and open "My tasks".
2. Look for the budget panel and figures; open a requisition waiting for approval and look for the budget classification.
3. Sign in as Budget Holder and end the cover.

**Expected:**
- Yes: Procurement sees the budget figures (available, committed, pending) the Budget Holder would see, because whoever decides needs the same figures.
- Without cover, Procurement has no budget panel (see BUD-10).

### OOO-09 — Procurement cannot approve a requisition it raised itself
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-09
- **Data impact:** Creates records, Changes shared records
- **Automation:** Manual only — the outcome of a Procurement-raised requisition over €25,000 is not defined by the pack. Reviewer decision (2026-12-11): run once by hand, record where it goes and the refusal wording here, then fix the expected result.
- **Automated in:** —
- **Approved:** —

**Starting point:** As Budget Holder, set cover to Procurement from today to a week ahead and save. This changes what every tester sees; end the cover at the end. Then sign in as Procurement.

**Steps:**
1. Raise and submit a requisition totalling about €40,000 as Procurement; note its number.
2. Look for it in "My tasks" and open it; try to approve it.
3. Sign in as Budget Holder and end the cover.

**Expected:**
- Approval is refused (or no Approve action is offered): nobody approves their own request, cover or not.

### OOO-10 — Second approval by Procurement under cover is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-10
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, set cover to Procurement from today to a week ahead. Then sign in as Procurement. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Open the requisition, choose "Budgeted" and approve it.
2. Go back (browser Back or reopen it from "Purchase requisitions") and try to approve it again.
3. Sign in as Budget Holder and end the cover.

**Expected:**
- The second attempt is refused: one approval per role per round (or the Approve action is no longer offered).

### OOO-11 — Budget Holder keeps full access during cover
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-11
- **Data impact:** Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Budget Holder, set cover to Procurement from today to a week ahead and save. This changes what every tester sees; end the cover at the end.

**Steps:**
1. Sign out and sign in again as Budget Holder.
2. Open "My tasks", the budget panel and a waiting requisition (if any); look for Approve, Return and Decline.
3. Open "Out of office" and end the cover.

**Expected:**
- Full access is retained: the same menu, tasks, budget panel and actions are available. Being covered does not lock the absent role out.

### OOO-12 — Ending the cover removes the Budget Holder's queue from Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-12
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. As Budget Holder, set cover to Procurement from today to a week ahead and save. As Procurement, confirm the requisition is on "My tasks". This changes what every tester sees.

**Steps:**
1. Sign in as Budget Holder, open "Out of office" and end the cover.
2. Sign in as Procurement and open "My tasks".

**Expected:**
- The Budget Holder's queue (the noted requisition) is no longer in Procurement's tasks.
- The out-of-office notice is gone.

### OOO-13 — Cover starting in the future changes nothing today
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-2027-001
- **Pack ID:** OOO-13
- **Data impact:** Creates records, Changes shared records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** As Requester, raise and submit a requisition totalling about €40,000; note its number. Then sign in as Budget Holder. This sets a cover setting that every tester can see; end it at the end.

**Steps:**
1. Open "Out of office", choose Procurement, set the start date to one week from today and the end date to two weeks from today, and save.
2. Sign in as Procurement and open "My tasks".
3. Sign in as Budget Holder, open "Out of office" and end the cover.

**Expected:**
- Nothing changes until the start date: Procurement sees no out-of-office notice and no extra work (the noted requisition is not in its tasks) today.

## Notes for automation
- Cover is global state: these tests must not run in parallel with each other or with tests that read Procurement's or the Budget Holder's tasks. Run them serially and always end the cover in a cleanup step (even on failure).
- The "end cover" control is not described in the pack; confirm it on the live screen. A reset (`POST /api/reset`) also clears it.
- Dates are relative to today; compute "today", "one week ahead" and "two weeks ahead" at run time.
- Requisitions above €25,000 are needed to put work in the Budget Holder's queue; capture the PR number from the screen after submitting.
- Each role needs its own sign-in (role lives in `sessionStorage`).
