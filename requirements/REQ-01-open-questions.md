# REQ-01 open questions

Collected 2026-12-09 from drafting the cases (pack text) and a read-only exploration of the live app
(`test-cases/_exploration/2026-12-09-p2p-0.1.3.md`). Cases are written to the **pack**; where the app disagrees,
the case either needs the pack corrected or is a real defect. The reviewer answers in the workbook.

| # | Cases | Question | Proposed answer |
|---|---|---|---|
| 1 | RQN-01, RQN-02, RQN-03 | App: the button is "Save draft" (not "Save"), the title field is labelled "Requirement", and the cost centre is prefilled, so "Select a cost centre." cannot be triggered from a title-only form. | Update steps to "Save draft" / "Requirement"; RQN-02 becomes "clear the prefilled cost centre, then Save draft" or is retired if it cannot be cleared. |
| 2 | RQN-04, RQN-05 | App: a header plus one blank line gives "Add at least one line item.", not "Name the item you are buying…"; the only line cannot be removed ("Remove item" is disabled). | Defect or pack error? If the pack is right, keep and expect test.fail. RQN-05: change to "clear the only line" since it cannot be deleted. |
| 3 | RQN-06, RQN-07, RQN-12, RQN-13, RQN-14, RQN-15 | App: the form shows no currency, unit price, line total or requisition total; only the GL account fills in. GBP/EUR switching and totals cannot be seen on the form. | Ask the product owner whether prices/totals were removed from the form. If so, check currency and totals on the saved record page instead. |
| 4 | RQN-08 | App: 48 entities but not airlines-first and no "Other group companies" heading (order looks regional). | Probable defect against the pack; keep the case. |
| 5 | RQN-10 | App: the category is "IT", not "IT & software"; no "Other categories" heading found (may be visual only). | Rename to "IT"; confirm the grouping heading by eye. |
| 6 | RQN-20 | App: Retrospective fields are "Business reason*" and "Invoice*" (button "Attach invoice"). RQN-21/22 messages match. | Use the app's labels in the steps. |
| 7 | BUD-04, BUD-07, RET-10 | App: Approve and Decline are disabled until Budgeted / Not budgeted is chosen, so the refusal message cannot appear. | Change expected to "Approve / Decline stay disabled until a classification is chosen" (same rule, different enforcement). |
| 8 | BUD-09 | App: the Requester's record page shows a "Budget classification" row, the total and unit prices. The pack says no budget information on a Requester's screen. | Probable defect (classification leaks to Requester); keep the case. |
| 9 | RET-11, REG-12 | App: status reads "Cancelled", but the Requester's "Next step" column and the history event say "Declined". | Is "Declined" in Next step / history allowed? Pack says "Cancelled on every screen". Proposed: defect. |
| 10 | SGN-04 | App: "Supplier organisation" is preselected (AerLynx Cargo Systems), so Continue works at once. | Pack out of date? Proposed: change the case to "the organisation is preselected; Continue signs in", or retire. |
| 11 | LST-04, LST-05, LST-06, LST-07, LST-08, REG-11, GR-01 | App: no filter controls (Entity, Status, Supplier, Clear filters) on any register or tab at 1280px. | Were filters removed or not yet deployed? These cases cannot pass on 0.1.3; keep them Draft until answered. |
| 12 | LST-09, LST-10, LST-11 | App: Requester tabs are Pending your action, In progress, Completed, All (no Overdue); approver tabs are Pending your action, Overdue (4+ days), All. Overdue marker reads "Pending N days" / "Overdue · N days"; banner reads "N requisitions pending for 4+ days · oldest PR-…" with "View all" and "Mark these as seen" (no close icon). | Update the cases to the app's tab names and banner wording. |
| 13 | RWD-10 | App: no bell on the Requester and Supplier top bars. | Accept: bell only for roles with tasks. |
| 14 | SRC-01, SRC-03, SRC-04, SUP-07 | App: no quote cards on In Ordering records; the supplier list offers only the 11 approved suppliers, so the onboarding refusal and the quote-exceeds refusal cannot be reached from the screen. | Change SRC-03/SUP-07 to "unverified suppliers are not offered"; SRC-04/SRC-05 Manual only (or API) until quotes exist in the seed. |
| 15 | ACK-03, ACK-14 | App: the supplier order page shows no unit prices or totals (only the print view does); the printed PO has "Expected date of delivery" but no "Required by". | ACK-03: defect or pack error? ACK-14: probable defect (Required by missing on the print). |
| 16 | ACK-04..ACK-12 | App: the action is "Acknowledge PO" with options "Accept order", "Request a change", "Decline order". | Use the app's labels ("Request a change", not "Request changes"). |
| 17 | GR-02, GR-03 | App: ordered/received quantities appear only in the supplier portal ("Items & invoice check"), not on Procurement's record; the Goods receipt step shows its number, not a tick, until Invoice received. | GR-02: move to the supplier view. GR-03: confirm what "marked as reached" looks like. |
| 18 | IVC-01, IVC-04 | App: "Unit price (€)" defaults to 0, not the order price; "My invoices" lists orders awaiting an invoice with Invoice "—", not submitted invoices. | Both look like defects against the pack; keep the cases. |
| 19 | IVC-06, IVC-07 | App: Procurement's exception panel says "2 exceptions to resolve" listing bank-detail and onboarding issues; the 2% / €250 wording appears only in the supplier view. | Update the expected wording after the product owner confirms. |
| 20 | IVC-05, IVC-11 | Pack gives no definite result for an over-received quantity ("refused or flagged"); tolerance edges cannot be driven (SSC/AP cannot sign in). | Run manually once, then fix the expected result; IVC-11 stays Manual only. |
| 21 | PAY-01 | App: there is no "Paid" status; settled records read "Purchase order released" (Procurement) and "Approved" (Requester); Procurement is offered "Renew contract" on them. | Remove "Paid" from PAY-01; confirm whether "Renew contract" is expected. |
| 22 | SUP-05 | App: only SkyBridge ULD Services shows the count prompt ("14 of 19 items", "Finish registering →"); Canal ColdChain shows "ASL is checking your profile". | Use SkyBridge ULD Services as the test supplier. |
| 23 | VIS-11 | App: the supplier order page shows "Requested by", "Current owner", cost centre, "Budget classification" and an Audit trail tab, and the requisition number is in the URL. | Probable defect (internal data shown to supplier); keep the case. |
| 24 | GR-06, IVC-10, PAY-03 | No seeded Goods-received / Exception / paid record belongs to the Requester, and Requesters cannot create one (Receiver, SSC/AP cannot sign in). | Ask for seed data owned by the Requester, or check as Budget Holder; Manual only until then. |
| 25 | APR-01..APR-04 | App: seeded PR-2026-1071 (€14,880.00) sits at Waiting for Approval, which contradicts tier 1–2 auto-approval. | Probably old seed data; the APR cases create their own records, so keep them. |
| 26 | RET-04 | "A different Requester-side role" — only one Requester can sign in. | Use Procurement and Budget Holder as "other roles"; Manual only. |
| 27 | OOO-09, APR-09 | Where does a Procurement-raised request above €25,000 go, and what does the refusal say? | Run once manually and record; Manual only until then. |
| 28 | RQN-24, RQN-25, RQN-26, ACK-15, SRC-13, APR-16..APR-20, RWD-13 | Additions not in the pack (past required-by date, quantity 0, today's delivery date, award at exactly the approved total, £/$ tier edges, Retrospective €40k, 1023px breakpoint). | Keep or drop each; expected results for RQN-24..26 are "record what happens" until defined. |

## Answers (reviewer walkthrough, 2026-12-11)

| # | Decision | Effect on the cases |
|---|---|---|
| 1 | Use the app's labels | Steps say "Save draft" and "Requirement". RQN-02 first clears the cost centre the app fills in, then clicks "Save draft". |
| 2 | Defect; keep the pack's message | RQN-04 still expects "Name the item you are buying, or choose one from the catalogue." (defect: the app says "Add at least one line item."). RQN-05 now clears the only line instead of removing it. |
| 3 | Check on the saved record page | Currency, line totals and requisition totals are checked on the record page after "Save draft", not on the form. |
| 4 | Pack out of date | RQN-08 checks only "48 companies, searchable". The airlines-first order and the "Other group companies" heading are dropped. |
| 5 | Rename to "IT" | RQN-10 uses category "IT". The "Other categories" heading is confirmed by eye at the next review. |
| 6 | Use the app's labels | RQN-20 uses "Business reason", "Invoice" and "Attach invoice". |
| 7 | Expect the buttons disabled | BUD-04, BUD-07 and RET-10 expect Approve and Decline to stay disabled until a classification is chosen. |
| 8 | Probable defect | BUD-09 is unchanged; the defect note records the "Budget classification" row on the Requester's page. |
| 9 | Defect | RET-11 and REG-12 are unchanged ("Cancelled" on every screen); the defect note records "Declined" in Next step and history. |
| 10 | Pack out of date | SGN-04 expects the organisation to be filled in already, with Continue signing in. |
| 11 | Filters not deployed yet | LST-04 to LST-08, REG-11 and GR-01 are unchanged and wait for the release that adds filters. |
| 12 | Use the app's wording | LST-09 to LST-11 use the app's tab names, the "Pending N days" / "Overdue · N days" markers and the banner with "View all" and "Mark these as seen". |
| 13 | Bell only for roles with tasks | RWD-10 expects the bell for Budget Holder and Procurement only. |
| 14 | Unverified suppliers are not offered | SRC-03 and SUP-07 expect "unverified suppliers are not offered". SRC-01 and SRC-04 are Manual only (or API) until quotes are in the seed data. |
| 15 | Both defects | ACK-03 (prices and totals on the order page) and ACK-14 ("Required by" on the print) are unchanged; defect notes are added. |
| 16 | Use the app's labels | ACK-04 to ACK-12 use "Acknowledge PO", "Accept order", "Request a change" and "Decline order". |
| 17 | GR-02 in the supplier view; GR-03 by eye | GR-02 checks quantities under "Items & invoice check" in the supplier portal. GR-03 records what "reached" looks like after one manual run. |
| 18 | Pack out of date | IVC-01 expects "Unit price (€)" to start at 0, for the supplier to enter. IVC-04 expects "My invoices" to list orders awaiting an invoice (Invoice "—"). |
| 19 | Use the app's wording | IVC-06 and IVC-07 expect Procurement's panel ("N exceptions to resolve") and check the 2% / €250 wording in the supplier view. |
| 20 | Manual run, then fix | IVC-05 is run by hand once and its expected result written down. IVC-11 stays Manual only. |
| 21 | Drop "Paid"; "Renew contract" is intended | PAY-01 expects "Purchase order released" (Procurement) and "Approved" (Requester), with "Renew contract" offered. |
| 22 | Use SkyBridge ULD Services | SUP-05 signs in as SkyBridge ULD Services. |
| 23 | Probable defect | VIS-11 is unchanged; the defect note lists the internal fields shown to the supplier. |
| 24 | Manual until seed data exists | GR-06, IVC-10 and PAY-03 are Manual only until a record owned by the Requester is seeded. |
| 25 | Old seed data | APR-01 to APR-04 are unchanged. |
| 26 | Procurement and Budget Holder | RET-04 checks as Procurement and as Budget Holder. Manual only. |
| 27 | Manual run, then record | OOO-09 and APR-09 are run once by hand and the result written down. Manual only until then. |
| 28 | Keep all | All the additions stay. RQN-24 to RQN-26 expect "record what happens" until the rule is defined. |
