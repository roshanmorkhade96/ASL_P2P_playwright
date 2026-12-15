# Exploration notes: prices and high-priority flows, release 0.1.3 (2026-12-15)

Source: live app https://p2p.dnt.publicvm.com, with the user's permission to create records on the shared demo data
(drafts, submit, approve, return, resubmit, decline, out of office, award, issue a PO, acknowledge a PO, try a
duplicate invoice). Complements `2026-12-09-p2p-0.1.3.md` (read-only). Everything below was observed on screen on
15 Dec 2026 (clock about 10:45 to 11:00 in the app). Titles of created records start with "QA auto <HH:MM>"; the
time label in some titles is a few minutes off the real time because the exploring agent had no clock.

## 1. Where the value of a requisition comes from

The form shows no price, but the **saved record** (draft or submitted) does: total at the top, a "Total" row, each
line's amount, and "<unit price> each" under a line whose quantity is not 1.

- Every catalogue item has a fixed unit price in euro. The line total is quantity x unit price. The total of the
  requisition is the sum of the line totals.
- **Quantity accepts decimals** (up to three were tried: 2.5, 0.333, 431.015, 0.015, 0.005). 0.333 x 1,100 = 366.30 exactly.
- **The entity sets the currency.** "ASL Airlines UK Ltd · ASLUK" shows everything in sterling: unit price = euro
  price / 1.17, rounded to the cent (Desk 680 / 1.17 = £581.20). All other entities seen (Irish) are in euro. Belgian / French
  entities were not exercised.
- **The Budget Holder sees the euro value of a sterling record**: on the record page, panel "Budget Holder · Approve",
  sub-panel "<category> budget", line "This requisition" (£90,086.00 shows "€105,400.62" = x 1.17). The list column "Value" on
  "My tasks" keeps the sterling figure ("£90,086.00"). The panel's "Pending" figure also counts the euro value.
- **Cost centre and GL accounts.** Picking a catalogue item fills a disabled "GL account" and may move the cost centre
  by itself. On save the server refuses a cost centre that cannot charge a line's GL account: toast "GL account 613000
  is not valid for cost centre DUB-ADM." (also 640200 for DUB-MKT, 635100 for DUB-CRW). Rule of thumb that worked: choose all
  lines from one category and do not touch the cost centre (the last pick sets it). Observed combinations that saved:
  IT items (GL 613000 and 613500) on DUB-ITS; Facilities (618000) on DUB-ADM; Professional services (630100) and People &
  training (625100) together on DUB-HRP; Travel (640200) on DUB-CRW; Marketing (635100) on DUB-MKT; Office (620100) on
  EMA-ADM (UK) and DUB-ADM. Office items after IT items moved the cost centre to DUB-ADM and the IT lines then failed on save.
- Supplier on the auto-created order follows the category: IT items -> CloudDock Aviation IT; Marketing -> Northlight
  Communications (others not tried). The toast names the supplier.

## 2. Price table (euro, Irish entity; GBP = euro / 1.17 rounded to the cent)

| Category (GL) | Catalogue item | Unit | EUR | GBP (UK entity) |
|---|---|---|---|---|
| IT (613000) | MacBook Pro 14" (M4) | ea | 2,450.00 | |
| IT (613000) | MacBook Air 13" (M4) | ea | 1,450.00 | |
| IT (613000) | Windows laptop — standard build | ea | 1,180.00 | |
| IT (613000) | Monitor — 27" 4K | ea | 420.00 | |
| IT (613000) | Laptop docking station | ea | 210.00 | |
| IT (613000) | Headset — noise cancelling | ea | 180.00 | |
| IT (613000) | Mobile handset — corporate | ea | 790.00 | |
| IT (613000) | Laptop warranty extension (3 years) | ea | 240.00 | |
| IT (613000) | Network switch — 24 port | ea | 1,100.00 | |
| IT (613000) | Meeting room video bar | ea | 2,900.00 | |
| IT (613500) | Office productivity licence (annual, per seat) | seat | 310.00 | |
| IT (613500) | Collaboration platform licence (annual, per seat) | seat | 185.00 | |
| IT (613500) | Design software licence (annual, per seat) | seat | 640.00 | |
| IT (613500) | Endpoint security licence (annual, per seat) | seat | 95.00 | |
| IT (613500) | ERP named-user licence (annual) | licence | 1,250.00 | |
| IT (613500) | Cargo platform licence (annual, per seat) | seat | 340.00 | |
| Office & consumables (620100) | Desk — sit / stand | ea | 680.00 | 581.20 |
| Office & consumables (620100) | Ergonomic task chair | ea | 420.00 | 358.97 |
| Office & consumables (620100) | Pedestal storage unit | ea | 190.00 | 162.39 |
| Office & consumables (620100) | Stationery pack (quarterly, per site) | pack | 140.00 | 119.66 |
| Office & consumables (620100) | Printer consumables pack | pack | 260.00 | 222.22 |
| Office & consumables (620100) | Office uniform set | set | 180.00 | 153.85 |
| Facilities (618000) | Office cleaning service (monthly) | month | 2,850.00 | |
| Facilities (618000) | Office refurbishment works (per m²) | m2 | 310.00 | |
| Facilities (618000) | LED lighting replacement (per fitting) | ea | 320.00 | |
| Facilities (618000) | HVAC maintenance visit | visit | 980.00 | |
| Facilities (618000) | Access control reader | ea | 540.00 | |
| Facilities (618000) | Waste & recycling service (monthly) | month | 620.00 | |
| Professional services (630100) | Legal advisory (per day) | day | 1,650.00 | |
| Professional services (630100) | External audit support (per day) | day | 1,450.00 | |
| Professional services (630100) | Management consultancy (per day) | day | 1,850.00 | |
| Professional services (630100) | Translation services (per 1,000 words) | 1k words | 120.00 | |
| Professional services (630100) | Contract IT engineer (per day) | day | 720.00 | |
| People & training (625100) | Leadership training programme (per delegate) | delegate | 1,250.00 | |
| People & training (625100) | Compliance e-learning licence (annual, per seat) | seat | 90.00 | |
| People & training (625100) | Recruitment agency fee (per hire) | hire | 4,800.00 | |
| People & training (625100) | Language training (per delegate) | delegate | 680.00 | |
| Travel & logistics (640200) | Crew shuttle rotation | rotation | 62.00 | |
| Travel & logistics (640200) | Crew hotel transfer | transfer | 58.00 | |
| Travel & logistics (640200) | Staff travel booking fee | booking | 28.00 | |
| Travel & logistics (640200) | Courier shipment — documents | shipment | 42.00 | |
| Marketing & communications (635100) | Trade event stand (per event) | event | 12,500.00 | |
| Marketing & communications (635100) | Printed collateral (per 1,000) | 1k units | 480.00 | |
| Marketing & communications (635100) | Digital advertising campaign (monthly) | month | 3,400.00 | |
| Marketing & communications (635100) | Corporate photography (per day) | day | 1,100.00 | |
| any | "Other — not in the catalogue" | | no price (not priced here) | |

45 priced items (the picker has 46 entries including "Other"). Measured on records PR-2026-1096 (IT), 1097 (Office, UK), 1098
(Facilities), 1099 (Professional + People), 1100 (Travel), 1101 (Marketing); GBP column only measured for the six Office
items. Typing part of an item name in the catalogue box and pressing Enter picks it; the names above were unique.

## 3. Recipes for the values the cases need

| Need | Recipe (entity "ASL Airlines (Ireland) Ltd · ASLI" unless stated) | Result seen |
|---|---|---|
| Tier 1, about €3,000 | IT, "Meeting room video bar" x 1 | €2,900.00, auto-approved, PO issued to CloudDock Aviation IT (PR-2026-1102) |
| Tier 3, about €20,000 | IT, "MacBook Pro 14" (M4)" x 8 | €19,600.00, auto-approved (seen on resubmit of PR-2026-1104) |
| Tier 3, about €40,000 | IT, "MacBook Pro 14" (M4)" x 16 | €39,200.00, Waiting for Approval (Budget Holder) |
| Exactly €25,000.00 | Marketing & communications, "Trade event stand (per event)" x 2 | €25,000.00, auto-approved, PO to Northlight Communications (PR-2026-1107) |
| Exactly €25,000.01 | Travel & logistics: "Crew hotel transfer" x 431.015 (€24,998.87) + "Crew shuttle rotation" x 0.015 (€0.93) + "Courier shipment — documents" x 0.005 (€0.21) | €25,000.01, Waiting for Approval (PR-2026-1108) |
| About £90,000 | Entity "ASL Airlines UK Ltd · ASLUK", Office, "Desk — sit / stand" x 155 | £90,086.00 (= €105,400.62), Waiting for Approval (PR-2026-1109) |

Why €25,000.01 needs fractions: every whole-euro combination of the catalogue is a multiple of €5 or €2, so a total ending in 1 cent
only comes from fractional quantities. All three quantities above give exact cents (no rounding involved), which keeps the
sum identical whether the app rounds per line or once. €25,000.00 is reachable with whole quantities (other examples:
10 x MacBook Pro + 1 Office productivity licence + 2 Endpoint security licences = 24,500 + 310 + 190).

## 4. Flows as observed

### Raising and saving
- "Save draft" success toast: "Requisition saved as draft" / "The draft is saved in your tasks." Draft row on "My requests": status "Draft", next step "Submit →". Record page for a draft: current owner Requester, buttons "Edit requisition" and "Submit request".
- Submit toasts: tier 1-2: "Requisition approved automatically — purchase order issued" / "Approved on submission, no approver required. Purchase order PO-REQ-2026-nnnn issued to <supplier>." Over €25,000: "Requisition submitted for approval" / "Now with the Budget Holder." Retrospective: "Retrospective request sent to Procurement" / "Raised after the purchase. Sent to Procurement to put an order behind it." Budget Holder's own request: "Requisition sent to Procurement" / "Raised by the budget holder who funds it, so it needs no separate approval. Sent to Procurement to be sourced."
- Two "Submit request" buttons exist when a draft record page is open behind the dialog (page and dialog): scope the locator to the dialog.
- Auto-approved record (PR-2026-1102): status "Processed", chip "PO-REQ-2026-1102", current owner Supplier, classification tag "Budgeted" (set from the live budget position), link "View / print purchase order"; history "Draft created", "Submit request" (text "Approved on submission, no approver required. ...").
- Requester list after auto-approval: status "Processed", next step "In progress".
- Retrospective record (PR-2026-1110): Requester list marker "Retrospective", status "In Ordering", "Required by" "—". The Budget Holder's "Pending your action" does not list it, his "Purchase requisitions" register does; Procurement "My tasks" lists it with "Select supplier →".

### Budget Holder approval, return, decline
- Panel "Budget Holder · Approve": sub-panel "<category> budget" (badge "Fits within budget" / "Exceeds budget"; "Remaining now", "This requisition", "After approval", note "Annual budget €600,000.00 for IT."), group "Budget classification*" with radios "Budgeted" / "Not budgeted" (both match a "Budgeted" name search: use an exact name), "Comment" box (accessible name is its placeholder "Required to return or decline — visible to the Requester"), buttons "Approve", "Return for changes", "Decline".
- "Approve" and "Decline" disabled until a classification is chosen, even with a comment typed. "Return for changes" enabled from the start. Approve with no comment is accepted.
- Approve (Budgeted, comment "Funded from FY budget") on PR-2026-1103: toast "Requisition approved" / "Approved as budgeted."; status "In Ordering", current owner Procurement, tag "Budgeted"; History "Approved" by Budget Holder with "Budgeted. Funded from FY budget"; no action panel for the Budget Holder afterwards.
- Budget panel before / after that approval: Pending €974.3k -> €935.1k (-39.2k); "IT: €390.3k of €600.0k remaining" -> "€351.1k" (-39.2k); IT "waiting for approval" €365.1k -> €325.9k; Committed "€1.8m" -> "€1.9m" (rounded to 0.1m, so a 39.2k change is often invisible); "Available budget" stayed "€2.2m of €4.0m". The pending figure included the euro value of a sterling request (974.3k = 687.1k + 4 x 39.2k + 25.0k + 105.4k).
- Return with empty comment: red toast "Add a comment before returning the request."; status stays "Waiting for Approval". Return with "Please reduce the quantity": toast "Requisition returned to the requester" (text = the comment); status "Returned for changes", owner Requester; History event "Return for changes" by Budget Holder with the comment.
- Requester on a returned record: panel "Budget Holder returned your requisition for changes" / "Reason: <comment>", box "Reply to Budget Holder (optional)", buttons "Edit requisition" and "Resubmit". "Edit requisition" opens the dialog "Edit PR-2026-nnnn" (footer "Add attachment", "Save changes", "Save and resubmit"). After "Save and resubmit" with quantity 8 (€19,600.00): auto-approved, PO issued to CloudDock Aviation IT, status "Processed", owner Supplier, History "Resubmit" by Requester with the "Approved on submission" text.
- Decline with empty comment (classification chosen): toast "Add a comment before declining the request." Decline with "Not needed this year" + "Not budgeted": toast "Requisition declined" / "Declined; classified as not budgeted."; chip "Cancelled", tag "Not budgeted", owner "Nobody — all done", History "Declined" by Budget Holder ("Not budgeted. Not needed this year"). Budget Holder register row: "Cancelled" / Budget "Not budgeted". Requester list row (PR-2026-1105, 1108, 1109): status "Cancelled", next step **"Declined"** (the known defect, confirmed).
- Second approval: after the approval the record has no action panel, so a second attempt cannot be made from the screen.
- The Budget Holder's own request (PR-2026-1112, 16 x MacBook Pro): toast "Requisition sent to Procurement"; status "In Ordering", owner Procurement, tag "Budgeted" auto-set ("IT budget: €61,530.00 remaining · within budget"); not in his "Pending your action"; Procurement "My tasks" shows it with "Select supplier →"; History text "Raised by the budget holder who funds it, so it needs no separate approval. Sent to Procurement to be sourced."

### Out of office (Budget Holder -> Procurement)
- Side menu "Out of office" -> dialog "Out of office": "Who will cover for you?" (CFO default; CFO, Procurement, SSC/AP, Treasury, Receiver; the select has no accessible name), "First day away" (today, DD-MM-YYYY), "Last day away" (today + 7), "Note for the person covering (optional)", "Cancel", "Turn on out of office".
- After turning on: toast "Out of office set" / "Procurement will cover your work until 22 Dec 2026."; side-menu button reads "Out of office On"; banner "You're out of office until 22 Dec 2026. Procurement is covering your work." with button "Change or end".
- Procurement "My tasks" then: banner "You're covering for Budget Holder until 22 Dec 2026. Their work is in your tasks.", toast "You're now covering for the Budget Holder" / "Budget Holder is out of office until 22 Dec 2026. Their work is now in your tasks.", the Budget Holder's waiting requisitions listed with "Approve →" (pending count went 13 -> 25), and the budget panel ("Available budget", "Committed", ...) is shown.
- Procurement approving PR-2026-1106 under cover: toast "Requisition approved" / "Approved as budgeted."; In Ordering, owner Procurement; History "Approved" by "Procurement for Budget Holder": "Budgeted. (On behalf of the Budget Holder, who is out of office.)"
- Ending: Budget Holder "Change or end" -> dialog with extra buttons "I'm back — end out of office", "Save changes", "Cancel". After ending: toast "Welcome back" / "Your work comes straight to you again."; button back to "Out of office". Cover was ended in this session; Procurement's tasks lost the banner and the "Approve →" rows.

### Sourcing
- Procurement "Select supplier" dropdown on PR-2026-1103: 11 suppliers (AerLynx Cargo Systems, Atlantic Crew Mobility, BrightPath Training, Brussels RampWorks, CloudDock Aviation IT, Harbour Office Supplies, Lumière Aviation Services, Manche Engine Analytics, Meridian Advisory Partners, Northbank Aero Parts, Northlight Communications). Canal ColdChain and SkyBridge ULD Services are not offered. Button "Select supplier" disabled until a supplier is chosen.
- After "Select supplier" (CloudDock): toast "Supplier selected" / "Now with the Procurement."; status still "In Ordering"; Supplier field "CloudDock Aviation IT"; panel "Procurement · Issue purchase order" with "Authorised", "CloudDock Aviation IT", "SUP-005 · Approved", text "Authorised for selection, purchase order and payment. Bank details are verified and the supplier is set up to be paid."; History "Select supplier" by Procurement.
- "Issue purchase order": toast "Purchase order issued" / "Now with the Supplier."; chip "PO-REQ-2026-1103", status "Processed", owner Supplier; History "Issue purchase order".
- A Procurement-raised €2,900 request (PR-2026-1111) is auto-approved the same way (PO to CloudDock Aviation IT); a Requester opening it gets only "You don't have access to this item." (persistent). The same text flashes for a moment while any record loads (also for own records), so assert after loading.

### Supplier portal
- "My purchase orders" for CloudDock after the order was issued: row with "Acknowledgement" "Awaiting acknowledgement", "Status" "Processed", next step "Acknowledge PO →". AerLynx Cargo Systems (2 orders: PO-REQ-2026-1052, 1054) does not list the CloudDock orders.
- Panel "Supplier · Acknowledge PO": "Response" select (no accessible name; "Accept order", "Request a change", "Decline order"), "Expected Date of Delivery" (box placeholder DD-MM-YYYY), "Note (optional)", button "Acknowledge PO". Empty date: toast "Enter the expected date of delivery as YYYY-MM-DD." Date 14-12-2026 (yesterday): **accepted** (toast "Purchase order acknowledged" / "Now with the Receiver.") - contradicts ACK-05. Date 29-12-2026 on another order: same toast. Afterwards: row "Acknowledged", next step "Awaiting Receiver", order page owner "Receiver", no acknowledge panel, supplier "Audit trail" shows only "Acknowledge PO - Supplier" (no date, no note). Procurement's record history shows the same entry without the date. The date appears on the printed order: "Expected date of delivery" "29 Dec 2026" "Confirmed by the supplier when accepting the order".
- Submit invoice panel: "Invoice number" (accessible name is the placeholder "INV-REQ-2026-<digits>"), per line "Quantity invoiced" (defaults to received) and "Unit price (€)" (defaults to 0). With price 0: toast "Enter a positive quantity and unit price for every invoice line."
- Duplicate invoice number: Atlantic Crew Mobility has PO-REQ-2026-1082 (Invoice received, invoice "INV-1082" in "My invoices") and PO-REQ-2026-1055 (Goods received, 560 delivered, "Submit invoice →"). Typing "INV-1082" on 1055 with unit price 58: toast "This supplier invoice number is already linked to another commitment." and the order stays at "Goods received" (nothing changed). AerLynx Cargo Systems had no invoice number under "My invoices" (only PO-REQ-2026-1054, "Submit invoice →"). On 1054 I typed Lumière's seeded number "INV-LUM-2209" with unit price 100: it was **accepted** ("Invoice submitted" / "Now with the SSC/AP."), 1054 is now "Invoice received". So the duplicate check is per supplier, not global.

## 5. Records created (shared demo data)

| Record | Title (as created) | State now |
|---|---|---|
| PR-2026-1096 | QA auto 10:00 price probe MacBook | Draft, 16 IT lines, €13,740.00 (Requester) |
| PR-2026-1097 | QA auto 10:46 UK office prices | Draft, UK, 6 Office lines, £2,470.09 (Requester) |
| PR-2026-1098 | QA auto 10:48 facilities prices | Draft, €5,620.00 (Requester) |
| PR-2026-1099 | QA auto 10:50 professional services prices | Draft, €12,610.00 (5 Professional + 4 People lines) (Requester) |
| PR-2026-1100 | QA auto 10:52 travel and marketing prices | Draft, 4 travel lines, €190.00 (Requester) |
| PR-2026-1101 | QA auto 10:55 marketing prices | Draft, €16,746.30 (0.333 day photography) (Requester) |
| PR-2026-1102 / PO-REQ-2026-1102 | QA auto 10:58 tier 1 video bar | Processed, €2,900.00, CloudDock; acknowledged with a past date (14 Dec 2026) |
| PR-2026-1103 / PO-REQ-2026-1103 | QA auto 10:50 approve and order chain | Approved Budgeted, awarded to CloudDock, PO issued, acknowledged (29 Dec 2026), €39,200.00 |
| PR-2026-1104 / PO-REQ-2026-1104 | QA auto 10:51 return and resubmit | Returned, edited to 8, auto-approved, Processed, €19,600.00, PO to CloudDock (awaiting acknowledgement) |
| PR-2026-1105 | QA auto 10:52 decline | Cancelled (declined, Not budgeted) |
| PR-2026-1106 | QA auto 10:53 cover approve | In Ordering, approved by Procurement under cover, waiting for "Select supplier" |
| PR-2026-1107 / PO-REQ-2026-1107 | QA auto 10:54 exactly 25000 trade event | Processed, €25,000.00, PO to Northlight Communications (awaiting acknowledgement) |
| PR-2026-1108 | QA auto 10:55 exactly 25000.01 travel | Cancelled (declined, comment "QA cleanup after exploration"), was €25,000.01 |
| PR-2026-1109 | QA auto 10:56 UK GBP 90000 desks | Cancelled (declined, same comment), was £90,086.00 |
| PR-2026-1110 | QA auto 10:57 retrospective 39200 | Retrospective, In Ordering, waiting for "Select supplier" (Procurement) |
| PR-2026-1111 / PO-REQ-2026-1111 | QA auto 10:56 procurement own request | Processed, €2,900.00, raised by Procurement, PO to CloudDock (awaiting acknowledgement) |
| PR-2026-1112 | QA auto 10:58 budget holder own request | In Ordering, raised by the Budget Holder, waiting for "Select supplier" |

(The title time labels were guessed; the app clock showed 10:44 to 11:00.)
Changes to seeded data: PO-REQ-2026-1054 (AerLynx Cargo Systems) was invoiced ("INV-LUM-2209") and is now "Invoice received". Out of office was set and ended; it is off.
Open "Select supplier" items left in Procurement's queue: PR-2026-1106, 1110, 1112.

## 6. Surprising or contradicting the cases

1. ACK-05 (past expected date is refused) fails: yesterday's date was accepted. Not one of the 23 selected cases; it was not changed.
2. The refusal text for an empty expected date says "YYYY-MM-DD" but the box expects "DD-MM-YYYY".
3. Duplicate invoice numbers are refused only within one supplier; a number used by another supplier is accepted. The pack says "This supplier invoice number is already linked to another commitment." which matches a per-supplier rule.
4. The supplier portal's audit trail and the Procurement history show "Acknowledge PO" without the expected date or note.
5. The Requester sees "Budget classification: Budgeted" on an auto-approved record, and the history of the budget holder's own request is visible to Procurement (BUD-09, VIS-11 are separate known defects).
6. Mixed-category lines can be saved only on a cost centre that can charge every GL account; the form's automatic cost-centre move can silently pick one that the server then refuses.
7. Each list row exists twice in the page (desktop table + hidden mobile card), so text locators on a title are ambiguous.
8. The Budget Holder's "Committed" figure is shown in millions (€1.8m -> €1.9m), so a single requisition rarely moves it visibly. Use "Pending" and the category "remaining" figures (shown in thousands).
9. A freshly loaded record page shows "You don't have access to this item." for a moment before the data arrives; a Requester opening a foreign record keeps seeing it.
10. An accepted "Return for changes" with no classification works (button always enabled); "Approve" and "Decline" need a classification.

## 7. Not done

- The Budget Holder's "My tasks" tab "All" was not checked for the draft (RQN-17); only his "Purchase requisitions" register (no drafts).
- After the resubmit at €19,600 (RET-05) the Budget Holder's queue was not re-read.
- Belgian / French entity currency, the other GBP prices, "Request a change" / "Decline order" acknowledgements and the SRC-04 quote refusal were not exercised.
- Files created by the browser tool in the repository: `dlg.yml` at the repository root (a snapshot file saved by mistake; delete it) and a set of snapshot files under `.playwright-mcp/`.
