# Three-way match (SSC/AP, API only) — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. Use the interactive API docs
(https://api-p2p.dnt.publicvm.com/docs) with X-Role "SSC/AP". These cases change shared demo data.

Rule: an exception is raised for QUANTITY, PRICE (invoiced price outside tolerance: 2% of the line, capped at EUR 250),
NO PO, SUPPLIER (onboarding and bank verification not complete), BANK (bank details differ from the verified record)
and VALUES (impossible quantities or prices). Clean means "Approved for payment"; any exception means "Exception".

## Preparing an order ready for invoice
As Requester, create a record through the API (company "ASL Airlines (Ireland) Ltd", category "IT", supplier
"AerLynx Cargo Systems", one line with quantity 1 at the line value given in the case, submit on; a value above EUR
25,000 also needs Budget Holder approval and Procurement issuing the order). Accept the order as the supplier, then
"receive" quantity 1 as Receiver. Then SSC/AP records the invoice ("capture" action) with the amounts in the case and
runs "match".

### MATCH-01 — A clean invoice becomes "Approved for payment" (S-52)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 1,000.00, fully received; supplier "AerLynx Cargo Systems" is approved.

**Steps:**
1. As SSC/AP record an invoice for quantity 1 at EUR 1,000.00 with the supplier's bank reference ending 4417.
2. Send "match" and read the record.

**Expected:**
- No exception is listed.
- The status is "Approved for payment".

### MATCH-02 — Price exactly 2% over on a EUR 1,000 line passes (S-53)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 1,000.00, fully received.

**Steps:**
1. Record an invoice for quantity 1 at EUR 1,020.00 (difference EUR 20.00).
2. Send "match" and read the record.

**Expected:**
- No PRICE exception; the status is "Approved for payment".

### MATCH-03 — Price 2.1% over on a EUR 1,000 line is a PRICE exception (S-54)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 1,000.00, fully received.

**Steps:**
1. Record an invoice for quantity 1 at EUR 1,021.00 (difference EUR 21.00).
2. Send "match" and read the record.

**Expected:**
- The status is "Exception".
- The exception reads "PRICE: the invoice price is outside the 2% / €250 tolerance."

### MATCH-04 — A EUR 250 difference on a EUR 20,000 line passes (S-55)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 20,000.00, fully received.

**Steps:**
1. Record an invoice for quantity 1 at EUR 20,250.00.
2. Send "match" and read the record.

**Expected:**
- No PRICE exception (EUR 250.00 is within the cap and is 1.25%); the status is "Approved for payment".

### MATCH-05 — A EUR 251 difference on a EUR 20,000 line is a PRICE exception (S-56)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 20,000.00, fully received.

**Steps:**
1. Record an invoice for quantity 1 at EUR 20,251.00.
2. Send "match" and read the record.

**Expected:**
- The status is "Exception" with a PRICE exception, although the difference is under 2%, because it is over the EUR 250 cap.

### MATCH-06 — Billing a different quantity from that received is a QUANTITY exception (S-57)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** An order for 10 units at EUR 100.00, accepted, with 8 units received.

**Steps:**
1. Record an invoice for 10 units at EUR 100.00.
2. Send "match" and read the record.

**Expected:**
- The status is "Exception" with a QUANTITY exception (more billed than received).

### MATCH-07 — An invoice with no approved purchase order is a NO PO exception (S-58)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A submitted request with no approved purchase order behind it (for example a retrospective request still "In Ordering"). After a reset, seeded record PR-2026-1059 already shows this case.

**Steps:**
1. Record an invoice against the request and send "match". Or read record REQ-2026-1059.
2. Read the exceptions.

**Expected:**
- The status is "Exception".
- The exception reads "NO PO: the invoice has no approved purchase order behind it."

### MATCH-08 — Incomplete onboarding or bank verification is a SUPPLIER exception (S-59)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** An invoice for a supplier whose onboarding and bank verification are not complete. After a reset, seeded record PR-2026-1058 shows this case.

**Steps:**
1. Read record REQ-2026-1058 as SSC/AP.
2. Send "match" on it.

**Expected:**
- The status is "Exception".
- The exceptions include "SUPPLIER: onboarding and bank verification are not complete."

### MATCH-09 — Invoice bank details that differ from the verified record are a BANK exception (S-60)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order, line value EUR 1,000.00, fully received; the supplier's verified bank reference ends 4417.

**Steps:**
1. Record an invoice for EUR 1,000.00 quoting a bank reference ending 9999.
2. Send "match" and read the record.

**Expected:**
- The status is "Exception".
- The exception reads "BANK: invoice bank details differ from the verified supplier record."

### MATCH-10 — Impossible quantities or prices are a VALUES exception (S-61)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Two prepared orders, line value EUR 1,000.00, fully received.

**Steps:**
1. On the first record an invoice with quantity -1 at EUR 1,000.00 and send "match".
2. On the second record an invoice with quantity 1 at EUR -1,000.00 and send "match".

**Expected:**
- Each invoice is either refused outright or goes to "Exception" with a VALUES exception; neither becomes "Approved for payment".

### MATCH-11 — An invoice in "Exception" cannot be posted (S-62)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record in "Exception" (for example the result of MATCH-03, or seeded record REQ-2026-1057).

**Steps:**
1. Send "post" for the record with X-Role "SSC/AP".
2. Read the record.

**Expected:**
- The action is refused with a 4xx error.
- The record stays in "Exception" with no ledger reference.

### MATCH-12 — The match runs again before posting (S-63)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record "Approved for payment" (run MATCH-01).

**Steps:**
1. Make the invoice fail a check after the match, for example send "correct invoice" changing the price to EUR 1,021.00. Note the answer.
2. Send "post" with X-Role "SSC/AP".
3. Read the record.

**Expected:**
- Either the change is refused, or posting is refused and the record goes to "Exception". A failing invoice is never posted.

### MATCH-13 — An exception invoice cannot be scheduled for payment (S-64)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record in "Exception" (result of MATCH-03, or seeded record REQ-2026-1057).

**Steps:**
1. Send "schedule" for the record with X-Role "Treasury".
2. Read the record.

**Expected:**
- The action is refused with a 4xx error and no payment is scheduled.

### MATCH-14 — A verified supplier with mismatched bank details still gets a BANK exception (S-106)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared order with approved supplier "Brussels RampWorks" (verified bank reference ends 8820), line value EUR 1,000.00, fully received.

**Steps:**
1. Read the supplier and confirm it is approved and its bank reference ends 8820.
2. Record an invoice for EUR 1,000.00, matching the order, quoting a bank reference ending 4417.
3. Send "match".

**Expected:**
- The status is "Exception" with only the BANK exception: the comparison is with this supplier's own verified record.

## Notes for automation
- Confirmed by reading seeded records: the exception wordings for PRICE (REQ-2026-1057), NO PO (REQ-2026-1059), BANK and SUPPLIER (REQ-2026-1058). Verified bank endings: AerLynx 4417, Brussels RampWorks 8820.
- Not confirmed: no invoice was recorded or matched. The wording of QUANTITY and VALUES messages, the field names for capture, correction and match, and whether "capture" is allowed on a record without a purchase order are unknown. MATCH-12 and MATCH-07 step 1 may not be reachable.
- The plan's AC-13 says a PRICE exception needs a difference over 2% and over EUR 250. These cases follow the requirement: outside 2% of the line, capped at EUR 250.
- Action names from `/api/meta`: "capture", "submitInvoice", "correctInvoice", "match", "resolve", "post", "schedule".
