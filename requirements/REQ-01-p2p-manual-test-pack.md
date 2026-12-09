# REQ-01 — Procure-to-Pay demo: manual test pack

- **Source:** "Procure-to-Pay demo — manual test pack.pdf", Dec 9, 2026, author Bhavya Shah (21 pages)
- **Captured:** 2026-12-09, text transcribed from the PDF supplied in chat
- **Release:** 0.1.3 · App https://p2p.dnt.publicvm.com · API https://api-p2p.dnt.publicvm.com

> Case-ID mapping used in `test-cases/`: the pack's `REQ-xx` → `RQN-xx`, `PO-xx` → `ACK-xx`, `INV-xx` → `IVC-xx`
> (`PO`, `INV` are the app's own record prefixes; `REQ` is the requirement-ID prefix). Every other pack ID is kept.

## How to use this pack

Sign in at `/login` by picking a role; there is no password. Four roles are available. The others exist in the
backend but are switched off for the demo, so any step they own cannot be driven from the screen.

| Role | Signs in as | Owns |
|---|---|---|
| Requester | Requester | Raising requisitions, resubmitting returned ones |
| Budget Holder | Budget Holder | Approving, returning, declining; the budget classification |
| Procurement | Procurement | Selecting a supplier, issuing the purchase order |
| Supplier | Supplier + a supplier name | The supplier portal: acknowledging orders, submitting invoices |

**The data resets.** Everything is held in memory, so every backend restart — including every deployment — puts
the data back to the seed. Finish a scenario in one sitting, and re-check an ID before continuing a test after a
break. A tester can force a reset with `POST https://api-p2p.dnt.publicvm.com/api/reset`.

**Dates move with the clock.** Seeded dates are set relative to the day you open the app, so "required by" dates,
ageing and the overdue counts differ from one day to the next. Never raise a defect because a date in this pack
does not match the screen exactly.

Run each case in the order given within its section; several build on the one before. Record the requisition
number (for example PR-2026-1070) in the Result column. Test in Chrome at 1440px unless the case says otherwise.

A defect report should carry: the role signed in, the record number, what you did, what you expected, what
happened, and the time (the demo keeps an audit trail you can match against).

## Sign-in, roles and navigation

Each role gets a different landing page and a different sidebar. A role typing the address of a page it does not
own is sent back to its own landing page rather than shown an error.

| ID | Steps | Expected result |
|---|---|---|
| SGN-01 | Open /login, choose Requester, continue | Lands on a page headed **My requests**. The sidebar offers My requests and New purchase requisition only — no registers, no suppliers |
| SGN-02 | Sign in as Budget Holder | Lands on My tasks. Sidebar: My tasks, New purchase requisition, My requests, Purchase requisitions, Out of office |
| SGN-03 | Sign in as Procurement | Lands on My tasks. Sidebar adds Purchase orders, Contracts and Suppliers |
| SGN-04 | Choose Supplier and continue without picking a supplier | Cannot continue; the form asks for the supplier first |
| SGN-05 | Sign in as Supplier, supplier AerLynx Cargo Systems | Lands on the supplier portal, not the internal app. No internal sidebar anywhere on the page |
| SGN-06 | As Requester, type /app/po in the address bar | Redirected to the Requester landing page. No purchase-order register, no error page |
| SGN-07 | As Requester, type /app/suppliers | Same: redirected to the landing page |
| SGN-08 | As Budget Holder, type /app/pr | The Purchase requisitions register opens — this role does own it |
| SGN-09 | Signed in, press F5 | The session survives; the same page reloads without returning to login |
| SGN-10 | Open the same site in a second browser tab | The new tab asks you to sign in. A session belongs to one tab |
| SGN-11 | Click the sign-out icon, top right | Returns to /login. Pressing Back does not reopen the workspace |
| SGN-12 | Sign in, switch the theme with the moon icon, reload | The chosen theme survives the reload. Text stays legible in both themes on every page you visit |
| SGN-13 | As Supplier, type /app/workspace | Sent back to the supplier portal |

## Raising a requisition

Sign in as Requester and use New purchase requisition. The form opens as a centred dialog. Required fields carry a
red asterisk; the dialog refuses to save and shows the message in a red toast, top right.

Two behaviours are deliberate and often mistaken for defects. The catalogue follows the **purchase category**, not
the cost centre: items for the chosen category are always listed, with everything else grouped under "Other
categories". And picking an item whose GL account the selected cost centre cannot charge **moves the cost centre**
to one that can.

| ID | Steps | Expected result |
|---|---|---|
| REQ-01 | Open the form and press Save without filling anything | Refused with "Enter a requisition title." Nothing is created |
| REQ-02 | Enter a title only, press Save | Refused with "Select a cost centre." |
| REQ-03 | Fill title and cost centre, leave Required by empty, Save | Refused with "Enter the required-by date." |
| REQ-04 | Fill the header, add a line, leave its description empty, Save | Refused with "Name the item you are buying, or choose one from the catalogue." |
| REQ-05 | Fill the header, delete every line, Save | Refused with "Add at least one line item." |
| REQ-06 | Choose entity ASL Airlines UK Ltd | The currency switches to GBP by itself, and any catalogue line already added is repriced in sterling |
| REQ-07 | Choose an Irish, Belgian or French entity | The currency switches to EUR |
| REQ-08 | Open the entity picker and type in its search box | All 48 group companies are searchable. The four airline entities are listed first; the rest sit under "Other group companies" |
| REQ-09 | Pick a company from "Other group companies" | No cost centre is offered for it, so a requisition cannot be raised against it |
| REQ-10 | Set category IT & software, open the catalogue cell | IT items are listed first; items from other categories appear under "Other categories" |
| REQ-11 | Pick a catalogue item whose GL the chosen cost centre cannot charge | The cost centre changes by itself to one that can. No error |
| REQ-12 | Pick a catalogue item | Description, unit, GL account and unit price fill in. The price is shown in the requisition's currency |
| REQ-13 | Change the quantity on a line | The line total and the requisition total both update immediately |
| REQ-14 | Add a second line, then remove it with the row's remove control | The line goes and the total drops by that line's value |
| REQ-15 | Choose Other in the catalogue cell and type your own description | The line is accepted. It carries no price, so it adds nothing to the total — see Known limitations |
| REQ-16 | Set Priority to High and save | The requisition shows a High priority marker in every list it appears in |
| REQ-17 | Save without submitting (the Save draft route) | The requisition is created in Draft and appears under My requests. No approver sees it |
| REQ-18 | Reopen that draft, change the title and the quantity, save | Both changes stick. The record stays in Draft |
| REQ-19 | Reopen the draft and submit it | The status changes from Draft and the draft can no longer be edited |
| REQ-20 | Set Request type to Retrospective (already purchased) | The Required by field is replaced by "Already received", and justification and an attachment become mandatory |
| REQ-21 | Save a Retrospective with no justification | Refused with "Provide a justification for this retrospective requisition." |
| REQ-22 | Add the justification but no attachment, save | Refused with "Attach the invoice for the purchase already made." |
| REQ-23 | Submit a Retrospective worth under €5,000 | It goes to Procurement, not to an approver and not to an automatic order. The toast reads "Retrospective request sent to Procurement" |

## Budget check and classification

Only the Budget Holder sees budget figures. The Requester raises the need; funding is the approver's decision, so
no allocation, availability or classification appears on a Requester's screen.

The classification is **Budgeted** or **Not budgeted**, and the Budget Holder must choose one before the first
approval or decline goes through. It is advisory: an over-budget request is never blocked.

| ID | Steps | Expected result |
|---|---|---|
| BUD-01 | Sign in as Budget Holder and read the panel beside My tasks | Shows the available budget for the financial year, and committed, pending and after-approval figures, then a bar per category |
| BUD-02 | Compare the panel's "pending" figure with the total of the requisitions awaiting you | They agree. The pending figure counts what is waiting on an approver, not what is already ordered |
| BUD-03 | Approve one requisition, return to My tasks | Committed rises by that value and pending falls by the same amount |
| BUD-04 | Open a requisition awaiting you and press Approve without choosing a classification | Refused with "Select whether this requisition is budgeted or not budgeted." The record does not move |
| BUD-05 | Choose Budgeted and approve | The record moves on, and its Budget column reads Budgeted in the register |
| BUD-06 | Open another, choose Not budgeted, approve | Accepted. Nothing blocks an unbudgeted approval |
| BUD-07 | Decline a requisition without choosing a classification | Refused the same way. A decline is classified too |
| BUD-08 | Open the record's history after BUD-05 | The approval event names the classification, for example "Budgeted." alongside your comment |
| BUD-09 | Sign in as Requester and open one of your own requisitions | No budget figures and no Budget column anywhere. The register shows no budget panel |
| BUD-10 | Sign in as Procurement and open the requisition register | The Budget column is present — Procurement reads the decision that was taken, but sees no budget panel |
| BUD-11 | As Budget Holder, approve a requisition that exceeds its category's remaining budget | It is allowed through. The figures go negative or the bar fills; nothing refuses it |
| BUD-12 | As Budget Holder, open My tasks and look for a Budget column in the table | There is none. The panel beside the table carries the figures; the column was removed in the current release |

## Approval routing by value

The tier is worked out from the requisition total in euros, every time it is read; it is never stored. A band runs
from its floor **exclusive** to its ceiling **inclusive**, so exactly €25,000 is tier 2 and one cent more is tier 3.

| Tier | Value in euros | Who approves |
|---|---|---|
| 1 | up to €5,000 | Nobody. Approved on submission and the order is raised in the same step |
| 2 | over €5,000 to €25,000 | Nobody. Same as tier 1 |
| 3 | over €25,000 to €100,000 | Budget Holder |
| 4 | over €100,000 | Budget Holder |

A requisition raised in sterling or dollars is converted before the tier is read, at £1 = €1.17 and $1 = €0.92. A
**Retrospective** request goes straight to Procurement, whatever it is worth. Nobody approves their own request.

| ID | Steps | Expected result |
|---|---|---|
| APR-01 | As Requester, submit a requisition totalling about €3,000 | Approved on submission. The toast says the purchase order was issued, and the record is at Processed with a PO number |
| APR-02 | As Requester, submit one totalling about €20,000 | Same as APR-01. No approver is involved |
| APR-03 | Build a line totalling exactly €25,000 and submit | Still auto-approved. €25,000 is the top of tier 2 |
| APR-04 | Build a line totalling €25,000.01 and submit | Goes to the Budget Holder. Status reads Waiting for Approval |
| APR-05 | Submit a requisition of about €40,000, then sign in as Budget Holder | It is on My tasks under Pending your action, with Approve → as the next step |
| APR-06 | Approve it | Status moves to In Ordering and the current owner becomes Procurement |
| APR-07 | Sign in as Procurement and open My tasks | The approved requisition is in the list with Select supplier → as the next step |
| APR-08 | Submit a requisition of about €150,000 (tier 4) and approve it as Budget Holder | One approval is enough. It reaches Procurement exactly as the tier 3 one did — it must not stop at a second approver |
| APR-09 | As Budget Holder, raise a requisition of about €40,000 yourself and submit it | It does not appear in your own approval queue. It goes straight to Procurement, classified from the live budget position |
| APR-10 | Open that record's history | The entry explains it was raised by the budget holder who funds it, so it needed no separate approval |
| APR-11 | As Budget Holder, raise and submit one worth about €2,000 | Tier 1 behaviour applies as usual: approved on submission, order raised |
| APR-12 | As Requester, raise a requisition for ASL Airlines UK Ltd worth £90,000 and submit | £90,000 is about €105,300, so it is tier 4 and goes to the Budget Holder. Do not expect the £100,000 line to be the boundary |
| APR-13 | Submit a Retrospective requisition worth €1,000 | It is sent to Procurement to have an order put behind it, whatever its value. It is never auto-ordered and never queued with an approver |
| APR-14 | As Budget Holder, open a requisition that is waiting for you and approve it twice (approve, then go back) | The second attempt is refused. One approval per role per round |
| APR-15 | As Procurement, open a requisition still waiting for the Budget Holder | You can read it in full, but no action button is offered. It is read-only until the approval lands |

## Return, resubmit and decline

An approver has three answers: approve, return for changes, or decline. Both return and decline demand a comment,
because the requester has to be told why.

A returned requisition becomes editable again and belongs to the person who raised it. A declined one is shown as
**Cancelled** and is the end of the road — there is no reopen and no clone.

| ID | Steps | Expected result |
|---|---|---|
| RET-01 | As Budget Holder, open a requisition awaiting you and press Return with no comment | Refused with "Add a comment before returning the request." |
| RET-02 | Add a comment and return it | Status becomes Returned for changes. It leaves your task list |
| RET-03 | Sign in as the Requester who raised it | It is on their list with Resubmit offered, and your comment is readable in the record |
| RET-04 | As a different Requester-side role, try to act on that returned record | No action is offered. Only the person who raised it can change it |
| RET-05 | Edit the returned requisition — change a quantity so the total drops below €25,000 — and resubmit | The tier is recalculated on the new total: it auto-approves rather than going back to the Budget Holder |
| RET-06 | Return another requisition, edit nothing, resubmit it | It goes back to the Budget Holder and appears as a fresh item in their queue |
| RET-07 | After RET-06, approve it as Budget Holder | Allowed. The earlier return does not count as an approval already given |
| RET-08 | Open the record history after a return and resubmit | Both events are listed in order, each with its comment, actor role and timestamp |
| RET-09 | As Budget Holder, press Decline with no comment | Refused with "Add a comment before declining the request." |
| RET-10 | Decline with a comment but no budget classification | Refused: the classification is required on a decline as well |
| RET-11 | Decline with both | Status reads Cancelled on every screen — not "Declined" |
| RET-12 | Open the cancelled record as Requester, Budget Holder and Procurement in turn | Readable by all three, editable by none. No action button for any role |
| RET-13 | Look for the cancelled record in Procurement's register | It is listed. Procurement sees what was declined as well as what was approved |

## Sourcing and award

An approved requisition sits at **In Ordering**, owned by Procurement, who choose the supplier. Awarding writes a
12-month supply agreement and signs it, after which the only action left is to issue the order.

Two rules bite here. The supplier must have completed onboarding **and** bank verification, and the award may not
exceed the approved total — a request has to go back for reapproval instead.

| ID | Steps | Expected result |
|---|---|---|
| SRC-01 | As Procurement, open an In Ordering requisition | The action offered is Select supplier. Any quotes on file are shown as read-only cards |
| SRC-02 | Award it to a verified supplier | The supplier is recorded, a supply agreement is created and signed, and the action changes to Issue purchase order |
| SRC-03 | Award to a supplier whose onboarding or bank verification is incomplete | Refused with "The chosen supplier must complete onboarding and bank verification first." |
| SRC-04 | Award to a quote worth more than the approved total | Refused with "Quote exceeds approved commitment. Return and amend the request for reapproval before choosing a supplier." |
| SRC-05 | Award to a quote worth less than the approved total | Accepted, and every line's unit price is scaled down pro-rata so the record totals the quote. Check the line prices and record what you see |
| SRC-06 | Open the supply agreement created by SRC-02 | It runs 12 months from today, shows payment terms in days, a notice date 60 days before the end, and reads as signed |
| SRC-07 | Award a requisition that has a supplier already on it from the catalogue | Allowed without choosing — the catalogue supplier is contracted for that category |
| SRC-08 | Issue the purchase order | A PO number appears, the status becomes Processed, and the supplier acknowledgement is set to pending |
| SRC-09 | Try to edit the requisition after the order is issued | Refused. Only draft and returned requisitions are editable |
| SRC-10 | As Budget Holder, open an In Ordering requisition | Readable, but no action is offered. Sourcing is Procurement's |
| SRC-11 | As Requester, open your own requisition after it has been ordered | Status reads Processed to you. You never see the finance stages that follow |
| SRC-12 | As Procurement, look at the record stepper on an approved requisition | Step 3 reads Sourcing, not "Contract". The seven steps are Requisition, Approval, Sourcing, PO, Goods receipt, Invoice, Payment |

## Purchase order and supplier acknowledgement

An issued order waits on the supplier. They accept it — which means naming an **Expected Date of Delivery** — or
ask for changes, or decline, and the last two demand a comment.

For these cases sign in as Supplier with the name the order was placed with. A supplier only ever sees their own
issued orders.

| ID | Steps | Expected result |
|---|---|---|
| PO-01 | After issuing an order, sign in as that supplier | The order is on the portal with its acknowledgement showing as pending |
| PO-02 | Sign in as a different supplier | That order is not listed. One supplier never sees another's orders |
| PO-03 | Open the order and read it | Line items, quantities, prices, the ordering company, Required by, and the order's terms are all shown |
| PO-04 | Choose Accept order and leave the date empty | Refused with "Enter the expected date of delivery as YYYY-MM-DD." |
| PO-05 | Accept with a date in the past | Refused: the expected date of delivery cannot be in the past |
| PO-06 | Accept with a valid future date | Acknowledgement becomes accepted, and the date shows as Expected Date of Delivery — never "promised date" or "delivery date" |
| PO-07 | Try to acknowledge the same order twice | No acknowledgement action is offered the second time |
| PO-08 | On another order, choose Request changes with no comment | Refused with "Add a comment explaining the response." |
| PO-09 | Request changes with a comment | Recorded against the order, and it goes to Procurement to resolve |
| PO-10 | Sign in as Procurement and open that order | The action offered is Resolve supplier response, and the supplier's comment is readable |
| PO-11 | Resolve it, then sign in as the supplier again | The acknowledgement is back to pending on an order whose contents have not changed — see Known limitations before raising this |
| PO-12 | Decline order with a comment, as the supplier | Recorded as declined, and it goes to Procurement to resolve |
| PO-13 | Open the printable purchase order (the print view from the order page) | Shows the ordering company's registered name, address, VAT and company number for the four airline entities; any other group company reads "Registered details to be confirmed" |
| PO-14 | Check the date wording across the order page, the order list and the printed PO | The date the business asked for is Required by everywhere. The supplier's date is Expected Date of Delivery everywhere |

## Goods receipt

**Recording a receipt cannot be driven from the screen in this release.** It belongs to the Receiver, and only four
roles can sign in. Do not raise a defect for the missing action; test what is reachable instead.

The seed data contains records that are already at goods receipt, so the display and the downstream behaviour can
still be checked.

| ID | Steps | Expected result |
|---|---|---|
| GR-01 | As Procurement, filter the purchase orders register for records at Goods received | At least three seeded records are listed |
| GR-02 | Open one and read its lines | Ordered and received quantities are shown per line, and a partly received line shows the shortfall |
| GR-03 | Check the stepper on that record | Goods receipt is marked as reached; Invoice and Payment are not |
| GR-04 | Look for a receipt action as Procurement, Budget Holder and Requester | None of the three is offered Record goods receipt |
| GR-05 | As the supplier named on a received order, open it in the portal | The order is listed, and the supplier is offered Submit invoice — receipt has happened, so invoicing is open |
| GR-06 | As Requester, open your own record once it reaches goods receipt | The status still reads Processed. Receipt and everything after it are finance's business, not the requester's |

## Invoice and three-way match

The supplier can submit an invoice from the portal. **Matching and exception resolution belong to SSC/AP**, who
cannot sign in this release, so those are read-only checks against seeded data.

The match compares the invoice against the order and the receipt. Price differences are allowed within **2% of the
expected value, capped at €250**; anything outside that, or a quantity above what was received, raises an exception.

| ID | Steps | Expected result |
|---|---|---|
| INV-01 | As a supplier with a received order, choose Submit invoice | An invoice number is required, and the quantities and prices default to what was received |
| INV-02 | Submit it with the invoice number of another invoice from the same supplier | Refused with "This supplier invoice number is already linked to another commitment." |
| INV-03 | Submit with a unique invoice number | Accepted. The record moves to Invoice received and the supplier's action disappears |
| INV-04 | Re-open the order in the portal after INV-03 | The invoice is listed under My invoices with its number and value |
| INV-05 | Submit an invoice for a quantity higher than was received | Either refused or flagged — record which, and the exact wording |
| INV-06 | As Procurement, find a seeded record at Exception | The exception banner explains that exceptions are held before posting and payment, and that every flagged line has a resolution owner |
| INV-07 | Open an exception record and read the flagged lines | Each flagged line names its issue, such as the price being outside the 2% / €250 tolerance, a quantity above receipt, or no purchase order |
| INV-08 | Check for a resolution action as Procurement, Budget Holder or Requester | None is offered. Resolution is SSC/AP's |
| INV-09 | As the supplier on an exception record where the invoice is with them | Correct invoice is offered, and a corrected invoice can be submitted |
| INV-10 | As Requester, open a record of yours that is at Exception | The status reads Processed. The exception is not exposed to the requester |

## Payment stages

Posting belongs to SSC/AP and scheduling, release and confirmation belong to Treasury. **Neither role can sign in
this release**, so payment is a display-only area for QA. The seed carries records at every payment state.

| ID | Steps | Expected result |
|---|---|---|
| PAY-01 | As Procurement, look for records at Approved for payment, Payment scheduled, Payment released, Paid and Payment failed | All five states exist in the seeded data and each shows its own status wording |
| PAY-02 | Open a paid record as Procurement | Its status reads Purchase order released — Procurement's wording for a settled request, since their work ended when the order went out |
| PAY-03 | Open the same record as the Requester who raised it | Its status reads Approved — the requester's word for a request that is granted and closed |
| PAY-04 | Check for payment actions as any of the four demo roles | None is offered anywhere |
| PAY-05 | As a supplier, look through the portal for payment status | There is no payment status page and no payment-status column. The sidebar reads Overview, My purchase orders, My invoices, My profile & registration |
| PAY-06 | As a supplier, open an order that has been paid | The order's own status is shown, and nothing claims to tell the supplier when they will be paid |

## Supplier portal and registration

The portal is a separate site at `/supplier`, with its own four-item sidebar and no internal navigation. A supplier
who has not finished onboarding is prompted to complete it, and cannot be awarded work until bank verification is
done.

Onboarding runs: invitation and profile, submitted for screening, bank verification under dual control,
Procurement approval, supplier approved.

| ID | Steps | Expected result |
|---|---|---|
| SUP-01 | Sign in as a supplier and read the sidebar | Overview, My purchase orders, My invoices, My profile & registration. Nothing else |
| SUP-02 | Open /supplier?view=payments directly | Falls back to the Overview. An old link must not open an empty titled page |
| SUP-03 | Read the column headings on My purchase orders | The status column is headed Status, not "Payment status" |
| SUP-04 | Open the Overview | Shows the supplier's own orders and what is waiting on them, and nothing belonging to another supplier |
| SUP-05 | Sign in as a supplier whose onboarding is incomplete | A prompt shows the onboarding stage and how many items are outstanding, with a route into the profile |
| SUP-06 | Open My profile & registration for that supplier | The onboarding steps are listed with the current one marked, and the editable fields are open |
| SUP-07 | As Procurement, try to award a requisition to that supplier | Refused until onboarding and bank verification are complete |
| SUP-08 | Open /register as a new supplier | Asks for the official company name, what you supply, country of registration, contact name and contact email |
| SUP-09 | Submit the registration form with a field empty | Refused, naming the missing field |
| SUP-10 | Submit a complete registration | Accepted and the supplier appears as invited, not yet approved |
| SUP-11 | As Procurement, open the Suppliers register | The new registration is listed with its onboarding stage. No risk rating appears anywhere — those were removed |
| SUP-12 | Open a supplier file as Procurement | Opens as a full page, not a side panel. Nothing in this app opens in a drawer |
| SUP-13 | Sign in as a supplier and try to reach another supplier's order by editing the URL | Refused. Supplier actions are limited to their own issued purchase orders |

## Out of office cover

The Budget Holder can hand approvals to another role while away. Cover is live only between the start and end
dates, and the covering role acts in the Budget Holder's place without becoming them. Of the roles the Budget Holder
may choose, only **Procurement** can sign in during the demo, so run these cases with Procurement as the cover.

| ID | Steps | Expected result |
|---|---|---|
| OOO-01 | As Budget Holder, open Out of office | A dialog offering a covering role and a date range |
| OOO-02 | Read the list of roles offered | Procurement is among them. The Requester is not — raisers never cover approvals |
| OOO-03 | Set cover to Procurement from today to a week ahead, save | Confirmed, and the dialog shows that out of office is active |
| OOO-04 | Sign in as Procurement and open My tasks | A notice says the Budget Holder is out of office until the end date, and their work is in your tasks |
| OOO-05 | Find a requisition that was waiting for the Budget Holder | It is in Procurement's list with Approve → offered |
| OOO-06 | Approve it as Procurement | Accepted. The record moves on exactly as a Budget Holder approval would |
| OOO-07 | Open that record's history | The event names Procurement acting on behalf of the Budget Holder, who is out of office |
| OOO-08 | While covering, check whether Procurement sees budget figures | Yes — whoever decides needs the same figures the Budget Holder would see |
| OOO-09 | As Procurement, try to approve a requisition Procurement itself raised | Refused. Nobody approves their own request, cover or not |
| OOO-10 | Approve a request as Procurement under cover, then try to approve it again | Refused: one approval per role per round |
| OOO-11 | Sign in as Budget Holder while the cover is active | Full access is retained. Being covered does not lock the absent role out |
| OOO-12 | End the cover, then sign in as Procurement | The Budget Holder's queue is no longer in Procurement's tasks, and the notice is gone |
| OOO-13 | Set a cover with a start date in the future | Nothing changes until that date. Procurement sees no extra work today |

## Visibility and permissions

The purchase requisition register is one page, but it does not show the same rows to everybody. Any internal role
always sees what it raised itself.

| Role | Sees |
|---|---|
| Requester | What they raised, and anything currently waiting on them |
| Budget Holder | Anything waiting on them, anything they have touched, and every low-value request once it leaves the raiser's hands — it is still their money |
| Procurement | Everything that has been submitted, including requisitions still with an approver and ones that were declined. Not other people's drafts, not returned requests |
| Supplier | Their own issued purchase orders only |

Columns differ too: the Requester does not see the budget decision, the supplier, the company or the total; the
Budget Holder does not see the supplier, which is Procurement's to choose.

| ID | Steps | Expected result |
|---|---|---|
| VIS-01 | Raise a draft as Requester, then open the register as Procurement | The draft is not listed. Drafts belong to the raiser |
| VIS-02 | Submit it, then reload Procurement's register | It is now listed, showing as awaiting the Budget Holder, with no action offered |
| VIS-03 | Have the Budget Holder return it, then check Procurement's register again | It drops out of the register while it sits with the requester |
| VIS-04 | Compare the same requisition open as Procurement and as Budget Holder | Both show the same record and the same number. Only the columns and the available action differ |
| VIS-05 | As Requester, look for the Budget, Supplier, Entity and Total columns | None of the four is shown |
| VIS-06 | As Budget Holder, look for a Supplier column | Not shown. The Budget column is on the register but not on My tasks |
| VIS-07 | As Budget Holder, find a requisition under €5,000 raised by someone else and submitted | It is visible once submitted, even though no approver touched it |
| VIS-08 | As Requester, open a record raised by Procurement by editing the URL | Refused or not found. It was never yours and is not waiting on you |
| VIS-09 | As Procurement, find a declined requisition in the register | It is listed, read-only |
| VIS-10 | As Procurement, look for records sourced from AMOS or Airpas | They are listed and read-only, with no action offered to anyone |
| VIS-11 | As Supplier, check that nothing shows a requisition number or an internal approval | The portal shows orders and invoices only |

## Lists, filters and alerts

Every list opens newest first and is re-sorted by clicking a column heading. The workspace splits into tabs: Pending
your action, Overdue (4+ days), In progress, Completed and All.

| ID | Steps | Expected result |
|---|---|---|
| LST-01 | Submit a new requisition, then open the approver's landing page | The new requisition is at the top of the list. Newest first is the default order |
| LST-02 | Click the Raised heading twice | The order reverses, then reverses back. The arrow in the heading follows |
| LST-03 | Sort by Value | Rows order by value, not by the text of the number. Check €9,000 sorts below €141,600 |
| LST-04 | Open the entity filter | All 48 group companies are offered, not only the ones present in the rows |
| LST-05 | Filter by an entity with no rows | An empty list with an explanatory line, and a way to clear the filter |
| LST-06 | Apply two filters, then use Clear filters | Every filter resets and the full list returns |
| LST-07 | As Budget Holder or Requester, look for a Supplier filter | There is none. Neither role picks the supplier |
| LST-08 | As Budget Holder, check the Status filter on Pending your action | Hidden on that tab, and on the All tab it is shown. Every row on your own tabs has the same status, so there is nothing to tell apart |
| LST-09 | Count the rows against the "items" figure beside the tabs | They agree, and the tab badges match their own lists |
| LST-10 | Leave a requisition waiting 4 or more days (or use a seeded one) | It appears under Overdue (4+ days), and the row carries a red overdue marker with the number of days |
| LST-11 | Read the red banner at the top of the workspace | It counts the overdue requisitions and names the oldest. View all opens that tab; the close control dismisses it |
| LST-12 | Search for a requisition number in the top search box | The record is found. Searching also reaches orders, invoices and suppliers |
| LST-13 | Search for part of a requisition title | Matches are listed; selecting one opens the record as a full page |
| LST-14 | Open a record from a list, then use the browser Back button | Returns to the list with the same tab and filters still applied |
| LST-15 | As Procurement, open the Purchase orders, Contracts and Suppliers registers in turn | Each opens with its own columns and filters, and no empty or duplicated column headings |

## Phone and tablet layout

The touch layout starts **below 1024px**. There is one breakpoint, so 1023px and 390px behave the same way; 1024px
and above is the desk layout. Test at 390px (iPhone-sized) and 768px, in both themes.

| ID | Steps | Expected result |
|---|---|---|
| RWD-01 | Open My tasks at 390px | Every table is a list of cards. The first column is the card heading and the rest are labelled lines |
| RWD-02 | Compare the same page at 1024px | The desk table returns with column headings |
| RWD-03 | At 390px, look for the sidebar | It is behind the menu control at the top left and opens as a drawer over the page |
| RWD-04 | Scroll any page sideways at 390px | Nothing scrolls horizontally. No row is cut off at the right edge |
| RWD-05 | Open the new requisition form at 390px | It fills the screen as a sheet. The item lines stack into labelled blocks rather than a clipped grid |
| RWD-06 | Tap into a text field on an iPhone or iOS simulator | The page does not zoom in on focus. Fields are 16px on touch screens for this reason |
| RWD-07 | Open a table toolbar at 390px | The search box stays visible and the rest of the filters fold behind a Filters control |
| RWD-08 | Open a requisition at 390px | The whole record reads as a full page, with the action panel reachable without horizontal scrolling |
| RWD-09 | Open the printable purchase order at 390px | The document keeps its A4 width and scrolls inside its own box. This is deliberate |
| RWD-10 | Check the top bar on a desktop window | Search, theme, bell, account chip and sign-out line up on one row, all the same height, with the notification count fully visible |
| RWD-11 | Repeat RWD-01 and RWD-05 in dark mode | Same layout, legible contrast, no white panels left behind |
| RWD-12 | Rotate a phone to landscape on a record page | The layout reflows with no clipped content |

## Regression checks

These cover what changed most recently. Run them first on any new build: each one failed in a build that shipped.

| ID | What changed | Check |
|---|---|---|
| REG-01 | A request over €100,000 used to stop at an approver nobody could sign in as | Approve a tier 4 requisition as Budget Holder. It must reach Procurement, not disappear into a queue |
| REG-02 | A request the Budget Holder raised themselves used to stop the same way, at any value | Raise one as Budget Holder for about €40,000. It must go to Procurement on submission |
| REG-03 | Procurement's register showed requisitions it had raised itself but hid everyone else's while they were with an approver | As Procurement, confirm requisitions raised by the Requester and still awaiting the Budget Holder are listed |
| REG-04 | The Budget column was hidden from the Budget Holder, who fills it in | On the Purchase requisitions register as Budget Holder, the Budget column is present |
| REG-05 | The same column was then removed from the approver's landing page | On My tasks as Budget Holder, there is no Budget column. Procurement still has one on both pages |
| REG-06 | Step three of a requisition read "Contract", a document it no longer carries | The stepper reads Sourcing |
| REG-07 | An amber "Your turn" pill repeated what the action panel already said | Open a requisition, an order, an invoice and a supplier file as the role that holds each. No pill anywhere; the heading naming the role and the action stays |
| REG-08 | The supplier portal carried a payment status page | The sidebar has four items and no payment status. /supplier?view=payments falls back to the Overview |
| REG-09 | The order list column named "Payment status" was actually the record's stage | That column is headed Status and still shows where the order stands |
| REG-10 | A requisition that was approved did not appear on Procurement's landing page | After a Budget Holder approval, the record is on Procurement's My tasks with Select supplier → |
| REG-11 | Filters were reworked across every table | On each register, open every filter and confirm it lists real values and narrows the rows |
| REG-12 | The status wording was changed to the client's vocabulary | Requisition statuses read Draft, Waiting for Approval, In Ordering, Processed, Cancelled — never "Pending approval", "Supplier selection", "PO issued" or "Declined" |

## Known behaviour — do not raise

This is a demonstration build. The following are either deliberate or already known. Anything **not** on this list
is worth reporting.

### Deliberate

| Behaviour | Why |
|---|---|
| All data returns to the seed whenever the backend restarts, including on every deployment | Nothing is stored in a database; the demo runs in memory |
| Only four roles can sign in | Receiver, SSC/AP, Treasury and CFO are switched off for the client demo, so goods receipt, invoice matching and payment cannot be driven from the screen |
| Seeded dates move with the calendar | Dates are held relative to the day you open the app, so ageing and overdue counts change daily |
| A declined requisition cannot be reopened or copied | Decline is final in this build |
| An over-budget requisition is approved without objection | The budget position is advisory; no rule blocks spend |
| Nothing is actually sent to a supplier | There is no email, EDI or Peppol connection. The supplier signs in and looks |
| There is no SAP connection | The posting reference seen on a record is generated locally |
| The printable purchase order keeps A4 width on a phone | A document is meant to look like the document |
| The exchange rates are fixed at £1 = €1.17 and $1 = €0.92 | Assumed rates, pending confirmation from the client |

### Already logged

| Behaviour | Note |
|---|---|
| Add attachment creates a placeholder PDF with no file picker | There is no upload in this build; attachments carry a name and a size only |
| Attachment changes made while editing a draft are discarded on save | Known defect, in the backlog |
| A requisition made only of off-catalogue lines totals €0, so it falls in tier 1 and is auto-approved and auto-ordered | Off-catalogue lines carry no price. Known, with a fix identified |
| Resolving a supplier's "request changes" puts the acknowledgement back to pending on an unchanged order | The supplier is asked again about the same document. Known dead end |
| Awarding below the approved total silently rescales every line's unit price pro-rata | Known; it is how the record is kept to the awarded value |
| An expired purchase order still accepts goods receipt and invoices | The expiry is shown but nothing enforces it |
| On an approver's own tabs the Status column and filter are hidden; they return on All | Current behaviour, under review with the client |
