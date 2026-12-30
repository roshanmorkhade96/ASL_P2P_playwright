# Spend request form — Intentions

The spend request is a single form that covers five distinct intentions to spend: new supplier, new
contract, renewal, one-off purchase, and change to an existing order. The requester must select an
intention before the form can be submitted; the form must offer exactly those five and nothing else.
This feature group covers requirement R1 and acceptance criterion AC1.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R1 / AC1

**Note on live app gaps (release 0.1.3):** The current form's "Requisition type" field offers only "New"
and "Retrospective (already purchased)". The five intentions described in R1 (new supplier, new contract,
renewal, one-off, change to existing order) are not yet implemented as intention options. All cases in this
file are written against the requirement. They will not pass until the product is built.

## Cases

---

### SRF-01 — Raising a spend request with intention "New supplier" (S-01)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In the "Intention" field (or equivalent intention selector on the form), choose "New supplier".
3. Fill in the remaining required header fields: enter "REQ-2026-001 New supplier test" in the title
   or "Requirement" field, choose entity "ASL Airlines (Ireland) Ltd · ASLI", choose cost centre
   "DUB-ADM — Dublin administration & facilities", set a "Required by" date at least one month
   ahead, choose purchase category "IT", and add a brief business reason.
4. Add at least one line item from the catalogue.
5. Click "Save draft" (do not submit).

**Expected:**
- The draft is saved without error.
- The saved record shows "New supplier" as the intention (or requisition type).
- The requisition appears in "My requests" with status "Draft" and next step "Submit →".
- Saving a draft creates a record visible to other roles until the data resets; it does not change
  approval queues or counts.

**Notes:** Scenario: S-01 (R1 / AC1). The "Intention" selector is not present in release 0.1.3; this
case becomes testable once the product adds the five intention options.

---

### SRF-02 — Raising a spend request with intention "New contract" (S-01)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In the intention selector, choose "New contract".
3. Fill in all required header fields: title "REQ-2026-001 New contract test", entity "ASL Airlines
   (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities", a "Required
   by" date at least one month ahead, purchase category "IT", and a brief business reason.
4. Add at least one line item from the catalogue.
5. Click "Save draft".

**Expected:**
- The draft is saved without error.
- The saved record shows "New contract" as the intention.
- The requisition appears in "My requests" with status "Draft".
- Creating a draft changes shared demo data visible to other roles.

**Notes:** Scenario: S-01 (R1 / AC1). Not testable on release 0.1.3 until the five-intention selector
is implemented.

---

### SRF-03 — Raising a spend request with intention "Renewal" (S-01)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In the intention selector, choose "Renewal".
3. Fill in all required header fields: title "REQ-2026-001 Renewal test", entity "ASL Airlines
   (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities", a "Required
   by" date at least one month ahead, purchase category "Facilities", and a brief business reason.
4. Add at least one line item.
5. Click "Save draft".

**Expected:**
- The draft is saved without error.
- The saved record shows "Renewal" as the intention.
- The requisition appears in "My requests" with status "Draft".
- Creating a draft changes shared demo data visible to other roles.

**Notes:** Scenario: S-01 (R1 / AC1). Not testable on release 0.1.3 until the five-intention selector
is implemented.

---

### SRF-04 — Raising a spend request with intention "One-off purchase" (S-01)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In the intention selector, choose "One-off purchase".
3. Fill in all required header fields: title "REQ-2026-001 One-off purchase test", entity "ASL
   Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities", a
   "Required by" date at least one month ahead, purchase category "IT", and a brief business reason.
4. Add at least one line item.
5. Click "Save draft".

**Expected:**
- The draft is saved without error.
- The saved record shows "One-off purchase" as the intention.
- The requisition appears in "My requests" with status "Draft".
- Creating a draft changes shared demo data visible to other roles.

**Notes:** Scenario: S-01 (R1 / AC1). Not testable on release 0.1.3 until the five-intention selector
is implemented.

---

### SRF-05 — Raising a spend request with intention "Change to an existing order" (S-01)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In the intention selector, choose "Change to an existing order".
3. Fill in all required header fields: title "REQ-2026-001 Change to order test", entity "ASL
   Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities", a
   "Required by" date at least one month ahead, purchase category "Facilities", and a brief business
   reason.
4. Add at least one line item.
5. Click "Save draft".

**Expected:**
- The draft is saved without error.
- The saved record shows "Change to an existing order" as the intention.
- The requisition appears in "My requests" with status "Draft".
- Creating a draft changes shared demo data visible to other roles.

**Notes:** Scenario: S-01 (R1 / AC1). Not testable on release 0.1.3 until the five-intention selector
is implemented.

---

### SRF-06 — The form offers no intention other than the five supported ones (S-02)

- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Open the intention selector (the dropdown or radio group for intention).
3. Read every option in the list.

**Expected:**
- The selector offers exactly five options: "New supplier", "New contract", "Renewal", "One-off
  purchase" and "Change to an existing order".
- No other intention is listed.
- There is no free-text "Other" option.

**Notes:** Scenario: S-02 (R1). Not testable on release 0.1.3 until the five-intention selector is
implemented.

---

### SRF-07 — Submitting without choosing an intention is blocked (S-02)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Leave the intention selector blank (do not select any intention).
3. Fill in every other required header field: title "REQ-2026-001 No intention test", entity "ASL
   Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities", a
   "Required by" date at least one month ahead, purchase category "IT", and a brief business reason.
4. Add at least one line item.
5. Click "Submit request".

**Expected:**
- The form refuses to submit and shows a validation message indicating that an intention must be
  selected before submission.
- No requisition is created.

**Notes:** Scenario: S-02 (R1). Not testable on release 0.1.3 until the five-intention selector is
implemented.

---

### SRF-08 — Change to existing order: valuation rule applied (S-11)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". An existing approved order is available
to reference (note its number and original value).

**Steps:**
1. Click "New purchase requisition" and choose intention "Change to an existing order".
2. Enter "REQ-2026-001 Change to order valuation test" as the title.
3. In the reference or link field for the original order, enter the existing order number.
4. Enter a change value: use the increment amount (the additional cost of the change, not the total
   order value). Note the amount entered.
5. Fill all other required fields: entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre
   "DUB-ADM — Dublin administration & facilities", a "Required by" date at least one month ahead,
   purchase category, and business reason.
6. Click "Save draft".
7. Open the saved draft and read the value shown and the tier assigned.

**Expected:**
- The form accepts the change request.
- The value used for tiering is <the increment or the total, per the rule to be confirmed — see open
  questions> and the tier reflects that value.
- The requisition appears in "My requests" with status "Draft".
- Creating a draft changes shared demo data visible to other roles.

**Notes:** Scenario: S-11 (R1, R3). The valuation rule for a "change to an existing order" (increment
versus total) is not stated in the requirement and is listed in Missing information. The case is written
to demonstrate both the happy path and the need to confirm the rule. Not testable on release 0.1.3.

---

## Notes for automation

- The five-intention selector does not exist in release 0.1.3; all cases in this file will fail until
  the product is built.
- Do not use "PR", "PO" or "INV" as test record ID prefixes; app-generated numbers like PR-2026-xxxx
  are used only when quoting a record the app produces.
- Draft records created by these cases persist in shared demo data until the next data reset; run on
  shared environments only when other testers are aware.
- Use a unique timestamp or run-specific suffix in the title to distinguish test records from one another
  across runs.
