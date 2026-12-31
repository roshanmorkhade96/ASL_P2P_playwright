# Out-of-office cover — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. Cover is role to role, not person to
person. These cases change shared behaviour for everyone acting as Budget Holder: tell other testers first and always
turn cover off afterwards.

### OOO-01 — The covering role approves a tier 3 request with no value limit (S-92)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A tier 3 request (20 "MacBook Pro 14" (M4)") raised by you as Requester is "Waiting for Approval". Signed in as Budget Holder.

**Steps:**
1. Under "Settings" click "Out of office".
2. In "Who will cover for you?" choose "Procurement".
3. Set "First day away" to today and "Last day away" to a week from today.
4. Click "Turn on out of office".
5. Sign in as Procurement, open the request from "My tasks", choose "Budgeted" and click "Approve".
6. Sign in as Budget Holder and turn out of office off.

**Expected:**
- While cover is on, Procurement can act on the Budget Holder's request with the same choices a Budget Holder has.
- The approval succeeds: there is no value limit.

### OOO-02 — Removing cover removes it for everyone in the covering role (S-93)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Cover by "Procurement" is on (set up as in OOO-01 steps 1 to 4) and a tier 3 request is "Waiting for Approval". Two separate browser windows.

**Steps:**
1. In both windows sign in as Procurement and check that the request can be approved (do not approve it).
2. In a third window sign in as Budget Holder and turn out of office off.
3. Reload both Procurement windows and open the request.

**Expected:**
- Neither Procurement window offers approval any more: cover belongs to the role, not to one person.

## Notes for automation
- Confirmed in the live app (0.1.3): "Settings" > "Out of office" opens a dialog with "Who will cover for you?" (CFO, Procurement, SSC/AP, Treasury, Receiver), "First day away", "Last day away", an optional note and "Turn on out of office".
- Not confirmed: what the covering role sees, and the control that turns cover off (cover was never turned on).
- The dialog offers "CFO" first, although the requirement says the CFO is view only and approves nothing.
