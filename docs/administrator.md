# Administrator manual for local verification

## Delivery exceptions and reconciliation

Apply migration `040.sql` through the normal migration runner before starting the updated API, reporting process and staff portal. Existing receipts and sealed transfers retain their IDs. The new workflow covers school sets sent from the booklist's packing station to a receiving location. It uses the existing WAREHOUSE role at each end. Managers see their location and administrators see all cases. The independent opening rules still apply.

**Delivery exceptions** records one rejection per original transfer. Original dispatches remain in history. School totals exclude rejected legs, and the dashboard shows cases still awaiting replacement dispatch separately. Live workflow shows rejection and return events. Packing counts are gross operations, including replacements. A replacement rejected again starts a linked case.

Run `node scripts/reconcile.mjs` with the normal reporting environment. Check `awaiting_return`, `awaiting_replacement`, `replacements_in_transit` and `replacements_acknowledged`. An unreturned bag stays in transit custody and can become overdue. A confirmed warehouse return removes its transit balance without a school receipt. The report checks the original movements, custody locations, independent packing checks, replacement route and matched receipt. Inconsistent records increment `return_drift` or the existing stock and seal checks and fail reconciliation.

### Return inspection

Apply migration `041.sql` with the normal migration runner before upgrading the API, report and staff portal together. Migration 041 assigns tasks for existing returns without replaying their stock movements. Every new warehouse return creates an origin-station task per title for each nonzero quarantine or shortage quantity. Operators can split a line into groups of different conditions. The school acknowledgement never releases stock.

In **Return inspection**, administrators can see all stations. Station warehouse users record physical checks, searches and recovery. Managers have read access at their station. Use **Awaiting review** to compare the count evidence, observations and cost before deciding. The operator who submitted an inspection or proposed a loss cannot approve it. Use **Request publisher return** on an inspection with a matched purchase before deciding on a write-off.

* Release saleable copies to their original station. Approved damage debits Damage and credits Inventory at recorded cost.
* A recovered copy moves from shortage to inspection once. Declining an unrecovered loss request reopens the search. Approval debits StockVariance and credits Inventory at recorded cost. This records no sale, school receipt or publisher credit.
* Use **Export inspection CSV** for the current filter. The inventory value and ledger on screen cover all locations. The filtered write-off total includes damage and confirmed missing copies.

### Publisher settlement

Apply migration `042.sql` through the normal migration runner before updating the API, report and staff portal together. It preserves previous credit, refusal and disposal records. Existing written-off cases stay closed.

Use **Return inspection → Show tasks → Publisher claims** for books returned by schools. Find the school, SKU, order, dispatch, parcel or credit reference. **Stock control → Damage and publisher returns** also covers loose stock and refused claims. The matched order balance covers all lines, so count it once per order when using the CSV. Financial details are available to administrators only.

* An approved exchange restores like-for-like copies at the original station. It leaves the amount payable unchanged. A credit at cost reduces both the payable and inventory. Do not record a write-off as well.
* Review the [publisher procedure](ops/purchasing-and-counts.md#publisher-replacements-and-credit-notes) and **Supplier ledger** before authorizing payment. Other unresolved claims on the same purchase keep payment paused.
* Run `node scripts/reconcile.mjs`. Check `publisher_awaiting_dispatch_books`, `publisher_transit_books`, `publisher_replacement_review_books`, `publisher_replaced_books`, `publisher_credited_books` and `publisher_credit_paise`. The publisher figures cover all inspection sources. `return_publisher_books` counts original school copies routed to publishers, including closed cases.
* Compare `inventory_value` with `inventory_ledger` and `purchase_payable` with `purchase_ledger`. Inspect any nonzero `inspection_drift`, `publisher_replacement_drift`, `return_drift` or `supplier_drift` before closing. Open claims can reconcile while the supplier response is pending.

Run the existing reconciliation command. `original_quarantined_books` and `original_missing_books` preserve intake counts. `quarantined_books` and `missing_books` report remaining quantities. Review these and `return_inspection_books` even if accounting balances agree. `return_loss_review_books` is included in remaining shortages. `recovered_books` counts movements into inspection and overlaps final outcomes. The final outcomes are `return_restocked_books`, `return_damaged_books`, `return_lost_books` and `return_publisher_books` (handed to the separate publisher process). Amounts are in paise. Investigate nonzero `return_drift` or `orphan_return_inspections` before sign-off.

## Restock and migration previews

Use the [restock procedure](ops/purchasing-and-counts.md#restock-and-incoming-supply) to set local planning targets and interpret the two new workbook tabs. Use the [archive comparison](ops/archive-comparison.md) on isolated exports to reconcile reviewed school aliases and payment summaries. A forecast or archive comparison cannot post entries.

## Access and review

Use a private workstation and synthetic credentials only. The local directory contains different passwords for each test account. The two ADMIN identities are admin and controller. Neither should use the other's session. No invitation or MFA path exists in this version. Keep the app on loopback. The guest and staff origins share a host in local mode and use different cookie names. They are unsuitable for public use.

Open Finance and compare gross invoice amounts, cash after approved refunds, recognised sales and COGS. Amounts suffixed Paise are converted for display. Raw register fields, audit quantities and API amounts must be interpreted using the data dictionary. Economic results use synthetic 10% guest book commission and ₹30 expense on first release. POS and guest totals may coexist at one location. POS lacks approved commission terms. Treat contributions as incomplete, never as final net profit. Trade revenue is included in journal-based sales. Retail invoices and receipts are separate from trade documents.

Use Download Excel for invoices, controls, Monday–Saturday registers, full and partial sets, standalone issues, gross collections, returns, Sundays and verified trade records. Register classes are counted on first issue. Multiple releases never add another child. Check Sunday and returns tabs separately. Zero UPI in this rehearsal reflects disabled UPI. Remove local downloads from shared devices after authorised use. Read Audit for activity, actor and outcome. The same database administrator controls the audit copy.

## Trade rehearsal

1. In Trade, record a single delivered line. Use School-A for SCHOOL or ROUTED, Bookseller-A for WHOLESALE. Only these synthetic accounts have approved limits. Use a unique invoice reference. For the routed example enter BK2, 1000 units, ₹375 sale and ₹325 cost per unit. Enter a future due date, delivery evidence reference and a collection authority reference. Use NONE where agent collection is unavailable.
2. A different ADMIN checks the delivery, supplier invoice, agreement, quantity, rate and authority independently before approval. The local app records reference strings and cannot check the underlying papers. Confirming a routed invoice posts receivable and payable without physical movement. Other channels consume shop stock. For the fixture BK1, unit cost is ₹70.
3. Report an agent collection of ₹2,00,000. Have the second reviewer verify the reference. Then report a ₹1,50,000 remittance with separate bank proof and verification. Expect ₹1,75,000 outstanding and ₹50,000 custody. A bank receipt directly reduces outstanding, while a remittance reduces custody. Never enter both for the same funds. Publisher set-off is disabled.
4. For any incorrect posting freeze the affected rehearsal, preserve references and escalate. No trade reversal workflow is available. Never edit ledger rows.

## Import, returns and stock

Stage a UTF-8 CSV through Import old records with headers skuId,title,pricePaise,publisher. Only new catalogue entries are supported. Use existing publisher P1 through P105. A second ADMIN can publish the entire valid batch. Exact duplicate uploads are rejected. There is no general document import. New rows lack a cost, so receiving and selling them requires a future controlled costing workflow. Keep historical summaries entirely separate. The history command accepts a JSON array, ISO dates and rupees, keeps leading-zero IDs, reports repeated IDs and does not post. Its output includes originals and needs private access.

For an open-shift POS return, compare the original receipt, reason, unit count and tender. Check the payment and refund shift IDs, available funds and the original cashier. If the original shift is closed, use the current refund drawer for cash and leave the earlier shift untouched. The review expires after 15 minutes. Inspect physical units. Approvals posts the cash reversal immediately, so use only in a supervised rehearsal. Approved copies stay in inspection. Do not put them back on sale. No independent external refund evidence is captured. Restock entries are proposals and confer no authority to order. Unknown targets need a human decision.

## Printable shift sheet

| Check | Count or reference | Reviewer initials |
|---|---|---|
| Date, location, shift, staff and device | | |
| Float, cash received, change and approved refunds | | |
| Blind count, independent recount and variance | | |
| Sealed opening, received, sold, opened, returned and remaining IDs | | |
| Loose opening, additions, exclusions, issues and closing count by SKU | | |
| Paid items outstanding, receipt references and holds | | |
| Agent custody, bank evidence and unresolved claims | | |
| Device queue, offline exposure and handover of custody | | |
| Difference reason, escalation owner and next check | | |

The first blind count is retained. Compare the cash shortage field in paise with float plus net receipts less refunds after count. Any mismatch calls for a second count and investigation. Do not alter original entries, infer guilt or deduct wages. Cash drops, transfers, deposits and final shift sign-off still need separate procedures.

## Purchasing and reconciliation

Use admin to draft a single-SKU purchase and controller to confirm it separately. Have warehouse staff at the destination record actual deliveries. Enter the supplier invoice once with the supplier reference and invoice date. Compare ordered, received and invoiced quantities and value. A short receipt keeps the invoice disputed until the balance arrives. Never enter a fictitious receipt to clear it. Escalate price or permanent quantity differences with the source documents.

For a refused publisher claim, record returned parcels first. When the publisher disposes of the copies and sends a certificate, submit **Supplier disposal without return** on the case. A second administrator reviews it under Supplier adjustments. It records a damage loss for the disposed copies and leaves the payable unchanged. Verify each parcel and certificate against the outstanding quantity. A supplier credit requires a separate verified note. Review stock count exceptions with an independent count and reason. Follow the [count procedure](ops/purchasing-and-counts.md) for a fresh count or independently approved adjustment. Reconciliation flags unresolved counts, disputed invoices and overdue transfers. Preserve source records and stop sign-off on any discrepancy.

Pause school intake for the selected event only. Verify the event before resuming. Continue authorised pickups for existing orders. After migration 004, request fresh family confirmation for previously submitted and claimed orders. Check that approved holds and funded orders remain intact.

## Full-set discounts at the web counter

1. Sign in as an administrator. Choose Stock control, then Full-set discounts. Check the school, class and language in the recipe ID.
2. Open the recipe, enter a whole number of basis points and give a reason. 500 means 5%. Zero ends an active discount. Choose Propose discount. The previous rate stays in force until approval.
3. A different administrator opens the same recipe and compares the current rate, proposed rate, proposer and reason. Choose Approve discount or Reject change. Only one pending change is allowed per recipe.
4. Refresh and verify the active rate. A changed approval invalidates earlier bag quotes at checkout. Cashiers must review those carts again. Rules remain active until replaced or disabled. Guest orders and loose items have separate pricing.
5. For a return, compare the refund request to the net price on the original receipt. When several groups include the same SKU, the current calculation applies the return to units in invoice order. Escalate ambiguous returns before approving them.

The pricing migration starts with no discounts. The 5% rate is a synthetic test case. Receipt totals use integer paise. For a fractional paise, the full-set discount rounds half up and residual paise go to the largest fractional remainders, with SKU as the tie-breaker.

## Split counter payments and counter discounts

Administrators set location rules under Stock control → Counter discount rules. Choose Rule type: Percent of loose total (basis points, so 500 is 5%, or 0 to disable) or Fixed amount off in paise. Enter Minimum loose total in paise and a reason. A second administrator must approve or decline the draft. Only the newest approved rule with value above zero applies, and only to loose lines whose gross meets the minimum. Sealed bag lines keep their set pricing. The quote freezes the rule. If the active rule changes before payment, the cashier must review the sale again. Line discounts feed refunds and partial pickup releases. A rule cannot make a unit free; each loose unit keeps at least one paise.

Checkout accepts Cash, Card and Split cash and card. Card is a manual slip record with a reference. Card amount cannot exceed the total. Change comes only from cash. Drawer counts, shift shortages and refund capacity subtract card from the receipt amount. Card journal entries post to Bank. Refunds remain cash-only from the drawer. Check tender_drift, card_receipts and card_journal in reconciliation before sign-off. A manual card reference is not bank settlement evidence.

## Reconcile separate counter handovers

Finance shows the prepaid balance for counter orders awaiting issue. Download Excel and compare the Paid pickups sheet against the Invoices and Control sheets. The report lists the invoice once per reservation line and shows its value only on the first line. Check the stock location, quantity, issuing employee and time. Timestamps marked UTC differ from school register dates, which use Kolkata time.

At collection the cash receipt posts against advances. The included units remain physically present and unavailable for another sale. Exclusions go back to loose stock immediately. A confirmed handover reduces both stock and reservations, releases the advance to sales and posts cost of goods sold. The weekly school register records the sale on issue and cash on collection.

At shift close, count reserved units separately and hand the outstanding list to the next supervisor. The system leaves the liability open until issue. For missing goods, disputed handovers or cancellation before issue, stop and preserve evidence. The normal return function blocks pending pickups. For verified unissued goods use the refund review procedure below. Automatic expiry escalation remains open.

### Multiple visits for one prepaid invoice

Compare Paid pickups with Pickup releases. Paid pickups lists each original reservation, units already issued and units still reserved. Pickup releases shows each visit from migration 007 onward, with the employee, UTC timestamp, item quantities, released value and prepaid balance after the visit. Visit amounts appear once per code version to avoid double counting. Earlier completed pickups remain in Paid pickups.

If four ₹100 copies are paid for and one is collected, the drawer has received ₹400. The sale recognised at this visit is ₹100. The other ₹300 stays in advances. After the remaining three copies are collected, advances for that invoice fall to zero. No additional receipt is required. Keep disputed pickups for supervisor review. A normal refund remains blocked until the invoice has been fully issued.

### Prepaid demand and receipts

For each location and title compare Paid pickups, Backorder allocations and Pickup releases in the workbook. Allocation reserves stock by invoice order. Only physical handover releases the corresponding advance. There should be one original cash receipt even across multiple visits. Investigate discrepancies in stock, allocations, pickup or cash before allowing further issues. Preserve the invoice and movement history. Do not edit allocations or create a balancing sale.

For a target of 20 free copies with none on hand, three waiting prepaid copies and five timely incoming copies, the draft requires 18. After all five arrive, three are reserved and two are free. The need stays at 18 through collection. Review missing targets manually. Verify incoming quantities independently before placing an order. Waiting orders require individual review before cancellation.

### Review overdue collections

Open Pickup review and select Refresh at the start and end of each shift. The queue covers all locations and lists pending invoices in deadline order. Check the location, balance, ready units and waiting units. The local rehearsal uses these settings.

| Status | When it appears | Action |
|---|---|---|
| OPEN | Less than seven days since payment | Check expected stock and separate ready copies |
| DUE | Seven days after payment | Check receipt and stock records with the counter team and record next steps |
| ESCALATED | Eight days after payment | Refer to the responsible manager and document the decision |

Use Record review to append a note. Never include customer details, passwords or pickup codes. Refresh after a conflict and check what changed before adding a new note. Notes and partial collections preserve the original deadline. No overdue balance is forfeited. A final collection clears the active row. Finance → Download Excel retains Pickup review and Review history, including balances in rupees at each review. Times in the workbook are UTC.

Status is calculated when the queue is read. There is no external notification. The database policy pickup_review_policy defines review_after and escalate_after, initially 168 and 24 hours. Obtain business approval before using real deadlines. Changes apply only to future payments.

## Pickup refunds and device exceptions

In Pickup review, inspect the uncollected lines, remaining prepaid amount and reason. Verify the original receipt, prior releases and counted goods independently. Compare the payment and refund shifts. An earlier payment may be refunded by the original cashier in a later open drawer at the same location. Verify available cash before approving. Never reopen the old drawer or change its count. Approve or decline with a note. Approval leaves the customer credit and inventory holds in place until the original cashier posts the cancellation. Declining returns the pickup to normal service. A recent MFA sign-in is required for invited administrators.

Match the Cancellations worksheet to the requester, reviewer, reason, amount, drawer and physical payment record. Drawer control subtracts returns and pickup refunds separately. The original receipts remain gross. The cashier must never pay twice after a timeout. Reconcile partial releases separately. Do not reuse an unpacked bag identifier.

Staff access lists outstanding and quarantined allocations. Check each sealed ID and every opened bag’s remaining components. The server shows only synced activity. Keep intact bags separate from loose copies until the phone syncs and returns its allocation. A revoked device remains a potential source of unsent receipts. Secure physical goods and preserve the encrypted queue. Do not reclaim its stock based on expiry alone. Use [supervised recovery](ops/recovery-and-access.md) for independently verified receipt, stock and drawer evidence. Missing evidence keeps the case open.
