# Choosing a supplier and issuing the order — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

Selecting a supplier and issuing an order change shared demo data. "A new request to source" means: as Requester raise
20 "MacBook Pro 14" (M4)" (EUR 49,000.00) with a unique title, then as Budget Holder approve it as "Budgeted", so it
is "In Ordering".

### SRC-01 — Procurement selects a verified supplier (S-36)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new request to source that has no supplier yet; you are signed in as Procurement.

**Steps:**
1. Open the request from "My tasks".
2. In "Select supplier" choose "AerLynx Cargo Systems".
3. Click the "Select supplier" button.

**Expected:**
- "AerLynx Cargo Systems" is shown as the supplier and the history records "Select supplier" by Procurement.
- The next step offered is "Issue purchase order".

### SRC-02 — Unverified suppliers cannot be selected (S-37)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A request "In Ordering" with no supplier; signed in as Procurement. Seeded unverified suppliers: "Canal ColdChain", "SkyBridge ULD Services".

**Steps:**
1. Open the request and open the "Select supplier" list.
2. Look for "Canal ColdChain" and "SkyBridge ULD Services".
3. In the interactive API docs, send the "award" action for this record with X-Role "Procurement", naming "Canal ColdChain" as the supplier.

**Expected:**
- Neither unverified supplier is in the list.
- The API refuses the selection with a 4xx error and the record still has no supplier.

### SRC-03 — Procurement issues the purchase order and the record freezes (S-38)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A request "In Ordering" for which a signed contract is in place, or a verified supplier has been selected (do SRC-01 steps 1 to 3 on a new request to source); signed in as Procurement.

**Steps:**
1. Open the request and check the panel "Issue purchase order" shows the supplier as approved.
2. Click "Issue purchase order".

**Expected:**
- A purchase order number starting "PO-" appears and the status is "Processed".
- The record is read-only from now on.

### SRC-04 — An ordered record is read-only on screen (S-39)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A record with an issued purchase order (for example a "Processed" record in Procurement's "Purchase orders"); signed in as Procurement.

**Steps:**
1. Open the record.
2. Look for an edit button, editable fields or a way to change lines or supplier.

**Expected:**
- No edit control is offered and the details are read-only.

### SRC-05 — Editing an ordered record through the API returns HTTP 409 (S-40)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, and the REQ- number of a record with an issued purchase order (read it first). If the edit wrongly succeeds, shared data changes.

**Steps:**
1. Use "edit record" on that number with X-Role "Procurement", sending its current details with a changed title.
2. Repeat with X-Role "Requester".
3. Read the record again.

**Expected:**
- Editing the ordered record is refused with HTTP 409. If a role that may never edit gets a different 4xx code, note the code.
- The record is unchanged.

### SRC-06 — No purchase order where no contract is in place and no supplier selected (S-104)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A new request to source with no signed contract and no supplier; signed in as Procurement.

**Steps:**
1. Open the request.
2. Look for "Issue purchase order".
3. In the interactive API docs, send the "issuePO" action for this record with X-Role "Procurement".

**Expected:**
- The screen offers only supplier selection, not "Issue purchase order".
- The API refuses with a 4xx error and no purchase order is created.

## Notes for automation
- Confirmed in the live app (0.1.3): the panels "Procurement · Select supplier" (with optional "Note") and "Procurement · Issue purchase order" (with "Authorised", "SUP-003 · Approved"); the supplier list holds only approved suppliers (11 entries; Canal ColdChain, SkyBridge ULD Services and DNT absent). The "Select supplier" button is disabled until a supplier is chosen.
- Not confirmed: results of selecting or issuing, API refusals, and the 409. The API has a separate edit operation (PUT on the record); the plan's S-40 names the actions operation instead.
- Not confirmed: how a "contract in place" is recorded. The requirement and the screens seen do not say.
- Action names come from the app's reference data (`/api/meta`): "award", "issuePO". The details each action needs are not documented.
