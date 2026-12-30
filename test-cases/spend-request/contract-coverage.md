# Contract and framework coverage

Before a spend request can be submitted, the requester must state whether an existing contract or
framework covers the need. This question is mandatory; leaving it blank blocks submission. The
platform suggests matching contracts or frameworks based on the supplier, category or other criteria.
The requester can select a suggested match. When no matches exist the platform shows an empty state
and the requester can answer "not covered". This feature group covers R5 and AC5.

Requirement: REQ-2026-001 — requirements/REQ-2026-001.md, bullets R5 / AC5

**Note on live app gaps (release 0.1.3):** The form has no contract-or-framework coverage question,
no suggestion panel, and no contract register. All cases in this file are written against the
requirement and are not testable until the product is built.

## Cases

---

### CFW-01 — The contract/framework question is mandatory; leaving it blank blocks submission (S-15)

- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Fill in all required fields correctly: title "REQ-2026-001 Contract question blank test", entity
   "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration & facilities",
   purchase category "Facilities", a "Required by" date at least one month ahead, a brief business
   reason, and at least one line item.
3. Leave the "Does an existing contract or framework cover this need?" question unanswered.
4. Click "Submit request".

**Expected:**
- The form refuses to submit.
- A validation message appears indicating that the contract or framework coverage question must be
  answered before submission (the exact wording is to be confirmed from the product when built).
- No requisition is created.

**Notes:** Scenario: S-15 (R5). The contract coverage question is not present in release 0.1.3.

---

### CFW-02 — Platform suggests matching contracts or frameworks; requester can select one (S-16)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A supplier or category with a known
contract or framework in the register is available (use supplier "AerLynx Cargo Systems" or a
category with a known framework; confirm the match from the contract register before running).

**Steps:**
1. Click "New purchase requisition".
2. Enter "REQ-2026-001 Contract match suggestion test" as the title.
3. Choose a supplier or category that has a known contract or framework match (for example supplier
   "AerLynx Cargo Systems" or category "Facilities" if a framework is registered).
4. Read the contract or framework suggestion panel that appears on the form.
5. Select the suggested contract or framework from the list.
6. Click "Save draft".

**Expected:**
- The form shows one or more contract or framework suggestions relevant to the selected supplier
  or category.
- The requester can select a suggestion and the selection is recorded on the form.
- The draft saves with the selected contract or framework linked to the request.

**Notes:** Scenario: S-16 (R5 / AC5). The contract register is not available in release 0.1.3; the
suggestion functionality is not present. Test data must be confirmed from the register before running.

---

### CFW-03 — No matches found: platform shows empty state and allows "Not covered" answer (S-17)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests". A category or supplier is available
that has no registered contract or framework (use an unusual or new category; confirm no match
exists before running).

**Steps:**
1. Click "New purchase requisition".
2. Enter "REQ-2026-001 No contract match test" as the title.
3. Choose a category or supplier with no known contract or framework (for example a highly
   specialised category not currently covered by any framework).
4. Open or view the contract/framework suggestion panel.
5. Answer the coverage question as "Not covered" (or the equivalent option on the form).
6. Click "Save draft".

**Expected:**
- The suggestion panel shows an empty state (for example "No matching contracts or frameworks
  found") instead of suggestions.
- The "Not covered" option is available and can be selected without blocking the form.
- The draft saves successfully with the "Not covered" answer recorded.

**Notes:** Scenario: S-17 (R5). The exact label for the empty state and the "not covered" option
are to be confirmed from the product once built.

---

### CFW-04 — Requester selects "Covered" without picking a specific contract or framework (S-18)

- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. Enter "REQ-2026-001 Covered no selection test" as the title.
3. Choose entity "ASL Airlines (Ireland) Ltd · ASLI", cost centre "DUB-ADM — Dublin administration &
   facilities", purchase category "Facilities", a "Required by" date at least one month ahead, a
   brief business reason, and at least one line item.
4. Answer the coverage question as "Covered" (yes) but do not select any specific contract or
   framework from the suggestion list.
5. Click "Submit request".

**Expected:**
- The behaviour when "Covered" is selected without a specific match is to be confirmed:
  the requirement does not define this case. Record exactly what the app does (for example a
  validation message requiring a selection, or acceptance with a warning). Do not raise a defect
  until the expected behaviour is defined.

**Notes:** Scenario: S-18 (R5). The requirement lists this as an ambiguity in Missing information.
Write the actual result against this open question. Not testable on release 0.1.3.

---

## Notes for automation

- The contract and framework register is not present in release 0.1.3; all cases in this file are
  blocked until the feature is built and the register is populated.
- Supplier names and category names for CFW-02 and CFW-03 must be confirmed from the register before
  each test run; do not hard-code expected match results.
- CFW-04 is intentionally written without a defined expected result, as the behaviour is unspecified;
  update the expected result once the product team confirms the intended behaviour.
