# Supplier portal — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

Answering an order changes shared demo data. "A fresh order" means: as Requester raise 4 "MacBook Pro 14" (M4)" (or
1 "Meeting room video bar") with a unique title and submit; if it has no order yet, Procurement selects
"AerLynx Cargo Systems" and issues the purchase order. In the portal it shows "Awaiting acknowledgement".

### SUPP-01 — Supplier sees a pending order for their organisation (S-42)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order exists for "AerLynx Cargo Systems"; signed out.

**Steps:**
1. Sign in as Supplier with "Supplier organisation" "AerLynx Cargo Systems".
2. Open the "To acknowledge" tab and open the order.

**Expected:**
- The order is listed with "Awaiting acknowledgement" and next step "Acknowledge PO".
- The order page shows the "Supplier · Acknowledge PO" panel.

### SUPP-02 — Supplier accepts an order with an Expected Date of Delivery (S-43)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Open the order and note "Required by".
2. In "Response" choose "Accept order".
3. In "Expected Date of Delivery" enter a date 5 days after "Required by".
4. Click "Acknowledge PO".

**Expected:**
- The order shows "Acknowledged".
- "Required by" is unchanged; the Expected Date of Delivery is recorded separately.

### SUPP-03 — Accepting without an Expected Date of Delivery is blocked (S-44)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Open the order, choose "Accept order" and leave "Expected Date of Delivery" empty.
2. Click "Acknowledge PO".

**Expected:**
- The acceptance is refused until a date is entered.
- The order still shows "Awaiting acknowledgement".

### SUPP-04 — Expected Date of Delivery is separate from Required by (S-45)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Open the order.
2. Find "Required by" and "Expected Date of Delivery".

**Expected:**
- "Required by" is shown read-only with the date the business asked for.
- "Expected Date of Delivery" is a separate, empty field the supplier fills in; it is not filled from "Required by".

### SUPP-05 — Supplier requests a change (S-46)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Open the order and choose "Request a change" in "Response".
2. In "Note" type "Delivery only possible in two batches".
3. Click "Acknowledge PO" (fill in any other field the form requires).
4. Sign in as Procurement and find the order in "My tasks".

**Expected:**
- The order no longer awaits acknowledgement and records that a change was requested, with the note.
- Procurement's next step for it is "Resolve supplier response".

### SUPP-06 — Supplier declines an order (S-47)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A fresh order for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Open the order and choose "Decline order" in "Response".
2. In "Note" type "Item no longer available".
3. Click "Acknowledge PO".
4. Sign in as Procurement and find the order.

**Expected:**
- The order records the decline and the note, and is no longer awaiting acknowledgement.
- Procurement is asked to resolve the supplier response.

### SUPP-07 — No email is sent for any supplier response (S-48)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Three fresh orders for "AerLynx Cargo Systems"; signed in as that supplier.

**Steps:**
1. Accept the first, request a change on the second and decline the third.
2. Read every message on screen and, if you have the log key, the activity log for that time.

**Expected:**
- Nothing says an email or notification was sent, and the log shows no sending of email.
- Other parties learn of the responses only by signing in. This is a deliberate limit.

### SUPP-08 — An unverified supplier has no order to acknowledge (S-105)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed out. The REQ- number of an order awaiting acknowledgement that belongs to another supplier. If the call wrongly succeeds, shared data changes.

**Steps:**
1. Sign in as Supplier with "Supplier organisation" "Canal ColdChain".
2. Open "My purchase orders".
3. In the interactive API docs, send the "acknowledge" action for the noted record with X-Role "Supplier" and X-Supplier "Canal ColdChain".

**Expected:**
- The unverified supplier has no order awaiting acknowledgement.
- The API refuses the acknowledgement with a 4xx error and the order is unchanged.

### SUPP-09 — X-Supplier limits API answers to that supplier (S-109)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs. This case only reads data.

**Steps:**
1. List records with X-Role "Supplier" and X-Supplier "AerLynx Cargo Systems".
2. Read the supplier named on every record returned.
3. Try to read one record of another supplier by its number with the same two headers.

**Expected:**
- Every record returned belongs to "AerLynx Cargo Systems".
- The other supplier's record is not returned (4xx refusal).

## Notes for automation
- Confirmed in the live app (0.1.3): portal tabs "All orders", "To acknowledge", "Acknowledged", "Invoices on hold", "Paid"; "Awaiting acknowledgement", "Acknowledged", "Acknowledge PO"; the panel with "Response" ("Accept order", "Request a change", "Decline order"), "Expected Date of Delivery", "Note (optional)"; "View / print purchase order"; "Order valid until"; "Resolve supplier response" in Procurement's tasks.
- Not confirmed: any response was never sent, so validation messages and resulting wording are unknown, as is whether "Request a change" or "Decline order" require the note.
- Seen on the supplier's order page: "Budget classification" and "Cost centre" are visible to the supplier.
