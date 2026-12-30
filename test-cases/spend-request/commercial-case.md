# Commercial case

Every spend request must include a commercial case: evidence that price and terms were negotiated,
not simply accepted from the supplier. The minimum evidence required rises with the tier (evidence
bar defined in Appendix A.5). A request that does not meet its tier's evidence bar cannot be
submitted. From Tier 3 upward, Procurement must validate the commercial case; validation failure
returns or blocks the request. This feature group covers R6, BR4, BR5 and AC6.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R6 / BR4 / BR5 / AC6

**Note on live app gaps (release 0.1.3):** The form has no commercial case section, no evidence
capture, no evidence-bar check and no Procurement validation step triggered by tier. All cases in
this file are written against the requirement and are not testable until the product is built.
Appendix A.5 (the evidence bar per tier) has not been supplied; cases that depend on it use
placeholder values.

## Cases

---

### CMC-01 — Request with sufficient evidence at its tier can be submitted (S-19)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". The evidence bar for the target tier
is known from Appendix A.5 (to be supplied). The request will be submitted — this changes shared
demo data visible to other roles.

**Steps:**
1. Click "New purchase requisition" and choose an intention (for example "New contract").
2. Enter "REQ-2026-001 Evidence met test" as the title.
3. Enter a value and contract length that places the request in <a specific tier from Appendix A>
   (for example Tier 2).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead, and
   a brief business reason.
5. In the commercial case section, attach or enter evidence that meets <the evidence bar for Tier 2
   from Appendix A.5> (for example competing quotes, a negotiated price reduction, or documented
   terms discussions).
6. Complete all other required fields and click "Submit request".

**Expected:**
- The form accepts the submission without a commercial case error.
- The requisition is submitted and appears in the approval queue with status "Waiting for Approval"
  or the equivalent next step.
- Submitting changes what other testers see in the shared demo data.

**Notes:** Scenario: S-19 (R6 / AC6). Critical business flow CF2. Evidence bar details to be
supplied from Appendix A.5. Not testable on release 0.1.3.

---

### CMC-02 — Request that falls short of its tier's evidence bar cannot be submitted (S-20)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose an intention (for example "New contract").
2. Enter "REQ-2026-001 Evidence bar block test" as the title.
3. Enter a value and contract length that places the request in <a specific tier from Appendix A>
   (for example Tier 2, which requires a certain minimum evidence standard).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead, and
   a brief business reason.
5. In the commercial case section, provide evidence that is insufficient for <the tier's evidence
   bar from Appendix A.5> (for example provide only a single quote when the tier requires three,
   or provide a vague description rather than documented negotiation).
6. Click "Submit request".

**Expected:**
- The form refuses to submit.
- A clear message tells the requester that the commercial case evidence does not meet the
  requirement for the current tier (the exact wording is to be confirmed from the product when built;
  for example "Your commercial case does not meet the evidence required at Tier 2. Please add
  <specific missing evidence>").
- No requisition is created or submitted.

**Notes:** Scenario: S-20 (R6 / BR4). Critical business flow CF2. Evidence bar details to be
supplied from Appendix A.5. Not testable on release 0.1.3.

---

### CMC-03 — Evidence showing only acceptance of list price (no negotiation) is rejected (S-21)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose an intention.
2. Enter "REQ-2026-001 Accepted list price test" as the title.
3. Enter a value and tier applicable to the test (use <a tier from Appendix A> that requires
   negotiation evidence).
4. Enter all other required fields with valid data.
5. In the commercial case section, enter only "Accepted supplier list price" as the evidence
   description (or attach a supplier quote with no evidence of negotiation or counter-offer).
6. Click "Submit request".

**Expected:**
- The form refuses to submit and indicates that accepting a list price does not qualify as
  negotiation evidence for this tier.
- The message should explain that price and terms must have been actively negotiated (the exact
  wording to be confirmed from the product).
- No requisition is created.

**Notes:** Scenario: S-21 (R6). Critical. The requirement explicitly states "evidence that price
and terms were negotiated, not just accepted". Appendix A.5 defines what counts as evidence. Not
testable on release 0.1.3.

---

### CMC-04 — Evidence sufficient at a lower tier is insufficient at a higher tier (S-22)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". Two tier values are known from
Appendix A: a lower-tier threshold and a higher-tier threshold, with their respective evidence bars
from Appendix A.5.

**Steps:**
1. Click "New purchase requisition" and choose an intention.
2. Enter "REQ-2026-001 Evidence bar lower tier test" as the title.
3. Enter a value that places the request in <the lower tier from Appendix A> (for example Tier 1).
4. Provide evidence that meets <the Tier-1 evidence bar from Appendix A.5> (for example a single
   quote with a small negotiated discount).
5. Click "Submit request". Note whether submission succeeds.
6. Without submitting, increase the value to a level that moves the request to <a higher tier,
   for example Tier 2 or Tier 3>.
7. Without changing the evidence (keep the same Tier-1-level evidence), click "Submit request" again.

**Expected:**
- At step 5 (lower tier): submission succeeds because the evidence meets the lower-tier bar.
- At step 7 (higher tier, same evidence): submission is refused because the same evidence no longer
  meets the higher-tier evidence bar.
- The message at step 7 names the tier and the additional evidence required.

**Notes:** Scenario: S-22 (R6). Critical. The case verifies that the evidence bar scales with the
tier. Exact evidence bars to be supplied from Appendix A.5. Not testable on release 0.1.3.

---

### CMC-05 — Procurement validates the commercial case for Tier 3 and above (S-23)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A Tier-3 (or above) value is used
(confirm the threshold from Appendix A). Submitting will change shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose an intention.
2. Enter "REQ-2026-001 Procurement validation test" as the title.
3. Enter a value that places the request in Tier 3 or above (use <the Tier-3 threshold from
   Appendix A>).
4. Provide sufficient commercial case evidence for Tier 3 (use <the Tier-3 evidence bar from
   Appendix A.5>).
5. Complete all required fields and click "Submit request".
6. After submission, sign out and sign in as Procurement. Open "My tasks" and find the requisition.

**Expected:**
- The requisition appears in Procurement's task list with an action to validate the commercial case.
- The validation step is an explicit task visible to Procurement (not to the Budget Holder or
  Requester).
- Submitting a Tier-3 requisition changes what other roles see in shared demo data.

**Notes:** Scenario: S-23 (R6 / BR5). Critical business flow. Whether Procurement validation
happens before or after Budget Holder approval is an open question (see open questions list). Not
testable on release 0.1.3.

---

### CMC-06 — Procurement validation is not triggered below Tier 3 (S-24)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A Tier-1 or Tier-2 value is used.
Submitting changes shared demo data.

**Steps:**
1. Click "New purchase requisition" and choose an intention.
2. Enter "REQ-2026-001 No procurement validation test" as the title.
3. Enter a value that places the request in Tier 1 or Tier 2 (below the Tier-3 threshold from
   Appendix A).
4. Provide sufficient commercial case evidence for the applicable tier.
5. Complete all required fields and click "Submit request".
6. Sign out and sign in as Procurement. Open "My tasks".

**Expected:**
- The Tier-1 or Tier-2 requisition does not appear in Procurement's task list for commercial case
  validation.
- Procurement's task list shows no validation action for this request.
- The request proceeds through the normal approval route without a Procurement validation step.
- Submitting changes shared demo data visible to other roles.

**Notes:** Scenario: S-24 (R6 / BR5). Not testable on release 0.1.3.

---

### CMC-07 — Procurement rejects the commercial case; request is returned or blocked (S-25)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** A Tier-3 requisition with a valid (but borderline) commercial case has been
submitted and is awaiting Procurement validation (use the requisition from CMC-05 or raise a new
one titled "REQ-2026-001 Procurement rejection test" — submitting changes shared demo data).

**Steps:**
1. Sign in as Procurement and open the requisition awaiting commercial case validation.
2. Read the commercial case evidence provided.
3. Click "Reject" (or the equivalent rejection action on Procurement's validation panel).
4. Enter a rejection reason: "Commercial case does not demonstrate negotiated terms. QA test."
5. Confirm the rejection.
6. Sign out and sign in as Requester. Open "REQ-2026-001 Procurement rejection test".

**Expected:**
- After Procurement rejects the commercial case, the requisition is returned to the Requester for
  changes (or blocked from progressing — the exact outcome is to be confirmed from the product when
  built; see open questions).
- The Requester sees the requisition with a "Returned for changes" or "Blocked" status and can read
  Procurement's rejection reason.
- The rejection reason "Commercial case does not demonstrate negotiated terms. QA test." is shown in
  the history.
- Rejecting changes shared demo data visible to other roles.

**Notes:** Scenario: S-25 (R6). The requirement does not specify whether a Procurement rejection
returns the request to the Requester or blocks it entirely; this is listed in open questions. Not
testable on release 0.1.3.

---

## Notes for automation

- Appendix A.5 (the evidence bar per tier) has not been supplied; all evidence-related assertions use
  placeholder evidence descriptions. Update assertions once Appendix A.5 is provided.
- CMC-01 and CMC-05 submit requisitions, changing shared demo data; name records with unique timestamps.
- CMC-05, CMC-06 and CMC-07 require sign-in as Procurement; the signed-in role lives in sessionStorage,
  so each role needs a fresh sign-in.
- Exact tier thresholds must be provided from Appendix A before CMC-04 can be fully parameterised.
- CMC-07's expected result is conditional on a product decision; leave the assertion as a manual check
  until the behaviour is confirmed.
