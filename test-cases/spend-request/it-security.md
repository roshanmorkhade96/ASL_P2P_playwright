# IT security and data review

Any spend request for software, cloud services, or a supplier that will access ASL systems or personal
data must be routed to IT Security for a standard security and privacy questionnaire. This trigger
applies at every tier — even the lowest. The request cannot reach final approval until an IT Security
reviewer signs off the questionnaire. If the questionnaire is incomplete or sign-off is withheld,
approval is blocked. A request that has no such trigger does not go to IT Security. This feature group
covers R7, BR6, BR7 and AC7.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R7 / BR6 / BR7 / AC7

**Note on role gap:** The IT Security reviewer role is not available in the app's four sign-in roles
(Requester, Budget Holder, Procurement, Supplier). Cases that require IT Security sign-off describe
"an IT Security reviewer" and note that the role and queue must be built before those cases can be run
end-to-end.

**Note on live app gaps (release 0.1.3):** The form has no IT security trigger, no questionnaire, and
no IT Security routing. All cases in this file are written against the requirement and are not testable
until the product is built.

## Cases

---

### ITS-01 — Software request is routed to IT Security for the questionnaire (S-26)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Submitting will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract" (or "New supplier").
2. Enter "REQ-2026-001 Software IT security routing test" as the title.
3. Set the purchase category to "IT" (or the specific category or flag that identifies a software
   purchase — confirm the exact trigger mechanism from the product when built; use <the
   software-category or software-flag name from the form>).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", a "Required by" date at least one month ahead, and a brief business reason.
5. Enter a value and contract length in the lowest tier (to prove the trigger applies at every tier).
6. Complete all required fields including the commercial case evidence.
7. Click "Submit request".
8. Sign out and sign in as an IT Security reviewer (using whatever sign-in route is available once
   the role is built). Check the IT Security queue for the questionnaire.

**Expected:**
- After submission the request appears in the IT Security queue with a security and privacy
  questionnaire to complete.
- The questionnaire is routed regardless of the tier (even the lowest tier).
- The approval route for this request includes an IT Security sign-off step.
- Submitting changes shared demo data visible to other roles.

**Notes:** Scenario: S-26 (R7 / AC7). Critical. The IT Security role does not exist in the app;
this case requires a new sign-in role and queue to be built. Not testable on release 0.1.3.

---

### ITS-02 — Cloud service request is routed to IT Security for the questionnaire (S-27)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Submitting will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Cloud service IT security routing test" as the title.
3. Mark the request as a cloud service purchase (use <the cloud-service category or flag name from
   the form> once the product is built; confirm the exact trigger mechanism).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", a "Required by" date at least one month ahead, purchase category, and a brief
   business reason.
5. Enter a value in the lowest tier.
6. Complete all required fields including the commercial case evidence.
7. Click "Submit request".
8. Check the IT Security queue for the questionnaire (requires the IT Security reviewer role to be
   available).

**Expected:**
- The cloud service request appears in the IT Security queue with the standard security and privacy
  questionnaire.
- The questionnaire is routed at the lowest tier.
- The approval route includes an IT Security sign-off step.
- Submitting changes shared demo data.

**Notes:** Scenario: S-27 (R7). Critical. The IT Security role and cloud-service trigger are not yet
present in release 0.1.3.

---

### ITS-03 — Supplier with ASL system or personal data access is routed to IT Security (S-28)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A supplier that is known to access
ASL systems or personal data is available (for example a supplier with a "data access" flag in the
supplier profile; confirm the exact flag name and trigger from the product when built). Submitting
will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Data access supplier IT security test" as the title.
3. Select a supplier that has the "accesses ASL systems" or "accesses personal data" flag set
   (use <the flag name and supplier from the implemented form>; for example "AerLynx Cargo Systems"
   if that supplier has the data-access flag, or any supplier whose profile triggers the rule).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "IT", a "Required by" date at least one month ahead, and a brief
   business reason.
5. Enter a value in the lowest tier.
6. Complete all required fields including the commercial case evidence.
7. Click "Submit request".
8. Check the IT Security queue (requires the IT Security reviewer role to be available).

**Expected:**
- The request appears in the IT Security queue with the standard security and privacy questionnaire.
- The routing is triggered by the supplier data-access flag, regardless of category or tier.
- The approval route includes an IT Security sign-off step.
- Submitting changes shared demo data.

**Notes:** Scenario: S-28 (R7). Critical. The supplier data-access flag and IT Security role are not
present in release 0.1.3. How the requester identifies the flag (a toggle or a supplier attribute) is
listed in open questions.

---

### ITS-04 — IT Security review applies at the lowest tier for a software request (S-29)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Submitting will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "One-off purchase".
2. Enter "REQ-2026-001 Low-value software IT security test" as the title.
3. Mark the purchase as software (use <the software category or flag from the form>).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", a "Required by" date at least one month ahead, and a brief business reason.
5. Enter a value that falls in the lowest tier (use <the lowest-tier ceiling from Appendix A>,
   for example a value well under any significant threshold).
6. Complete all required fields and click "Submit request".
7. Check the IT Security queue for the questionnaire.

**Expected:**
- Even at the lowest tier, the software request is routed to IT Security.
- The questionnaire appears in the IT Security queue.
- The approval route includes an IT Security sign-off step.
- Submitting changes shared demo data.

**Notes:** Scenario: S-29 (R7 / BR6). Critical. The requirement says "at every tier". This case
specifically verifies the lowest tier is not exempt. Not testable on release 0.1.3.

---

### ITS-05 — Non-IT, non-cloud, non-data-access request is not routed to IT Security (S-30)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Submitting will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "One-off purchase".
2. Enter "REQ-2026-001 Non-IT no security routing test" as the title.
3. Set the purchase category to "Facilities" (or another non-IT, non-cloud category).
4. Do not enable any software, cloud or data-access flag.
5. Select a supplier with no data-access flag (for example "Harbour Office Supplies").
6. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", a "Required by" date at least one month ahead, and a brief business reason.
7. Add at least one line item, complete all required fields, and click "Submit request".
8. Check the IT Security queue (once the role is available) and confirm the approval route.

**Expected:**
- The request does not appear in the IT Security queue.
- No IT Security step is included in the approval route for this request.
- The requisition proceeds through the normal approval route.
- Submitting changes shared demo data.

**Notes:** Scenario: S-30 (R7). Not testable on release 0.1.3.

---

### ITS-06 — Approval is blocked while the IT Security questionnaire is pending (S-31)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A software or cloud-service request has been submitted and the IT Security
questionnaire has been routed but not yet completed or signed off. Use the requisition from ITS-01
or raise a new one titled "REQ-2026-001 IT Security pending block test". Submitting changes shared
demo data.

**Steps:**
1. Sign in as Budget Holder and open "My tasks".
2. Find "REQ-2026-001 IT Security pending block test" (or the IT-Security-routed request).
3. Attempt to approve the request while the IT Security questionnaire is still pending (not signed
   off).

**Expected:**
- The "Approve" button is disabled or unavailable while the IT Security questionnaire is pending.
- A clear message explains that approval is blocked until IT Security signs off (for example "IT
  Security review is pending. Approval is not possible until sign-off is complete.").
- The request status does not change; it remains in a pending or blocked state.

**Notes:** Scenario: S-31 (R7 / BR7). Critical business flow CF3. The IT Security sign-off gate
is a hard block on approval, not a warning. The IT Security role and questionnaire feature are not
present in release 0.1.3.

---

### ITS-07 — Approval can proceed after IT Security signs off (S-32)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A software or cloud-service request has been submitted and the IT Security
questionnaire has been completed and signed off by an IT Security reviewer. Use a request where
sign-off has been given (or complete sign-off as an IT Security reviewer as part of the test setup).

**Steps:**
1. As an IT Security reviewer, open the security and privacy questionnaire for "REQ-2026-001 IT
   Security sign-off test" (raise and submit this request if it does not exist — submitting changes
   shared demo data).
2. Complete all questionnaire responses and click "Sign off" (or equivalent).
3. Sign out and sign in as Budget Holder.
4. Open "My tasks" and find the request.
5. Attempt to approve the request.

**Expected:**
- After IT Security signs off, the "Approve" button is enabled for the Budget Holder.
- The request can be approved in the normal way.
- The approval event is recorded in the history.
- Approving changes shared demo data.

**Notes:** Scenario: S-32 (R7). Critical. The IT Security role and sign-off workflow are not present
in release 0.1.3.

---

### ITS-08 — IT Security sign-off withheld keeps the request unapproved (S-33)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A software or cloud-service request has been submitted. An IT Security reviewer
is available to withhold sign-off. Use a request titled "REQ-2026-001 IT Security withheld test"
(raise and submit if needed — submitting changes shared demo data).

**Steps:**
1. As an IT Security reviewer, open the questionnaire for the submitted request.
2. Complete the questionnaire responses but select "Withhold sign-off" (or the equivalent rejection
   action) and enter a reason: "Security risk identified — QA test."
3. Sign out and sign in as Budget Holder. Open "My tasks".
4. Attempt to approve "REQ-2026-001 IT Security withheld test".

**Expected:**
- After IT Security withholds sign-off, approval is still blocked.
- The Budget Holder cannot approve the request.
- The request shows a status indicating IT Security rejection or the sign-off is pending further
  review (the exact status label to be confirmed from the product).
- The IT Security rejection reason "Security risk identified — QA test." is visible in the history.

**Notes:** Scenario: S-33 (R7). The IT Security role and questionnaire are not present in release
0.1.3. The case also covers an incomplete questionnaire (a questionnaire that is neither signed off
nor explicitly withheld), which should have the same blocking effect.

---

## Notes for automation

- The IT Security role does not exist in release 0.1.3; ITS-01 through ITS-08 cannot be automated
  end-to-end until the role, queue and questionnaire are built and a sign-in route is provided.
- The trigger mechanism (category flag, supplier flag, or a requester-set checkbox) is an open
  question; update the steps once the product team confirms how the requester identifies the trigger.
- Cases ITS-01 through ITS-04 each submit a requisition that changes shared demo data; name records
  with unique timestamps and document the shared-state impact.
- ITS-06 and ITS-07 require a requisition in a specific state (questionnaire pending vs signed off);
  set up these states in the test before asserting the approval gate behaviour.
- The exact wording of the "approval blocked" message is to be confirmed from the product and updated
  in ITS-06 when available.
