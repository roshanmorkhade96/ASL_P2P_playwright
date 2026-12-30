# Approval and ordering gate

Nothing can be ordered or signed before the spend request is fully approved. A purchase order cannot
be raised from a request that is in Draft, Submitted, Pending IT Security, or any other pre-approval
state. The signing action is also unavailable before approval. Once approved, ordering and signing
are permitted. This feature group covers R8, BR8 and AC8. It also covers edge cases: retrospective
requests subject to the same gates, re-evaluation of tier and evidence on edit, and anti-splitting.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R8 / BR8 / AC8

**Note on live app gaps (release 0.1.3):** The existing app already implements a 7-step flow
(Requisition, Approval, Sourcing, PO, Goods receipt, Invoice, Payment); low-value requests are
auto-approved and proceed to PO without manual approval. The cases below are written against the
requirement's gate rules, which are broader (covering signing, all pre-approval states, and all
value levels). Cases S-37, S-38 and S-39 are edge cases that depend partly on the form features
not yet built.

## Cases

---

### OGT-01 — No purchase order can be raised from a Draft request (S-34)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A requisition in Draft status exists
(for example "Crew room consumables — Dublin" PR-2026-1088 or any existing Draft). Read-only;
no changes are made to the requisition.

**Steps:**
1. Open a requisition with status "Draft" (do not submit it).
2. Look for any "Create PO", "Raise order" or equivalent purchasing action on the page.
3. Check the action panel and all available buttons for the Requester.

**Expected:**
- There is no "Create PO", "Raise order" or equivalent ordering action available on a Draft
  requisition.
- The only actions available are "Edit requisition" and "Submit request".
- Ordering from a Draft is not possible.

**Notes:** Scenario: S-34 (R8 / BR8). Critical business flow CF4. The existing app shows the 7-step
flow beginning with Requisition; a Draft has not passed the Approval step, so no PO can be raised.
This case is read-only and does not change shared demo data.

---

### OGT-02 — No purchase order can be raised from a Submitted (pending approval) request (S-34)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A requisition with status "Waiting for
Approval" (over €25,000) exists in the shared demo data, or the tester has previously submitted one.
Read-only on the approval status; no approval is performed in this case.

**Steps:**
1. Open a requisition with status "Waiting for Approval" (look in "In progress" on "My requests").
2. Look for any "Create PO", "Raise order" or equivalent ordering action on the page.
3. Check all available buttons and actions for the Requester and also as Budget Holder (sign in as
   Budget Holder and open the same requisition without approving it; look for ordering controls).

**Expected:**
- No ordering action is available on a request that is "Waiting for Approval".
- The Budget Holder sees "Approve", "Return for changes" and "Decline" but no ordering controls.
- The Requester sees the status and progress flow but no ordering action.

**Notes:** Scenario: S-34 (R8 / BR8). Critical business flow CF4. This case is read-only but requires
a "Waiting for Approval" requisition to exist; if none exists, raise and submit one first (submitting
changes shared demo data).

---

### OGT-03 — The signing action is unavailable before approval (S-35)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A requisition in Draft or "Waiting for
Approval" status exists.

**Steps:**
1. Open a requisition that is not yet fully approved (Draft or "Waiting for Approval").
2. Look for any "Sign contract", "Sign", "Authorise signing" or equivalent signing action on the
   page, for all roles that can see the record (Requester, Budget Holder, Procurement).

**Expected:**
- No signing action is available on any unapproved requisition.
- The signing action is completely absent from the UI until the request is approved.

**Notes:** Scenario: S-35 (R8). Critical. The requirement distinguishes ordering from signing ("cannot
be ordered or signed"); both are blocked. The signing concept (whether it refers to a contract signature
within the system or an external process) is listed in open questions. If signing is an external-only
process, the app may enforce it via policy rather than a UI block; note that outcome here if found.
This case is read-only and does not change shared demo data.

---

### OGT-04 — Ordering is permitted once the request is fully approved (S-36)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A requisition has been fully approved (all approval steps completed, including IT
Security sign-off if applicable). Use an existing approved requisition from the shared demo data, or
raise, submit and approve one titled "REQ-2026-001 Approved ordering test" — submitting and approving
changes shared demo data visible to all roles.

**Steps:**
1. Sign in as Procurement and open the approved requisition in "Purchase requisitions" or "My tasks".
2. Look for the ordering or PO-creation action on the record.
3. Read the available actions.

**Expected:**
- Once the request is fully approved, an ordering action (for example "Create PO" or "Raise order")
  is available to Procurement.
- The 7-step flow shows the request at or past the "Approval" step and moving into "Sourcing" or "PO".
- The ordering action was not available before approval (confirmed by OGT-01 and OGT-02).

**Notes:** Scenario: S-36 (R8 / AC8). Critical business flow CF4. This case confirms the positive
path: once approved, the gate is lifted and ordering proceeds. The case completes the gate pair
(blocked before approval, allowed after). Approving or ordering changes shared demo data.

---

### OGT-05 — Retrospective request is subject to the same approval gates (S-37)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A retrospective (already purchased)
requisition is to be submitted — submitting changes shared demo data.

**Steps:**
1. Click "New purchase requisition" and set "Requisition type" to "Retrospective (already purchased)".
2. Enter "REQ-2026-001 Retrospective gate test" as the title.
3. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a brief business reason in "Business reason", and
   attach a placeholder invoice using "Attach invoice".
4. Add at least one line item with a value above the auto-approval threshold (€25,000; for example
   choose a catalogue item and set a large quantity so the total exceeds €25,000).
5. Click "Submit request".
6. After submission, as Requester open the submitted requisition and look for any "Create PO" or
   ordering action.
7. Sign in as Budget Holder, open the requisition in "My tasks" and check for any ordering or
   signing action before approving.

**Expected:**
- The retrospective requisition is subject to the same approval gate as a standard request.
- No ordering or signing action is available before the Budget Holder approves.
- The app routes the retrospective request through Procurement (as confirmed by the existing RQN-23
  behaviour) or through the standard approval flow — record which route is taken.
- Submitting and observing changes shared demo data.

**Notes:** Scenario: S-37 (R1, R8). The requirement says "any intention to spend"; retrospective
requests are covered. The existing app routes retrospective requests under €5,000 to Procurement
(RQN-23); the case tests a higher-value retrospective to verify the approval gate applies. If the
expected result differs from the requirement (gate applies), note it as an open question.

---

### OGT-06 — Editing a returned request re-evaluates tier, budget flag and evidence bar (S-38)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A requisition has been returned for changes by the approver. The requisition
"Station signage refresh — Brussels" (PR-2026-1068) or "Warehouse racking extension" (PR-2026-1047)
is in "Returned for changes" status in the shared demo data and can be used (read-only examination
only; do not resubmit unless noted). Alternatively, raise and submit a requisition, then as Budget
Holder return it for changes — that changes shared demo data.

**Steps:**
1. Sign in as Requester and open a requisition with status "Returned for changes" (for example
   "Warehouse racking extension" PR-2026-1047 or "Station signage refresh — Brussels" PR-2026-1068).
2. Click "Edit requisition".
3. Change the total commitment value to a higher amount that would cross a tier boundary (use
   <the tier-boundary value from Appendix A>).
4. Save the changes (do not resubmit yet).
5. Read the tier shown, the budget flag status, and the evidence bar requirement.

**Expected:**
- After increasing the value, the tier is recalculated and shows the new (higher) tier.
- If the new total exceeds the cost centre budget, the unbudgeted flag appears.
- The evidence bar requirement shown is updated to reflect the new tier.
- All three — tier, budget flag and evidence bar — are recalculated when the value changes on edit.

**Notes:** Scenario: S-38 (R2, R3, R6). Whether the tier is recalculated on edit after submission
is listed in Missing information. The case is written assuming it is, as this follows from the
requirement's rules. Not testable on release 0.1.3 (tier, budget flag and evidence bar not present).
Editing a returned requisition and saving changes shared demo data.

---

### OGT-07 — Splitting one need into several requests just under a threshold is detected (S-39)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Submitting multiple requests will change
shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Anti-splitting test 1 of 3" as the title.
3. Enter a value just below <the tier-N threshold from Appendix A> (for example €24,500 if the
   threshold is €25,000). Supplier: "AerLynx Cargo Systems". Purchase category: "Facilities".
4. Click "Save draft". Repeat steps 1–4 two more times with titles "REQ-2026-001 Anti-splitting
   test 2 of 3" and "REQ-2026-001 Anti-splitting test 3 of 3", same supplier and category, same
   value.
5. Attempt to submit all three requests. Read any warnings or blocks shown.
6. Sign in as Procurement and check for any anti-splitting alert or flag on the register.

**Expected:**
- One of the following outcomes (the requirement says "documented behaviour or gap"):
  a) The system detects that multiple requests from the same supplier and category with similar
     values have been raised in a short period and displays an anti-splitting warning or block.
  b) No detection occurs; each request is processed independently. In this case, record the behaviour
     as a gap for the product team to address and do not raise a defect until the behaviour is defined.
- The case outcome must be recorded as either "anti-splitting detected" or "gap confirmed" after
  running.

**Notes:** Scenario: S-39 (R3). The requirement states "This stops large commitments being split or
annualised to avoid approval." Whether the system enforces this via detection logic is undefined.
The case documents both acceptable outcomes. Saving drafts changes shared demo data. Not testable
on release 0.1.3 beyond the basic save.

---

## Notes for automation

- OGT-01 is read-only and can be automated against existing shared demo data once the UI is built;
  it does not change state.
- OGT-02 requires a "Waiting for Approval" requisition to exist; create one in test setup if none
  is present (creates shared state — isolate or clean up after the run).
- OGT-04 requires a fully approved requisition; this involves the full approval chain including IT
  Security sign-off (if applicable); manage this in test setup.
- OGT-05 uses the existing "Retrospective" requisition type already present in release 0.1.3; the
  ordering-gate assertion can be partially automated now, but the full gate (including tier and
  evidence checks) cannot be verified until the full feature set is built.
- OGT-07 is intentionally written with a conditional expected result; keep it manual until the
  anti-splitting detection behaviour is confirmed by the product team.
- Shared demo data: OGT-05 and OGT-07 submit requisitions and must be tagged as "changes shared state".
  OGT-06 edits a returned requisition; use a requisition raised specifically for this test where
  possible, rather than the seeded data records.
