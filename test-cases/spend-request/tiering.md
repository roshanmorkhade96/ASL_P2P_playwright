# Tiering, mandatory-field scaling and total-commitment value

The tier is calculated automatically from the total commitment value, contract length, purchase
category and risk flags (rules defined in Appendix A, not yet supplied). The requester cannot choose
or override the tier. Mandatory fields shown on the form change with the tier. The value used for
tiering is the total commitment over the contract life — including renewals and options — not the
annual amount or first-invoice amount. This prevents large commitments being split or annualised to
stay below an approval threshold. This feature group covers R2, R3, BR1, BR2 and AC2, AC3.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R2 / R3 / BR1 / BR2 / AC2 / AC3

**Note on live app gaps (release 0.1.3):** The form has no tier display, no contract-length field,
no total-commitment calculation, and no mandatory-field scaling by tier. All cases in this file are
written against the requirement and are not yet testable until the product is built. Boundary cases
(S-06) reference "Appendix A" for exact threshold values, which have not been supplied.

## Cases

---

### TIR-01 — Tier is calculated automatically and shown to the requester (S-03)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Auto tier display test" as the title.
3. Enter a total commitment value that falls within a known tier range (use <the tier-threshold value
   from Appendix A> once supplied; for example, a value clearly in the lowest tier).
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "IT", and a "Required by" date at least one month ahead.
5. Read the tier indicator on the form without clicking any "Edit tier" or override control.

**Expected:**
- The form displays the automatically calculated tier (for example "Tier 1").
- There is no field, button or control that allows the requester to change the displayed tier.
- The tier shown matches what the tier rule from Appendix A would produce for the entered value,
  contract length, category and risk flags.

**Notes:** Scenario: S-03 (R2 / BR2). Exact threshold values to be supplied from Appendix A. Not
testable on release 0.1.3.

---

### TIR-02 — Requester cannot edit or override the calculated tier (S-03)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests", with the "New purchase requisition"
form open and a tier-triggering value entered (use <the tier-threshold value from Appendix A>).

**Steps:**
1. Inspect the tier field on the form.
2. Attempt to click on it, type into it, or change it by any available control.

**Expected:**
- The tier field is read-only; it cannot be edited by the requester.
- No error is raised, but no change to the tier is accepted.

**Notes:** Scenario: S-03 (R2 / BR2). Not testable on release 0.1.3.

---

### TIR-03 — Mandatory fields at the lowest tier (S-04)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter a value that falls clearly within the lowest tier
   (use <the lowest-tier threshold from Appendix A>).
2. Read every field marked as required (asterisk) on the form.
3. Note which fields are shown and which are hidden or optional.

**Expected:**
- Only the fields required at the lowest tier are marked mandatory (the exact list is defined in
  Appendix A and is to be supplied).
- Fields required only at higher tiers are either hidden or shown as optional.

**Notes:** Scenario: S-04 (R2 / AC2). The exact mandatory-field list per tier is defined in Appendix A
(not yet supplied). Not testable on release 0.1.3.

---

### TIR-04 — Mandatory fields at Tier 3 and above are more extensive (S-04)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter a value that places the request in Tier 3 or above
   (use <the Tier-3 threshold from Appendix A>).
2. Read every field marked as required (asterisk) on the form.
3. Compare with the mandatory-field list from TIR-03 (lowest tier).

**Expected:**
- More fields are mandatory at Tier 3 and above than at the lowest tier (the exact additional fields
  are defined in Appendix A and are to be supplied).
- No field that is mandatory at Tier 3 is hidden or optional.

**Notes:** Scenario: S-04 (R2 / AC2). Not testable on release 0.1.3.

---

### TIR-05 — Missing a tier-mandatory field blocks submission with a clear message (S-05)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests", with the "New purchase requisition"
form open at a tier where additional mandatory fields apply (use <a tier above the lowest, with a
value from Appendix A>).

**Steps:**
1. Fill all required header fields except one tier-mandatory field (for example, leave the
   contract-length field or a required commercial-case field blank).
2. Click "Submit request".

**Expected:**
- The form refuses to submit.
- A clear validation message names the missing field (for example "Contract length is required at
  this tier.").
- No requisition is created.

**Notes:** Scenario: S-05 (R2). The exact field names and messages depend on Appendix A. Not
testable on release 0.1.3.

---

### TIR-06 — Value exactly at a tier boundary falls in the higher tier (S-06)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter a total commitment value that equals exactly one of
   the tier thresholds from Appendix A (for example, the boundary between Tier 1 and Tier 2 —
   use <the exact boundary value from Appendix A>).
2. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "IT", and a "Required by" date at least one month ahead.
3. Read the displayed tier.

**Expected:**
- The tier shown is the higher of the two tiers at that boundary (for example, Tier 2 when the value
  equals the Tier 1 / Tier 2 boundary).
- The mandatory fields shown correspond to the higher tier.

**Notes:** Scenario: S-06 (R2). Exact boundary values to be supplied from Appendix A; this case
must be run once per threshold. Not testable on release 0.1.3.

---

### TIR-07 — Value one unit below a tier boundary stays in the lower tier (S-06)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter a total commitment value that is exactly one unit (€1
   or the lowest currency unit) below a tier boundary from Appendix A (use <boundary minus €1>).
2. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "IT", and a "Required by" date at least one month ahead.
3. Read the displayed tier.

**Expected:**
- The tier shown is the lower tier (for example Tier 1 when the value is one unit below the Tier 1 /
  Tier 2 boundary).
- The mandatory fields correspond to the lower tier.

**Notes:** Scenario: S-06 (R2). Exact boundary values to be supplied from Appendix A. Not testable
on release 0.1.3.

---

### TIR-08 — Value one unit above a tier boundary moves to the higher tier (S-06)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter a total commitment value that is exactly one unit (€1
   or the lowest currency unit) above a tier boundary from Appendix A (use <boundary plus €1>).
2. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "IT", and a "Required by" date at least one month ahead.
3. Read the displayed tier.

**Expected:**
- The tier shown is the higher tier (for example Tier 2 when the value is one unit above the Tier 1 /
  Tier 2 boundary).
- The mandatory fields correspond to the higher tier.

**Notes:** Scenario: S-06 (R2). Exact boundary values to be supplied from Appendix A. Not testable
on release 0.1.3.

---

### TIR-09 — Longer contract length raises the tier when value is constant (S-07)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and enter an annual value just below <the tier boundary from
   Appendix A> (so a one-year contract would stay in a lower tier).
2. Set the contract length to one year. Note the tier shown.
3. Without changing the annual value, increase the contract length to a value that — combined with
   the annual amount — produces a total commitment above the tier boundary. Note the new tier.

**Expected:**
- After the contract length increases the total commitment crosses the tier boundary and the tier
  rises accordingly.
- The mandatory fields update to reflect the higher tier.
- The requester did not change the value field; the tier change is driven solely by contract length.

**Notes:** Scenario: S-07 (R2). Exact threshold values to be supplied from Appendix A. Not testable
on release 0.1.3.

---

### TIR-10 — Riskier category raises the tier when value is constant (S-07)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests", with a form open and a fixed value
that is in a lower tier under the "Facilities" category.

**Steps:**
1. Set the purchase category to "Facilities" and note the tier shown.
2. Change the purchase category to a category that carries a higher risk weighting per Appendix A
   (for example "IT" if IT is higher-risk than Facilities under those rules; use <the higher-risk
   category from Appendix A>).
3. Keep all other fields — value, contract length — unchanged. Note the new tier.

**Expected:**
- Switching to a higher-risk category causes the tier to rise, with no change to value or length.
- The mandatory fields update to match the higher tier.

**Notes:** Scenario: S-07 (R2). The category risk weighting is defined in Appendix A (not supplied).
Not testable on release 0.1.3.

---

### TIR-11 — Enabling a risk flag raises the tier when value is constant (S-07)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests", with a form open and a fixed value
in a lower tier with no risk flags set.

**Steps:**
1. Note the current tier with no risk flags enabled.
2. Enable one of the risk flags available on the form (for example "Supplier accesses ASL systems"
   or "Personal data involved" — the exact flag names are to be confirmed from the product once
   built; use <the risk flag name from the implemented form>).
3. Keep all other fields — value, contract length, category — unchanged. Note the new tier.

**Expected:**
- Enabling the risk flag causes the tier to rise.
- The mandatory fields update to match the higher tier.

**Notes:** Scenario: S-07 (R2). The risk-flag names and their tier impact are defined in Appendix A
(not supplied). Not testable on release 0.1.3.

---

### TIR-12 — Multi-year contract is valued at annual amount times term (S-08)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Multi-year commitment test" as the title.
3. Enter an annual value of €10,000.00 and a contract length of 3 years.
4. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead, and
   a brief business reason.
5. Read the total commitment value shown on the form and the tier assigned.

**Expected:**
- The total commitment value shown is €30,000.00 (€10,000.00 × 3 years).
- The tier is based on €30,000.00, not on €10,000.00.
- If €30,000.00 falls in a different tier than €10,000.00 would alone, the higher tier is applied.

**Notes:** Scenario: S-08 (R3 / BR1). Critical business flow CF1. This case proves the system
does not use the annual amount for tiering. Exact tier boundary to be confirmed from Appendix A.
Not testable on release 0.1.3.

---

### TIR-13 — Renewals included in total commitment value (S-09)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract" or "Renewal".
2. Enter "REQ-2026-001 Renewal commitment test" as the title.
3. Enter a base term value of €20,000.00 over 1 year.
4. Add a renewal option worth €15,000.00 for a further 1 year.
5. Add an additional option worth €10,000.00.
6. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead.
7. Read the total commitment value shown and the tier.

**Expected:**
- The total commitment value shown is €45,000.00 (€20,000.00 base + €15,000.00 renewal +
  €10,000.00 option).
- The tier is based on €45,000.00.
- Renewals and options are included regardless of whether they have been exercised.

**Notes:** Scenario: S-09 (R3). Critical business flow CF1. The requirement states options are
included in the total; whether unexercised options are weighted at full value is an open question
(see open questions list). Not testable on release 0.1.3.

---

### TIR-14 — Annual amount below threshold whose total commitment is above it uses the higher tier (S-10)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition" and choose intention "New contract".
2. Enter "REQ-2026-001 Anti-annualising test" as the title.
3. Enter an annual value that is just below <the tier-N threshold from Appendix A> (for example,
   if the threshold is €25,000, enter €24,000 per year).
4. Set the contract length to <a term whose product with the annual value exceeds the threshold>
   (for example, 2 years so the total is €48,000, clearly above €25,000).
5. Enter entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead.
6. Read the total commitment value shown and the tier.

**Expected:**
- The total commitment shown is the multi-year total (for example €48,000.00), not the annual
  figure (€24,000.00).
- The tier corresponds to the total commitment, placing it in the higher tier.
- The annual amount alone would have stayed in the lower tier; using it for tiering would have
  been incorrect.

**Notes:** Scenario: S-10 (R3 / BR1). Critical business flow CF1. This is the anti-annualising
check. Exact threshold values to be supplied from Appendix A. Not testable on release 0.1.3.

---

## Notes for automation

- All cases in this file depend on the tier feature not yet present in release 0.1.3. Mark as
  blocked until the feature is built.
- Exact tier thresholds and mandatory fields per tier must be provided from Appendix A before
  boundary cases (TIR-06, TIR-07, TIR-08) can be parameterised.
- For TIR-12, TIR-13 and TIR-14 the automation should read the computed total commitment from the
  form and assert it matches the expected arithmetic, then read the tier label and assert it.
- Draft records created in these tests persist in shared demo data until the next reset; name each
  with a unique timestamp suffix and document that they affect shared state.
- Currency amounts should be computed at run time; do not hard-code expected totals that depend on
  per-year rates or option values that may change between data sets.
