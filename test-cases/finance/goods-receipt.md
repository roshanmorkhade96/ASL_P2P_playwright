# Goods receipt (Receiver, API only) — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. The Receiver cannot sign in on screen:
use the interactive API docs (https://api-p2p.dnt.publicvm.com/docs) with X-Role "Receiver". These cases change shared
demo data.

## Preparing a 100-unit order
As Requester, create a record through the API (company "ASL Airlines (Ireland) Ltd", category "Travel & logistics",
supplier "AerLynx Cargo Systems", one line of 100 units "Courier shipment — documents" at EUR 42.00, total EUR
4,200.00, submit on). As that supplier, accept the order with an Expected Date of Delivery. Note the REQ- number.

### GR-01 — Receiver records a partial delivery (S-49)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared, accepted 100-unit order with nothing received.

**Steps:**
1. Send the "receive" action for the record with X-Role "Receiver" and a received quantity of 50.
2. Read the record.

**Expected:**
- The action is accepted.
- 50 units are recorded as received, 50 are still outstanding, and the history shows "Record goods receipt" by Receiver.

### GR-02 — Receiving 101 units on a 100-unit order is blocked (S-50)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared, accepted 100-unit order with nothing received.

**Steps:**
1. Send the "receive" action with X-Role "Receiver" and a received quantity of 101.
2. Read the record.

**Expected:**
- The action is refused with a 4xx error.
- No quantity is recorded as received.

### GR-03 — A second delivery that completes the order exactly is accepted (S-51)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A prepared 100-unit order on which 50 units have already been received (GR-01 step 1).

**Steps:**
1. Send "receive" with a quantity of 51 and note the answer.
2. Send "receive" with a quantity of 50.
3. Read the record.

**Expected:**
- 51 is refused because it would exceed the ordered quantity.
- 50 is accepted; 100 of 100 units are received and the status is "Goods received".

## Notes for automation
- Nothing here was run against the live app. The action name "receive" and its label "Record goods receipt" and the status "Goods received" come from the app's reference data and seeded records.
- The field name the action expects for the quantity is not documented in the requirement or the API description; read it from a refusal message or the build specification.
- Not confirmed: that a supplier named in "create record" leads to an order immediately, and whether receipt is possible before the supplier accepts.
