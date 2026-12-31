# Tiers and routing — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`.

Tiers (euro total): tier 1 up to 5,000; tier 2 5,000 to 25,000; tier 3 25,000 to 100,000; tier 4 above 100,000.
Fixed rates: GBP 1 = EUR 1.17, USD 1 = EUR 0.92. Tiers 1 and 2 need no approver; 3 and 4 go to the Budget Holder.
Every case here adds records to the shared demo data. Give each a unique title (your initials and the time).

## Raising a request with an exact value

The screen form takes only catalogue prices, so exact amounts and other currencies are raised through the
interactive API docs (https://api-p2p.dnt.publicvm.com/docs): "create record" with X-Role "Requester", company
"ASL Airlines (Ireland) Ltd", category "IT", cost centre "DUB-ITS", a required-by date 30 days ahead, one line with
quantity 1 and the unit price given in the case, the stated currency, and "submit" switched on. Then read the record
back and note its value, tier and status.

### TIER-01 — GBP total straddling EUR 5,000 (S-12)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a GBP request with unit price 4,273.00.
2. Raise a second GBP request with unit price 4,274.00.
3. Read both records.

**Expected:**
- GBP 4,273.00 is EUR 4,999.41 and is tier 1.
- GBP 4,274.00 is EUR 5,000.58 and is tier 2.

### TIER-02 — EUR 5,000 exactly is tier 1 (S-13)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 4,999.00 and read it.
2. Raise a EUR request with unit price 5,000.00 and read it.

**Expected:**
- Both records are tier 1 and need no approval.

### TIER-03 — EUR 5,001 is tier 2 (S-14)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 5,001.00.
2. Read the record.

**Expected:**
- The record is tier 2 and needs no approval.

### TIER-04 — EUR 25,000 exactly goes to the Budget Holder (S-15)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 25,000.00.
2. Read the record's tier and status.
3. Sign in to the app as Budget Holder and look for it in "My tasks".

**Expected:**
- "EUR 25,000 and above goes to the Budget Holder": the record is "Waiting for Approval" and is listed in the Budget Holder's "My tasks".
- Note the tier shown. The approved plan expects tier 2 here; see the note below before raising a defect.

### TIER-05 — EUR 25,001 is tier 3 (S-16)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 25,001.00.
2. Read the record.

**Expected:**
- The record is tier 3 and its status is "Waiting for Approval".

### TIER-06 — EUR 100,000 exactly is tier 3 (S-17)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 100,000.00.
2. Read the record.

**Expected:**
- The record is tier 3 and "Waiting for Approval".

### TIER-07 — EUR 100,001 is tier 4 (S-18)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a EUR request with unit price 100,001.00.
2. Read the record.

**Expected:**
- The record is tier 4 and "Waiting for Approval".

### TIER-08 — USD total just above EUR 5,000 is tier 2 (S-19)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The interactive API docs, acting as Requester.

**Steps:**
1. Raise a USD request with unit price 5,434.00 and read it.
2. Raise a USD request with unit price 5,435.00 and read it.

**Expected:**
- USD 5,434.00 is EUR 4,999.28 and is tier 1.
- USD 5,435.00 is EUR 5,000.20 and is tier 2.

### TIER-09 — Tier 1 request is ordered with no approval (S-21)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Click "New purchase requisition" and fill in a unique "Requirement", "Entity" "ASL Airlines (Ireland) Ltd", a "Cost centre", "Purchase category" "IT" and "Required by" 30 days ahead.
2. Add 1 "Meeting room video bar" (EUR 2,900.00) and click "Submit request".
3. Open the record.
4. Sign out, sign in as Budget Holder and look in "My tasks".

**Expected:**
- The request is classified against the budget and ordered in the same step: its status is "Processed".
- The history shows no approval by the Budget Holder.
- It is not in the Budget Holder's "My tasks".

### TIER-10 — Tier 2 request is ordered with no approval (S-22)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Raise a requisition as in TIER-09 but with 4 "MacBook Pro 14" (M4)" (EUR 9,800.00) and submit it.
2. Open the record.
3. Sign out, sign in as Budget Holder and look in "My tasks".

**Expected:**
- The status is "Processed" and the history shows no Budget Holder approval.
- It is not in the Budget Holder's "My tasks".

### TIER-11 — Tier 3 request waits in the Budget Holder's tasks (S-23)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Raise a requisition with 20 "MacBook Pro 14" (M4)" (EUR 49,000.00) and click "Submit request".
2. Note its PR- number and click "Sign out".
3. Sign in as "Budget Holder" and find the number in "My tasks".

**Expected:**
- The request is listed with value EUR 49,000.00 and next step "Approve".
- The record shows "Waiting for Approval" and "Current owner" "Budget Holder".

### TIER-12 — Tier 4 request waits in the Budget Holder's tasks (S-24)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Raise a requisition with 61 "MacBook Pro 14" (M4)" (EUR 149,450.00) and click "Submit request".
2. Sign out and sign in as "Budget Holder".
3. Find the request in "My tasks" and open it.

**Expected:**
- The request is listed with value EUR 149,450.00.
- It shows "Waiting for Approval" with the Budget Holder's approval panel.

### TIER-13 — Retrospective request of tier 1 value goes to Procurement (S-32)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Click "New purchase requisition".
2. In "Requisition type" choose "Retrospective (already purchased)".
3. Fill in the required fields, including "Business reason" and "Invoice", with 1 "Meeting room video bar" (EUR 2,900.00).
4. Click "Submit request".
5. Sign out, sign in as "Procurement" and find the request in "My tasks".

**Expected:**
- The request is not ordered automatically: it is in Procurement's "My tasks", marked "Retrospective", with status "In Ordering".

### TIER-14 — Retrospective request of tier 3 value goes to Procurement, not the Budget Holder (S-33)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Requester, on "My requests".

**Steps:**
1. Raise a requisition with "Requisition type" "Retrospective (already purchased)", the required "Business reason" and "Invoice", and 20 "MacBook Pro 14" (M4)" (EUR 49,000.00). Submit it.
2. Sign in as "Procurement" and look in "My tasks".
3. Sign in as "Budget Holder" and look in "My tasks".

**Expected:**
- The request is in Procurement's "My tasks" with status "In Ordering".
- It is not in the Budget Holder's "My tasks".

### TIER-15 — Budget Holder's own request goes to Procurement (S-34)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Budget Holder, on "My tasks".

**Steps:**
1. Click "New purchase requisition", raise 20 "MacBook Pro 14" (M4)" (EUR 49,000.00) with a unique title and click "Submit request".
2. Look in the Budget Holder's "My tasks".
3. Sign in as "Procurement", find the request in "My tasks" and open it.

**Expected:**
- The request is not in the Budget Holder's "My tasks".
- It is in Procurement's "My tasks" with status "In Ordering".
- The history reads "Raised by the budget holder who funds it, so it needs no separate approval. Sent to Procurement to be sourced."

### TIER-16 — Budget Holder's own tier 1 request goes to Procurement instead of auto-ordering (S-35)
- **Status:** Draft
- **Priority:** High
- **Criticality:** Critical
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** Signed in as Budget Holder, on "My tasks".

**Steps:**
1. Raise a requisition with 1 "Meeting room video bar" (EUR 2,900.00) and click "Submit request".
2. Sign in as "Procurement" and find it in "My tasks".

**Expected:**
- The request is not ordered automatically: it is with Procurement, status "In Ordering", with no purchase order.

## Notes for automation
- Confirmed in the live app (0.1.3): catalogue list prices; "Requisition type" options "New" and "Retrospective (already purchased)"; retrospective adds required "Business reason" and "Invoice" and makes "Required by" optional; the "Retrospective" mark and "In Ordering" on seeded records; the budget-holder-own-request history sentence on a seeded record.
- The raise form shows no price, total, tier or currency. The record page seen (PR-2026-1070) shows the value but no tier label. The record's tier and status come from the API answer.
- TIER-04: the requirement contradicts itself. The closing summary says "EUR 25,000 and above goes to the Budget Holder"; the tier table lists tier 2 as "EUR 5,000 - 25,000" and the plan (S-15) and the app's own reference data (tier 2 ceiling 25,000, auto-approved) put exactly 25,000 in tier 2.
- Not confirmed: creating records through the screen or API (nothing was submitted), and the statuses that follow.
