# Purchase and inventory exceptions

## Find stock records

In **Stock control**, search transfers by reference, SKU or location. Search purchase orders by reference, publisher, destination or any SKU in the order. Search physical counts by SKU, location or counter. Each list keeps its own filters. Choose **Find** to apply a search. Select the open-only option to focus on unfinished work.

Each page lists up to 200 records. Open orders come before closed orders. A purchase stays open until matching, cancellation, withdrawal or decline. Its remaining units show how many copies can still arrive. Withdrawn and declined drafts keep the original quantities with zero units open. A search for one title returns all titles on that order.

Use **Next** and **Previous** in that list. If another person posts a change, records can move between pages. Search for the reference before acting and verify it against the physical document. When a refresh fails, the previous results stay on screen until another search succeeds.

## Restock and incoming supply

Open **Restock** at the affected location. Each row is a draft. Nothing is reserved or ordered by editing it.

1. Managers and administrators can use **Estimate pupil demand**. Enter last year's pupils, retention, newcomers and percentages for each group in order. The percentages must total 100. Rounding distributes leftover pupils by largest remainder, with tied groups in input order. The estimate is temporary.
2. Choose **View supply plan**. Match source references to the actual approved orders and dispatched transfers. Remaining quantity excludes receipts. Without a deadline, deliveries are uncertain. A late or overdue delivery stays visible and does not reduce the recommendation. No delivery makes stock sellable until staff receive it.
3. An administrator can set the free stock target, pack size, minimum order and future deadline in Indian Standard Time. A blank deadline clears it. Enter a reason and save. If another administrator changed the plan, refresh and review before re-entering your changes.
4. Refresh after recalculation. Review recent changes and draft revisions. Confirm availability with the warehouse before acting. Recheck timing after a deadline passes. The background sweep can take up to 15 minutes when there is no activity.
5. In the administrator controls workbook, compare **Restock drafts** and **Incoming supply** using the draft ID and revision. Check REFRESH rows again after recalculation. SET TARGET indicates a missing target. Projected free includes proposed transfers and purchases and excludes uncertain supply. For example, 15 needed with a minimum of 19 and a pack of six produces a purchase suggestion of 24 and nine excess copies. No draft is a supplier instruction.

If the draft changes, choose **Refresh supply plan** and recheck the quantity and source. When a settings change or new request loses its reply, use **Retry supply plan action** on the same screen. If a save was confirmed and only the read failed, choose **Refresh supply plan**. Use the saved draft number and request ID to check the requisition before entering another one.

## Requisition review and conversion

1. In **Restock**, an administrator opens the local supply plan, sets a future deadline, saves and refreshes after recalculation. Open **Request supply** and choose the proposed warehouse transfer or supplier purchase. Enter an arrival in Indian Standard Time no later than the deadline and give a reason. Submit one source at a time. For a mixed requirement, dispatch the transfer first, then refresh before requesting the residual purchase.
2. Select **Refresh requisitions**. A different administrator compares the numbered slip with the order, incoming references and current demand. Check the supplier, unit cost, pack excess and expected delivery. The PDF is for internal review. Use Excel for text outside the printable ASCII range. Either format may be out of date after another employee acts.
3. Record a decision reason. Reject an incorrect proposal. If stock, policy, a delivery or the deadline changed, refresh the draft and mark the old request superseded. Cancel an unconverted request when it is no longer required. A stale or cancelled request cannot place an order.
4. For **PURCHASE**, the approving administrator chooses **Create approved purchase order** after checking the terms again. The REQ number becomes the purchase reference. The original requester is the maker and the reviewer is the signatory. This records internal authorization. It does not transmit anything to a supplier. Receive and match the order using Stock control.
5. For **TRANSFER**, staff at the source warehouse open **Restock** and refresh approved dispatches. Check the actual books before confirming dispatch. Dispatch moves loose copies into transit. The destination records a separate receipt. The source queue excludes supplier costs, decision notes and financial exports.
6. Refresh to see the linked document, received and remaining quantities. A late delivery stays visible for follow-up. Do not use cancellation to undo a converted order. Check the actual purchase or shipment before submitting replacement demand. A linked document is not proof of receipt.

If a decision, order or dispatch loses its reply, keep the screen open and choose **Retry requisition action**. This checks the same instruction. Do not move the books again or place another order. If the desk says the action was saved, choose **Refresh requisitions**. Note the REQ number and document ID after confirmation. Approved transfers leave the dispatch queue once posted. After leaving the screen, look up the reference in **Stock control** before starting a new action.

## Change an approved supplier order

Open **Stock control → Purchase orders → Change supplier commitment**. Enter the revised total for each SKU including copies already received, a new arrival in Indian Standard Time, the supplier document reference and a reason. The administrator reviewing the request sees both the previous and revised quantity and arrival. Use the existing rate review for price changes.

A different administrator checks the supplier evidence in **Supplier adjustments** and approves or declines within 24 hours. If a receipt, invoice or other change intervenes, decline the outdated proposal and review the latest order before preparing another. The change cannot remove a physical receipt or bypass an unresolved bill, payment or linked return.

For a supplier cancellation, use the full cancellation checkbox only before any receipt or invoice. Keep the original document. Cancellation closes receiving and removes the outstanding supply from planning. For a partially delivered line, the revised total can equal the amount received. Before invoicing, set selected unreceived lines to zero to remove them permanently. Keep at least one positive line. The existing purchase reference remains valid even when the first line is cancelled. Receive and invoice only active quantities. Adjustments do not automatically send messages to suppliers.

Refresh the original restock draft after the worker runs. Another approved delivery can still cover part of the shortage. Compare the resulting need before requesting replacement supply.

This procedure covers the local ERP rehearsal. Keep the physical documents with the warehouse lead and financial evidence with the accounts lead. Use only fictional evidence during tests.

## Goods received against an order

For a delivery registered in [Carton sorting](carton-sorting.md), check each carton there. Confirming usable copies posts the goods receipt. Never enter those same copies again here. The ordinary receipt is blocked while the order has unchecked cartons.

1. An administrator creates a draft under **Stock control → New purchase order**. Use one publisher, one destination and up to 100 distinct SKUs. Confirm quantity, arrival date and the stored cost for each line. A different administrator checks the draft and approves the terms. A draft has no stock or payable effect. Approval makes the outstanding quantities visible to incoming supply planning. Neither action sends a supplier order.
2. The warehouse signs in at the destination, enters the delivery reference once and records the quantities physically received. Leave missing lines blank. If any quantity exceeds the open balance, the entire receipt is rejected. Set aside an excess delivery and contact the buyer. Use a new reference for each later delivery. Refresh before retrying an uncertain receipt.
3. The receiving list and goods receipt history are available as PDF and Excel. Warehouse exports omit values. Administrator exports include costs, supplier billing details and correction decisions. Treat files saved outside the app as confidential.
4. For one invoice covering the order, an administrator enters the invoice number, date and every billed line in paise. The number is unique for the publisher and financial year. Only full agreement of ordered, received and invoiced units and rates on every line releases the payable. When units are missing, wait for the next receipt. Never record a fictitious delivery to clear a dispute. The full billed total must fit within 9,007,199,254,740,991 paise even during a dispute. Amended quantities must meet that same limit at both the agreed rate and inventory valuation. If rejected, check units and decimal placement against the original documents before retrying.
5. For a documented invoice correction, retain the original and corrected document. Record its reference, reason and all corrected quantities and rates. Another administrator compares the source to the order before accepting or declining. Only a correction to the existing invoice that matches the agreed terms is supported. For a replacement invoice number or cancelled split document, follow the reversal steps below. Use the rate amendment procedure for a documented change to the supplier's terms.

## Renegotiate a purchase rate

An administrator opens the approved purchase line and selects **Renegotiate**. Enter the supplier amendment reference, new unit price in paise and reason. One proposal covers all copies of that SKU on this order, including prior deliveries. The system requires an unbilled order. Resolve any active invoices through the documented reversal procedure first. Paid orders and orders with linked returns require separate resolution.

A second administrator checks **Supplier adjustments** within 24 hours. Compare the previous and new rates, ordered quantity, received quantity and proposed line total with the signed agreement. A change to delivery, billing or terms invalidates an older approval. Decline the stale request and submit a fresh one.

PurchaseVariance records the price difference for copies already received. Later receipts post their variance when they arrive. For four copies originally valued at ₹70 each and now billed at ₹72, the supplier is owed ₹288 on a complete match. Inventory retains its ₹280 recorded basis and ₹8 posts to purchase variance. Check with accounts before using this policy for live books.

## Split supplier bills

Select **Split invoices** before recording the first bill. Enter one supplier invoice number and date at a time. Enter quantities and agreed rates only for the lines on that document. Blank lines receive no allocation. Whole and split documents share the same publisher and fiscal-year duplicate check. The two methods cannot be mixed on one order.

Each line consumes its own portion of the ordered quantity, in invoice entry order. A bill for two of five copies followed by a bill for the remaining three requires two delivered copies for the first bill and five for the second. A bill covering several SKUs waits until all its lines are covered. Each matched bill creates one payable. Payments and advance applications are tracked against the order's combined matched balance. Review individual invoice history in the order and administrator exports. Check all active bills before recording another document.

## Invoice reversals

1. Open the order and expand the reversal option for the specific supplier invoice. Keep the cancellation evidence. Enter the reason and request reversal. For overlapping splits, reverse later claims on the same titles first.
2. A second administrator opens **Stock control → Supplier adjustments**. Compare the publisher, supplier reference, date, quantities, rates, amount and matching state with the cancelled document. Decide within 24 hours. Decline and resubmit after changes to deliveries or a stale version.
3. A posted or pending payment or advance allocation, linked return or undecided correction prevents reversal. Resolve the underlying issue with accounts. A reversal offsets a matched payable and retains the goods receipt. An unmatched invoice has no payable to offset.
4. Check the revised balance. Use a new supplier document number for any replacement. Never receive the copies a second time. The original number remains reserved for that supplier and fiscal year. Review original details under **Supplier adjustments**.

## Count mismatch

Stop movement for the affected SKU. Record its location, physical count ID, time and last movement number. Under **Stock control → Stock movement history**, an administrator can compare recorded balances with totals rebuilt from movements. Check dispatches, holds, bag IDs and pending receipts before treating a difference as a loss.

- Count loose stock including reserved copies. Keep sealed bags and inspection copies separate. A different manager or administrator recounts a discrepancy. The desk withholds the first quantity and the expected quantity until that review is recorded. A matching system quantity on recount confirms the count.
- A third person with administrator access can adjust only when the two physical counts agree, no newer count exists and the movement cutoff is unchanged. The adjustment posts the difference at stored cost to Inventory and StockVariance. A shortage cannot consume reserved copies.
- If the two physical counts disagree or movement intervenes, select **Request a fresh count**. Recount at the new cutoff and keep the decision reason. If a new count is already open, follow that count. If the assigned count becomes stale, start another blind count for the same SKU at that location. Reconciliation remains open until a later count matches, is confirmed or is adjusted.
- When recorded stock differs from the movement ledger, keep the SKU paused. Escalate to the technical lead for transaction and backup review. Do not replace history or post a balancing sale.

## Damage and returns

The warehouse separates loose or returned copies by condition, records one case per intended outcome and labels the physical bin with its case reference. An administrator checks the copies and either restores them, records damage loss or approves a return against a matched purchase at this location. Damaged inventory is expensed only at write-off.

### Publisher replacements and credit notes

1. On a school return, open **Return inspection → Request publisher return**. Enter a matched order for the original station, SKU and recorded cost. Verify available quantities and approve the claim. The warehouse records the consignment reference at handover. Approval pauses payments on the purchase. Dispatch moves the copies into publisher transit. Both steps preserve the original payable.
2. For same-title, same-edition replacements, use **Receive publisher replacement** at the original station. Enter a unique parcel reference, count, barcode (or SKU if unbarcoded) and findings. Submit one parcel at a time and keep it isolated. The ERP reserves these units against the claim and blocks settlement changes during review.
3. A different administrator from the return approver, reporter, dispatcher and receiver checks the replacement. Release only verified copies to saleable stock. A rejected parcel stays isolated until the warehouse records a new outbound consignment. Then the quantity returns to publisher transit. A replacement creates no new purchase, payment or credit. If `publisher_replacement_drift` appears, compare the original dispatch time, supplier parcel references, independent decisions and any redispatch times. A rejected parcel must be sent back before another can enter review for that claim.
4. For an exact-cost credit, an independent administrator verifies the supplier note and records its reference, units and total in paise. For example, a ₹190 copy requires 19000 paise. The entry debits Payable and credits Inventory. Keep the note, dispatch slip and purchase evidence for accounts. For an amount different from cost, follow the negotiated credit process below.
5. Process partial deliveries or credits only for outstanding units. The final state is REPLACED for a full exchange, CREDITED for full credit or SETTLED for a combination. For refused claims, use the refusal procedure below. Further payments remain on hold until every copy on that order is accounted for. The ledger shows a credit due if earlier payments exceed the revised invoice balance.

### Negotiated credits

Choose **Negotiated credit** on the dispatched case. Enter the reference, whole units and total agreed positive amount in paise for that note. Record the settlement terms in the reason. A different administrator who did not approve the return verifies the document under **Supplier adjustments** within 24 hours. For a two-administrator team, have the administrator who approved the return submit the proposal. Decline stale or incorrect proposals.

For two copies costing ₹70 each with an agreed note of ₹115, inventory falls by ₹140, the payable falls by ₹115 and ₹25 posts to ReturnVariance. A premium credits the same variance account. For an outright refusal with physical return, use the following procedure.

### Supplier refusal and reinspection

1. Record all accepted credits and replacements first. On the dispatched case, the administrator who approved the return can open **Supplier refused claim**. Enter the refusal letter reference and reason. The refusal covers the remaining units in publisher transit.
2. A different administrator verifies the refusal against the supplier's evidence under **Supplier adjustments**. The return approver, reporter and dispatcher cannot verify the refusal. The case becomes RETURN_DUE. Its payable stays unchanged and the payment hold continues.
3. On physical arrival, the destination warehouse opens **Receive rejected copies**. Count only the copies in this parcel. Enter its unique receipt reference and put the copies in a separate inspection bin. Each parcel gets a new PUBLISHER_RETURN inspection. Compare its reference and quantity against the original case. Follow up outstanding copies with the supplier. Never use a loose receipt to settle a refused claim.
4. The original case remains RETURN_DUE until every refused copy is accounted for. RETURN_RECEIVED means all refused copies came back. Each parcel can be inspected independently. Only a verified supplier credit reduces the payable. A fresh inspection decision is required before resale, damage loss or resubmission.

### Supplier disposal without return

Use this only when the publisher keeps or destroys the refused copies and sends a signed disposal certificate. The copies stay in the publisher's custody; the case must be RETURN_DUE.

1. Under **Stock control → Damage and returns**, open **Supplier disposal without return** on the refused case. Enter the certificate reference, the disposed copies (no more than the outstanding balance) and the reason. Confirm that you hold the signed certificate. Record any returned parcels first when they exist.
2. A second administrator reviews the disposal under **Supplier adjustments** within 24 hours. The case reporter, dispatcher and return approver cannot review it. Approval charges Damage and removes the certified copies from publisher transit at their recorded inventory cost. The supplier balance stays unchanged. If a parcel arrived during review, decline the stale proposal and verify the remaining quantity before submitting a new request. A declined or stale proposal leaves the case and payable unchanged.
3. Check the case state RETURN_SETTLED or DISPOSED and the certificate list. DISPOSED means all refused copies were written off. RETURN_SETTLED means some came back and the rest were written off. Payment can resume once there are no outstanding copies or other payment holds. Escalate a correction to an approved certificate to accounts and retain the original evidence.

## Supplier balances

Use **Supplier ledger** to record a completed bank debit or allocate an existing advance. The app cannot initiate a transfer. Choose the publisher or eligible purchase, enter a unique bank or allocation reference and add the evidence note. Keep banking credentials out of the note.

**Check the amount unit before submitting.** The ledger starts in **Rupees (₹)**. For ₹190 enter `190.00` in **Amount in INR**. The preview must read **Recording ₹190.00 · 19,000 paise**. To use integer paise, select **Paise** first. Switching units converts an amount already entered. Typing `19000` in the rupee field would mean ₹19,000. The separate [bank statement CSV](nbbh-shop.md) always uses whole paise in `amount_paise`.

A different administrator checks the amount against the bank evidence before posting. The purchase creator and goods receiver cannot approve its payment. A pending return blocks payment and allocation until the claim is settled. Decline a stale proposal with a reason and recheck the current balance before submitting a replacement.

If confirmation is interrupted, retry the original instruction on the same screen. After a saved message, refresh the ledger. If the screen was closed, find the original reference and check its status before taking further action.

## Local controls

With the disposable database running and its test connection configured, run `APP_ENV=test node scripts/reconcile.mjs` from the project root. The command reads a consistent snapshot. Capture the movement watermark and command result with the incident. A clean run returns exit code zero and `ok=true`.

Check `seal_check_drift`, `rate_drift`, `adjustment_drift`, `disposal_drift`, `unresolved_seals`, `purchase_drift`, `split_drift`, `disputed_invoices`, `variance_drift`, `unresolved_counts`, `inspection_drift`, `supplier_drift` and `overallocated_advances`. For `inspection_drift`, match each credit note to the posting location, inventory cost and any difference posted to ReturnVariance. Check for extra or missing entries even when the net payable agrees. The inventory ledger and stock valuation must agree, as must the advance ledger and unused advances. Review `pending_inspections` and `supplier_credits_due` separately even when the arithmetic balances. Escalate unexplained differences to the warehouse and accounts leads before resuming affected activity.
