# Purchase order and supplier acknowledgement

An issued order waits on the supplier. They accept it (which means naming an "Expected Date of Delivery"), ask for changes, or decline; the last two demand a comment. A supplier only ever sees their own issued orders. Pack IDs PO-01..PO-14 are written as ACK-01..ACK-14 because the app numbers its own purchase orders PO-.

Requirement: REQ-01 — requirements/REQ-01-p2p-manual-test-pack.md, section "Purchase order and supplier acknowledgement"
Spec: tests/supplier/acknowledgement.spec.ts

## Cases

### ACK-01 — Issued order appears on the supplier portal as pending
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-01
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000; it is auto-ordered. Note the PO number and the supplier on it.
2. Sign out. Sign in as Supplier, choosing the supplier organisation the order was placed with.
3. Open "My purchase orders".

**Expected:**
- The order is listed on the portal.
- Its acknowledgement shows as pending.

### ACK-02 — A different supplier does not see the order
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-02
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000; note the PO number and the supplier.
2. Sign out. Sign in as Supplier with a different supplier organisation from the one on the order.
3. Look in the Overview and "My purchase orders".

**Expected:**
- The order is not listed anywhere. One supplier never sees another's orders.

### ACK-03 — Order detail shows its full content
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** PO-03
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000; note the PO number and supplier.
2. Sign in as Supplier for the supplier the order was placed with and open the order.

**Expected:**
- Line items, quantities and prices are shown.
- The ordering company, "Required by" and the order's terms are shown.
- Known defect (reviewer, 2026-12-11): in release 0.1.3 the supplier's order page shows no unit prices or totals; only the print view does. The case stays as written and fails until the app is fixed.

### ACK-04 — Accept order with no date is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-04
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Supplier (the supplier the order was placed with), with a newly issued order (create via ACK-01) open and acknowledgement pending.

**Steps:**
1. In the "Acknowledge PO" panel, choose "Accept order" under "Response".
2. Leave "Expected Date of Delivery" empty and click "Acknowledge PO".

**Expected:**
- Refused with "Enter the expected date of delivery as YYYY-MM-DD."
- The acknowledgement stays pending.

### ACK-05 — Accept with a past date is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-05
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Same as ACK-04: Supplier signed in, newly issued order open, acknowledgement pending.

**Steps:**
1. In the "Acknowledge PO" panel, choose "Accept order" under "Response".
2. Enter yesterday's date in "Expected Date of Delivery" and click "Acknowledge PO".

**Expected:**
- Refused: the expected date of delivery cannot be in the past. The exact message is not given in the pack; record it (see open questions).
- The acknowledgement stays pending.

### ACK-06 — Accept with a valid future date
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-06
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Same as ACK-04.

**Steps:**
1. In the "Acknowledge PO" panel, choose "Accept order" under "Response".
2. Enter a date two weeks from today in "Expected Date of Delivery" and click "Acknowledge PO".

**Expected:**
- The acknowledgement becomes accepted.
- The date shows as "Expected Date of Delivery", never "promised date" or "delivery date".

### ACK-07 — An acknowledged order cannot be acknowledged again
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** PO-07
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Supplier signed in with an order already accepted (do ACK-06 first within this case).

**Steps:**
1. Accept a newly issued order with a valid future date.
2. Reopen the order and look for acknowledgement actions.

**Expected:**
- No "Acknowledge PO" panel (responses "Accept order", "Request a change", "Decline order") is offered the second time.

### ACK-08 — "Request a change" with no comment is refused
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-08
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Supplier signed in with a newly issued order (a fresh order, not one already acknowledged) open.

**Steps:**
1. In the "Acknowledge PO" panel, choose "Request a change" under "Response".
2. Leave "Note (optional)" empty and click "Acknowledge PO".

**Expected:**
- Refused with "Add a comment explaining the response."
- The acknowledgement stays pending.

### ACK-09 — "Request a change" with a comment goes to Procurement
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-09
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Supplier signed in with a newly issued order open.

**Steps:**
1. In the "Acknowledge PO" panel, choose "Request a change" under "Response".
2. Enter "Please increase quantity on line 1" in "Note (optional)" and click "Acknowledge PO".

**Expected:**
- The response is recorded against the order.
- It goes to Procurement to resolve (the order shows it awaits Procurement).

### ACK-10 — Procurement sees "Resolve supplier response"
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-10
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000; note the PO number and supplier.
2. Sign in as that supplier, open the order, choose "Request a change" under "Response", enter "Please increase quantity on line 1" in "Note (optional)" and click "Acknowledge PO".
3. Sign out and sign in as Procurement. Open the order from "My tasks" or the Purchase orders register.

**Expected:**
- The action offered is "Resolve supplier response".
- The supplier's comment "Please increase quantity on line 1" is readable.

### ACK-11 — Resolving returns acknowledgement to pending
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** PO-11
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Procurement signed in with an order carrying a supplier "Request a change" response (create as in ACK-10).

**Steps:**
1. Choose "Resolve supplier response" and confirm.
2. Sign out and sign in as the supplier the order was placed with. Open the order.

**Expected:**
- The acknowledgement is back to pending, on an order whose contents have not changed.
- Known behaviour, do not raise: resolving a supplier's "Request a change" puts the acknowledgement back to pending on an unchanged order.

### ACK-12 — Decline order with a comment
- **Status:** Draft
- **Priority:** High
- **Requirement:** REQ-01
- **Pack ID:** PO-12
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Supplier signed in with a newly issued order open (create via ACK-01).

**Steps:**
1. In the "Acknowledge PO" panel, choose "Decline order" under "Response".
2. Enter "Cannot supply by the required date" in "Note (optional)" and click "Acknowledge PO".

**Expected:**
- The acknowledgement is recorded as declined.
- It goes to Procurement to resolve.
- An empty comment on decline is expected to be refused as for "Request a change"; the pack does not state this, see open questions.

### ACK-13 — Printable purchase order shows company details
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** PO-13
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Signed in as Requester.

**Steps:**
1. Submit a requisition of about €3,000 for ASL Airlines UK Ltd (one of the four airline entities). Note the PO number.
2. Sign in as Procurement, open the order and open the print view.
3. Repeat steps 1 and 2 with another airline entity, then with a non-airline group company. If no cost centre is offered for a non-airline company, use a seeded order for that company instead.

**Expected:**
- For each of the four airline entities the print view shows the registered name, address, VAT number and company number.
- For any other group company it reads "Registered details to be confirmed".

### ACK-14 — Date wording is consistent
- **Status:** Draft
- **Priority:** Low
- **Requirement:** REQ-01
- **Pack ID:** PO-14
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** An order that the supplier has accepted with an Expected Date of Delivery (create via ACK-06). Signed in as Procurement.

**Steps:**
1. Read the dates on the order page, the Purchase orders list and the printable PO.

**Expected:**
- The date the business asked for is labelled "Required by" everywhere.
- The supplier's date is labelled "Expected Date of Delivery" everywhere.
- Probable defect (reviewer, 2026-12-11): in release 0.1.3 the printed PO has "Expected date of delivery" but no "Required by". The case stays as written and fails until the app is fixed.

### ACK-15 — Accept with today's date (addition)
- **Status:** Draft
- **Priority:** Medium
- **Requirement:** REQ-01
- **Pack ID:** —
- **Data impact:** Creates records
- **Automation:** Candidate
- **Automated in:** —
- **Approved:** —

**Starting point:** Same as ACK-04.

**Steps:**
1. Choose "Accept order".
2. Enter today's date (YYYY-MM-DD) and confirm.

**Expected:**
- The pack says only that a past date is refused, so today's date is expected to be accepted and shown as "Expected Date of Delivery". Confirm against the live app (see open questions).

## Notes for automation
- Orders are created by submitting a requisition of about €3,000 as Requester (auto-approved, auto-ordered); PO numbers and the supplier vary, so read them from the screen and sign in as that supplier.
- The portal sign-in requires a "Supplier organisation"; default AerLynx Cargo Systems.
- Dates must be typed as YYYY-MM-DD and computed relative to today; the data clock moves daily.
- Each case needs its own fresh order, since acknowledgement can only be done once.
- Data is shared and resets on every deploy.
