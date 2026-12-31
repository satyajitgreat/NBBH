# Administrator manual for local verification

## Payment review and incident controls

Open **Administration → Digital payment exceptions**. Compare every callback and independent bank finding before confirming a payment decision. Use **Download payment review register** to check cases against membership, dates and settlement fees. A finding records evidence only. No approval here transfers money. See [payment and service procedures](ops/service-9.37.md).

For a school intake problem, use **Stock control → School intake**. If transaction integrity is uncertain, follow the [incident pause and independent restart procedure](ops/incidents.md#stop-new-transactions). Check every outstanding till separately. Stop any independent posting tools. Technical recovery does not authorize reopening.

## Routed warehouse deliveries

In Trade choose ROUTED and select **Issue warehouse stock** or **Issue shop stock** for goods you hold. Leave the default for publisher-direct delivery. Check the source before approving a quotation or a delivered order. Each order uses one location. A publisher-direct order reserves only credit. When issuing shop or warehouse stock, the first delivery attempts to reserve the full order. For a shortage, reserve selected copies first. Match the final number on the pick sheet to the revision in Credit quotations, refresh balances and discard older sheets after any allocation or delivery. Confirm the cost and delivered quantities against the signed evidence. Release any unneeded reservations after posting deliveries. Return sound copies to the issuing location and separate damaged copies for inspection.

## Representative checks and historical publishers

Open **Trade → Representative checks and historical publishers** over HTTPS or localhost. Keep the original documents in the approved records store. Use the same original electronic file for each review. The browser records a fingerprint without sending the file. Pending entries display WITHHELD. Completed entries and exports show only the first 12 characters for reference. The ERP compares all 64 characters when reviewing a file. Two different scans of the same page may not match. Check authenticity separately with the school or publisher.

1. Under **Verify, renew or disable a representative**, enter the school account, authority, representative code and name exactly as authorised. Use zero for a first revision. Add the expiry date, evidence reference, issuer, issue date and a school appointment letter. Avoid government ID numbers.
2. A second administrator checks the school and named person, obtains the document independently, selects it and records findings. Approval requires matching file contents. Decline a mismatch or an unsupported claim and preserve the reason.
3. To withdraw authority, use the current revision, same name and code, select **Disable this authority**, and provide the withdrawal document. A renewal also requires independent review. After a change submit fresh agreement terms. For a different person create a new authority.
4. Search **Direct invoice lines** by invoice or title. For **Review required**, compare the publisher to the original supplier invoice. Enter the verified publisher ID even if unchanged. Attach the invoice evidence for independent review. Resolve pending reports and reverse incorrect set-offs before moving an affected publisher. Never reverse a valid settlement solely to remove a warning.
5. After approval check **Direct payables**, **Invoice publisher history** and **Authority and supplier checks**. The original snapshot stays visible. The correction changes which publisher can receive credit and leaves the school debt and journal totals unchanged.

## Route agreements and publisher balances

1. In Trade open **Route agreements and direct payables**. Select **Propose agreement or revision**. Enter the school account, invoice authority, representative ID, signed document reference, evidence, reason and last valid day in India. Use revision zero initially. Verify the representative first. Choose the signed agreement file separately from the appointment letter. Its last valid day cannot exceed the representative’s expiry.
2. Tick only the methods allowed by the signed agreement. An instrument payable to NBBH allows bank receipt. Agent remittance allows collection and transfer to NBBH. Documented publisher adjustment allows direct delivery set-off. List the permitted publisher IDs separated by commas only for that method.
3. A different administrator checks the evidence and approves or declines. Refresh agreements to see the current revision. To change methods use a new reference and the latest approved revision. Submit an empty method list and no publishers for suspension. Use a new authority ID for another representative.
4. Search the register by school, invoice, representative, authority or publisher. The exposure view shows debt, custody, remittance, set-off and the age of the oldest remaining collection. Direct payable rows show the balance for each publisher. Review signed historical invoices before using migrated publisher mappings.

## Collection corrections

Under **Report settlement**, explicitly choose a permitted method and record an instrument with a unique reference and proof. A second administrator verifies it. For a documented publisher set-off on a direct invoice, check the signed authority, enter the total in INR and divide it among the eligible publishers. The allocations must sum to the total. Each allocation must fit its publisher’s remaining payable. The combined amount cannot exceed custody. Leave unused rows blank. Leave excess funds in custody until separately settled. A set-off does not reduce school debt again.

Use **Open settlement dispute** to hold new reports and verification. While the dispute is open, the invoice is unavailable for customer receipt allocations, balance applications, credit notes and physical returns. Earlier proposals cannot post against it until resolution. Refresh customer balances and recheck the invoice before proceeding. A different administrator records findings and proof in **Collection history and reversals**. Refresh collections to see changes. Resolving a case makes no journal entry. Decline an incorrect pending instrument or request a partial or full reversal of a posted amount with fresh reference, evidence and reason. A different administrator checks and approves or declines. Correct remittances and publisher set-offs before reversing the underlying collection if custody is insufficient. The app records adjustments only. Confirm actual funds separately. Investigate missing original journals before correcting legacy entries.

For a reversal spanning several publishers, enter the amount to restore to each affected publisher. Only those payable balances reopen. If terms change before verification, decline the outdated report and submit a fresh reference under the new terms.

Review **Route agreements**, **Routed exposure**, **Direct payables**, **Publisher allocations**, **Collection evidence**, **Collection reversals**, **Route disputes** and **Trade** in the administrator workbook. Check column units before comparing INR and paise.

## Cancelling a purchase line

In Stock control choose **Change supplier commitment** on a signed order before invoicing. Set only unreceived titles to zero, keep at least one live title and enter the revised arrival, supplier reference and reason. Use whole-order cancellation if no goods are needed and none have arrived. A second administrator checks quantities in Supplier adjustments. After approval a cancelled line stays on record. Receive and match invoices against live titles only. Raise a new order if the cancelled books are needed later.

## Commission agreements and payouts

Open Trade and expand School commissions and period close. Select the primary school event, any additional events, inclusive IST dates and the commission terms. Check the beneficiary. A blank payee on a new proposal uses the primary event name. Enter the correct payee explicitly when it differs. The reviewing administrator sees the name and terms before approving.

To revise an approved agreement select its reference and enter all replacement terms. Keep the same primary and additional events and original end date. The start date must be within the original period, outside closed dates and before any sales in the replacement window. Approval ends the prior version on the previous day. Earlier eligible sales and subsequent returns on those sales remain on the original version. A charged fixed fee cannot be charged again in the same agreement period.

1. Check accrued, paid, reserved and outstanding amounts. Request all or part of the available balance using a new reference. For a legacy agreement with no named payee, submit the beneficiary from the signed agreement for independent verification. Only one such request can await approval.
2. A different administrator verifies the payee, balance and evidence before authorization. Declining releases the reservation. Authorization by itself posts no bank movement.
3. Refresh before transferring funds. Check that returns have not reduced the outstanding balance. Arrange the transfer outside the ERP using your approved bank process. The requester records the actual bank proof once. Cancel only if no transfer occurred. Never substitute another beneficiary or split an already reported transfer to clear a warning.
4. Match the resulting outgoing bank entry using its proof reference. Investigate duplicate proof or an overpaid balance before further payments. An overpayment remains visible until resolved. No automatic debit or recovery takes place.

## Commission recoveries and corrections

In Trade open School commissions and period close. Refresh accounting and expand Adjust voucher on the original payment.

- For an actual receipt from the beneficiary choose Record funds received. Enter the amount received, the incoming bank proof and evidence. Submit each receipt once. A different administrator verifies the bank credit before approving. The amount cannot exceed the smaller of the overpayment and the remaining net payment. Match the resulting incoming journal using its proof.
- For an incorrect entry choose Correct posted value or proof. Undo active statement matches first. Enter the entire correct payout amount and proof. For a void enter zero and leave proof blank. Explain the error. A pending correction removes that entry from matching until review. Declining restores the candidate. Approval reverses the original posting and creates a replacement only for a positive amount. Match the replacement to the correct statement.
- Use the original beneficiary and agreement. No money is transferred automatically. Review original, revised, recovered and net paid amounts together. After a recovery, the corrected payout must cover the receipts already recorded. A payout correction changes the outgoing posting only. Do not create a fictitious payment to offset it.

## Correcting a recovery receipt

In Trade expand School commissions and period close. Find the paid voucher, check the current receipt proof and journal ID, and select Correct receipt. Undo any active bank match on that receipt before requesting a change.

1. Enter a unique correction reference, the entire correct receipt amount and its bank proof. For an amount-only correction keep the same proof. For a void enter zero and clear the proof. Explain the discrepancy.
2. A different administrator checks the original bank record, proposed replacement and evidence. Pending corrections temporarily remove the old receipt from bank matching. Declining releases it unchanged.
3. After approval, check the outgoing payout, recovered total and remaining overpayment separately. Match only the new positive receipt to the bank. A void reopens the amount for recovery. No bank transfer is initiated.

## Linking costs to a sale

In Economics open Supplier links and missing costs and select Refresh sale costs. For a school event sale, verify the invoice, SKU, receipt batch and delivery documents. Select the sale cost line and the matched purchase. Check the retained units and landed amount, enter a unique reference and document the evidence. A different administrator reviews and approves or declines. To correct an assignment, select another purchase or Remove current link.

One approved assignment covers the entire positive SKU line, using one or more matched purchases. The purchase must cover the quantity after supplier credits and other assignments. Verified credits and approved landed charges create dated management adjustments. See Dated supplier changes and the Cost adjustments worksheet. Supplier basis shows the cumulative difference for lines sold or returned within the report dates. If credits leave insufficient units or a negative basis, the affected purchase is suspended. Review the linked sales and remove or replace unsupported links. Returns reverse their original share. Trade invoices retain their explicit cost.

## Splitting a sale between suppliers

1. For an additional supplier open Trade, then Publisher terms and cost history. Enter the alternate publisher ID, the exact SKU, dates, quantity range and documented rate. Check Authorize an alternate supplier. Another administrator verifies the evidence. The default publisher stays unchanged. A general discount alone cannot authorize a different supplier.
2. After receipt and invoice matching, open Economics, then Supplier links and missing costs. Refresh and choose the sale line. For multiple units select Split across purchases. Enter units against at least two different purchases of the same SKU. The sum must equal the sold quantity.
3. Check the sequence on screen against the source documents. A return uses that sequence. The approver should check quantities, supplier IDs, remaining purchase capacity, freight and credits. Refresh and resubmit if the basis changes during review.
4. A new assignment replaces all previous parts. To consolidate, select one matched purchase with enough retained units. To remove the assignment, use Remove current link. Check Dated supplier changes and the Supplier basis worksheet.

## Recovering costs by delivery

In Trade open Publisher terms and cost history, then Recover historical costs. Match the delivery source to its dispatch and stock movement. Separate releases of one invoice have separate sources. Compare delivered, moved and costed quantities. Unissued reservations are excluded.

Enter documented unit costs only for the quantities shown. An independent administrator checks the delivery and approves the evidence. Missing movements stay visible in Delivery evidence exceptions. The ERP withholds journal repair until the evidence agrees. Resolve the underlying records, refresh and review the remainder separately. Never invent a movement to clear an exception. A sale without a posted cost needs the separate journal review described below.

## Filtering the whole report

Under School profitability by period use Report channel and Cost completeness before selecting Show profitability. Retail and pickup includes event sales. Direct school credit and Routed supplies require approved invoice links. Common expenses and fees appear separately so they are counted once when channels are combined.

Supported means recorded costs reconcile to signed postings through the cutoff, or the entry carries approved trade costs or recorded common expenses. Needs review includes estimates, missing or inconsistent line evidence and suspended supplier costs. Unassigned amounts appear in the common review scope. These checks cannot verify original documents. The workbook follows both filters, including its supporting sheets. Posting channel and Posting evidence inside Sales and cost review narrow only the on-screen list.

## Repairing missing costs

1. Check Cost posting differences against the invoice, SKU lines, original journal, returns and stock movements. A positive change increases cost of sales. A negative change reduces it.
2. For missing SKU lines open Recover historical costs. Provide original unit costs and have a second administrator verify them. Existing posted totals must tie. Fully unposted direct sales require matching stock movements, no refunds, no deferred pickup and positive cost evidence for every SKU. Never estimate an undocumented cost.
3. Refresh sale costs after allocation. Submit a separate journal correction with its own reference. A different administrator checks the source and the signed difference. Approval posts once in the current open period. Verify the posting ID, remaining differences and stock reconciliation. Investigate unsupported or partial records with accounting.

## Profitability as of a time

In School profitability by period enter As of IST for a historical view. Leave it blank for current approved information. Date filters restrict posting days within that cutoff. Use the school and year approved at that time or select an event if the old code is no longer listed. A future cutoff is rejected.

The workbook shows the same cutoff, supplier variances, journal sources and collection postings. The School supplies tab uses invoice dates and reconstructs outstanding debt, remittances and custody at the selected cutoff. Use Verified collections to inspect individual receipts. Compare a historical report with a current report for the same date range to see later assignments, credits and corrections.

## Reviewing sales and cost evidence

Under School profitability by period, run the report and expand Sales and cost review. Choose a posting channel and select Needs review. Compare the journal number, event, source and invoice with the workbook. A flag identifies a missing invoice or channel, a cost posting with no supporting lines in scope, or a difference between the posted cost and the sum of signed line costs. Check date boundaries and return dates before investigating a difference.

The filters narrow this list only. Excel and school margins retain the original scope. A sale with no corresponding cost posting may still have no flag. Check that expected costs were actually posted before signing off.

## Trade accounts and school supplies

First verify the school code and event years under School and academic year links. Then open Trade accounts and school supplies in Economics.

1. Link the school credit account to its permanent school code. A second administrator checks the evidence and approves. This step alone adds no sales to a school. Wholesale accounts stay separate.
2. Assign each confirmed school or publisher-routed invoice to the matching event and year. Verify delivery proof and collection authority. Submit for independent approval. Refresh trade links after another administrator acts.
3. Review the event and academic year results. Direct school credit and routed supplies appear separately. Verified collections, custody and remitted amounts remain separate from sales. Open the scoped workbook for invoice evidence and the individual verified collections.
4. To move an invoice, request a new assignment. To remove it, select Remove link. Clear affected invoice assignments before changing their event year or account code. Remove the account link before removing its last school event. Decline stale requests and resubmit against the current versions.

Links apply to the original invoice and subsequent adjustments using each journal’s posting date. The School supplies tab selects invoices by posting date and shows current balances. Verified collections uses collection and remittance posting dates. A later credit can therefore affect a period even when the original invoice falls outside that window.

## School identity and academic years

In Economics open School and academic year links. Select the event, enter the permanent school code and registered name, and use the calendar year in which the academic year starts. Submit a reference and supporting evidence. Another administrator checks the event and approves or declines. Reuse the exact code and name for all years of one school. Similar names alone never merge records.

For a wrong link submit a replacement or remove it through the same review process. Refresh links before reporting. The latest approval applies to the entire event, including earlier postings. Journal entries and archived link decisions do not change.

In School profitability by period select the reporting school and leave academic year blank to compare years. A selected academic year filters events. Optional IST dates further narrow the postings within those events. A year with no recorded activity has no margin row. Unlinked events remain in all-event totals and are listed separately. The workbook includes Academic years and Event mapping with the approved reference. Combined margins divide summed contribution by summed sales.

## Profitability by period

Open Economics and expand School profitability by period. Select a school event or all events, then optionally filter by inclusive IST dates. The workbook follows the current filters. Review recorded direct costs, outstanding estimates and shared overhead separately. Combined percentages use total profit divided by total sales. Nonpositive sales have no margin percentage.

Expand an event to inspect journal IDs, cost assignments, historical SKU costs and commission lines. Channels come from recorded cost history. Unlinked journals stay visible. Subperiods charge the full fixed fee at first eligible handover. Reviewing or paying the fee later does not charge it again. Unassigned expenses are shown across all locations for the date range. This provisional management view does not infer school links from similar trade account names.

## Expense assignment

1. Open Economics and review the source documents. Paid cash vouchers already appear here. For a new unpaid non-stock bill enter a unique reference, payee, evidence ID, rupee value and reason. A different administrator checks the proof and approves or declines. Approval records an accrual. Never re-enter a paid voucher.
2. Select a posted source. A school till expense defaults to that school. For a manual split add one row per destination and use. Choose Direct for school expenses, Shared for documented overhead or Landed for a purchase line. A direct row may replace one entire estimate for that school. Leave it blank for a separate cost. Any remainder stays unassigned.
3. For freight or handling shared by purchase lines, choose retained units or net goods value and add each line once. Both methods distribute the entire source. Verify the proposed paise before another administrator approves. Zero weights and shares below one paise are refused.
4. Approval replaces the full previous split. A manual revision without rows releases an existing assignment. Decline stale proposals and submit a new reference after a price change, delivery or supplier credit. Check active rows marked as changed. Prior approvals remain visible. Release an allocation before correcting the source amount.
5. Expand a school to see its contribution and shared costs. Review missing bills, residuals, estimates and provisional purchase prices before using the figures. Landed goods and supplier credits shows retained units and any residual paise. Use the administrator workbook for journal IDs, sources, line IDs, credit differences, review history and linked estimates.
## Delivery exceptions and reconciliation

Apply migration `063.sql` through the normal migration runner before starting the updated API, reporting process and staff portal. Existing receipts and sealed transfers retain their IDs. The new workflow covers school sets sent from the booklist's packing station to a receiving location. It uses the existing WAREHOUSE role at each end. Managers see their location and administrators see all cases. The independent opening rules still apply.

**Delivery exceptions** records one rejection per original transfer. Original dispatches remain in history. School totals exclude rejected legs, and the dashboard shows cases still awaiting replacement dispatch separately. Live workflow shows rejection and return events. Packing counts are gross operations, including replacements. A replacement rejected again starts a linked case.

Run `node scripts/reconcile.mjs` with the normal reporting environment. Check `awaiting_return`, `awaiting_replacement`, `replacements_in_transit` and `replacements_acknowledged`. An unreturned bag stays in transit custody and can become overdue. A confirmed warehouse return removes its transit balance without a school receipt. The report checks the original movements, custody locations, independent packing checks, replacement route and matched receipt. Inconsistent records increment `return_drift` or the existing stock and seal checks and fail reconciliation.

### Return inspection

Apply migration `064.sql` with the normal migration runner before upgrading the API, report and staff portal together. Migration 064 assigns tasks for existing returns without replaying their stock movements. Every new warehouse return creates an origin-station task per title for each nonzero quarantine or shortage quantity. Operators can split a line into groups of different conditions. The school acknowledgement never releases stock.

In **Return inspection**, administrators can see all stations. Station warehouse users record physical checks, searches and recovery. Managers have read access at their station. Use **Awaiting review** to compare the count evidence, observations and cost before deciding. The operator who submitted an inspection or proposed a loss cannot approve it. Use **Request publisher return** on an inspection with a matched purchase before deciding on a write-off.

* Release saleable copies to their original station. Approved damage debits Damage and credits Inventory at recorded cost.
* A recovered copy moves from shortage to inspection once. Declining an unrecovered loss request reopens the search. Approval debits StockVariance and credits Inventory at recorded cost. This records no sale, school receipt or publisher credit.
* Use **Export inspection CSV** for the current filter. The inventory value and ledger on screen cover all locations. The filtered write-off total includes damage and confirmed missing copies.

### Publisher settlement

Apply migration `065.sql` through the normal migration runner before updating the API, report and staff portal together. It preserves previous credit, refusal and disposal records. Existing written-off cases stay closed.

Use **Return inspection → Show tasks → Publisher claims** for books returned by schools. Find the school, SKU, order, dispatch, parcel or credit reference. **Stock control → Damage and publisher returns** also covers loose stock and refused claims. The matched order balance covers all lines, so count it once per order when using the CSV. Financial details are available to administrators only.

* An approved exchange restores like-for-like copies at the original station. It leaves the amount payable unchanged. A credit at cost reduces both the payable and inventory. Do not record a write-off as well.
* Review the [publisher procedure](ops/purchasing-and-counts.md#publisher-replacements-and-credit-notes) and **Supplier ledger** before authorizing payment. Other unresolved claims on the same purchase keep payment paused.
* Run `node scripts/reconcile.mjs`. Check `publisher_awaiting_dispatch_books`, `publisher_transit_books`, `publisher_replacement_review_books`, `publisher_replaced_books`, `publisher_credited_books` and `publisher_credit_paise`. The publisher figures cover all inspection sources. `return_publisher_books` counts original school copies routed to publishers, including closed cases.
* Compare `inventory_value` with `inventory_ledger` and `purchase_payable` with `purchase_ledger`. Inspect any nonzero `inspection_drift`, `publisher_replacement_drift`, `return_drift` or `supplier_drift` before closing. Open claims can reconcile while the supplier response is pending.

Run the existing reconciliation command. `original_quarantined_books` and `original_missing_books` preserve intake counts. `quarantined_books` and `missing_books` report remaining quantities. Review these and `return_inspection_books` even if accounting balances agree. `return_loss_review_books` is included in remaining shortages. `recovered_books` counts movements into inspection and overlaps final outcomes. The final outcomes are `return_restocked_books`, `return_damaged_books`, `return_lost_books` and `return_publisher_books` (handed to the separate publisher process). Amounts are in paise. Investigate nonzero `return_drift` or `orphan_return_inspections` before sign-off.

## Restock and migration previews

Use the [restock procedure](ops/purchasing-and-counts.md#restock-and-incoming-supply) to set local planning targets and interpret the two new workbook tabs. Use the [archive comparison](ops/archive-comparison.md) on isolated exports to reconcile reviewed school aliases and payment summaries. A forecast or archive comparison cannot post entries.

## Credit quotations and customer orders

Open **Trade → Record delivered order** and select **Prepare quotation before delivery**. Enter the quotation reference, debtor, delivery channel, validity in Indian Standard Time, due date, collection authority and title lines. The due date must be on or after the last valid date. **Commercial terms appear on the customer quotation.** Keep private notes and cost data out of that field.

A second administrator reviews selling rates, costs and the proposed terms in **Credit quotations**. After approval, download the customer Excel quotation. It includes quoted titles, quantities, selling rates, totals and terms. Unit costs, the collection authority, stock locations and credit review decisions stay in the staff portal. The customer quotation does not grant credit. Check approval in the portal before release. An open quotation can be cancelled before acceptance. Expired offers cannot be accepted.

Record the customer's purchase order reference and evidence before entering delivery proof. The same debtor cannot use that PO twice. Acceptance alone creates no stock or credit hold.

1. Check the party limit, posted debt and commitments. If the order would exceed the limit, open **Request credit exception**. Enter the maximum additional INR needed, the business reason and an expiry in IST. A different administrator reviews the request and records the decision. An exception applies to this order only. Use it before expiry. If the party is already over its limit, settle that excess first.
2. Choose **Reserve order** for all copies or **Reserve selected copies** for the copies available now. Enter zero to skip a title. Both options commit credit for the entire order. Only the chosen copies at the issuing location are held. A failed reservation leaves the prior balance unchanged. Direct routed orders hold credit alone.
3. Download the pick list and check the physical copies. **Add reserved copies** allocates more stock after replenishment. Unallocated units stay on backorder. Skipping the reservation step makes the first delivery attempt to reserve the whole order.
4. Record the delivered quantity for each title, a unique invoice reference and delivery proof. For a wholesale carton shipment choose **Add carton** once per box. Give each box a unique label. Split a title between boxes as needed. Each title's carton counts must add up to its delivered quantity. Download the challan and compare it against the labels.
5. Another administrator confirms each invoice in Trade. Posting issues the held copies and converts the financial commitment to debt at the agreed selling rates. Expiry of a previously used exception does not prevent posting that commitment.
6. Repeat for the balance. Post all pending deliveries before closing the remainder permanently with **Release undelivered balance**. Record the cancellation evidence. Only unused holds are released. Posted invoices remain intact.

The administrator Excel export includes **Credit exceptions** with reviewer and applied amount, **Carton contents** by invoice, **Backorders** by PO and SKU, **Credit balances** showing remaining capacity and **Party statements** showing running debt by record time. A verified bank receipt or authorized collection reduces debt. A later remittance settles custody without reducing debt again. Keep the full workbook internal.

## Return windows

Open **Trade → Return windows**. Enter the customer ID, agreement reference, terms, first applicable invoice date and number of days. Zero means same-day returns only. Enable late requests only where the agreement permits an exception. A second administrator reviews the terms. An approved policy cannot be overwritten. Use another effective date for a new agreement.

The invoice date determines which approved policy applies. The deadline includes the last day in India. Without a dated policy, check the original agreement manually. A closed window blocks submission unless late requests are allowed. The reviewer must check any late justification and the condition of the goods.

## Cash custody

1. Open **Cash custody** and check the numbered safe drop against physical cash, the cashier, location and evidence. Sign only after receiving the full amount. Decline a mismatch with a reason. A pending offer reserves the sender’s cash and blocks shift close. An accepted drop moves custody to the safe and creates no expense.
2. Under **Safe deposits**, select up to 100 whole accepted drops from one location. Enter the unique slip reference, actual slip amount and evidence. The amounts must agree exactly. Another administrator checks the deposit slip and approves or declines. A decline releases all drops for a fresh reference.
3. Approval posts one Bank debit and Cash credit. Map the DEPOSIT- reference to the correct bank account and rail and match the journal against the actual statement. Resolve a mistaken match through bank corrections. For a mistaken posting, follow the correction procedure below. Never repeat a deposit to fix an error.
4. Under **Closed drawers**, filter to discrepancies and inspect the first count and each recount. Positive expected less counted means a shortage. Compare the **Drawer control**, **Denominations**, **Cash handovers** and **Safe deposits** worksheets. A recount preserves the first count. A ₹2,000 float plus ₹85,000 cash sales less ₹1,500 refunds and ₹60,000 signed drops gives ₹25,500 expected. A ₹25,000 first count flags a ₹500 shortage.
5. For a lost phone, settle pending handovers and count every denomination during recovery. The second administrator checks the proposed count and original receipts before approving. For a legacy pending request with no breakdown, decline it and record the physical count again.

### Authorize a payout

Check the cashier, payee, business purpose, amount and supporting voucher before approving or declining under **Cash custody**. The hold reduces what the cashier may transfer or refund. Payment requires the original cashier and a unique signed receipt. A second administrator can cancel an authorized voucher if the cashier is unavailable and no cash was paid. Record why. Check **Cash payouts** and the expense journal before sign-off.

### Investigate and sign a drawer

1. Under **Closed drawers**, expand the shift and compare the first count, denomination history, handovers, vouchers, refunds and safe drops. Use **Only discrepancies** to include any drawer that ever differed, even if a subsequent count balanced.
2. A discrepancy opens a case. Enter an evidence ID and review notes, then choose **Take investigation**. Record observations with **Add evidence**. Request a blind recount from the active cashier before **Submit findings**. Preserve the original shortage even when the recount agrees. For legacy totals or unavailable staff, preserve independent physical evidence and document the limitations.
3. Another administrator checks the evidence. **Return for investigation** sends it back for more work. A new recount also invalidates previous findings. Anyone who investigated at any stage or entered a count cannot sign, even after reassignment. A balanced shift with no discrepancy can go directly to sign-off.
4. Match every accepted safe drop to a bank statement. Confirm the latest shortage or overage and choose **Sign off shift**. Further counts are locked. A signature does not clear a remaining cash difference or post a write-off. Compare the **Shift reviews** and **Drawer control** worksheets before closing accounts.

### Correct a posted deposit

Use this only when the deposit entry itself was wrong. First undo all active matches on its bank journal. This reopens the accounting review of affected shifts. The original drawer counts stay locked. For school orders the timeline retains each signature and reopening. Check the current review status before treating the shift as signed. Choose **Correct deposit**, add a fresh reference and evidence, then submit. Another administrator must decide. While pending, the original journal is unavailable for matching. Decline restores it. Approval posts an equal opposite entry in the open period and releases the drops. Enter the correct slip under a new reference, reconcile it and review the shift again.

## School register

Under **Finance → School register**, select a school event and optional inclusive IST dates. Choose **Load school register**, compare the activity and use **Download school register**. Reload after late postings. The export reruns the loaded filters and excludes unrelated ledgers.

- Full and partial counts represent child groups. Loose units are separate. Cash and manual card tenders follow receipt date. Returns use the approving journal date. Pickup refunds include counter cancellations and unissued family books on the date the refund was paid. The invoice column is blank if the family applied for the refund before the first handover.
- Daily net cash subtracts approved returns and pickup refunds from cash collected. It excludes floats, transfers and business expenses. Collections and weekly cash already include negative entries for family refunds. Do not deduct family refunds a second time from these figures. Use Drawer control for physical reconciliation.
- Sunday activity contributes to daily totals and appears separately from Monday–Saturday totals. Only days in the selected interval contribute to each week. Verified school UPI attribution is still pending. The UPI column stays zero.

## Bank and UPI reconciliation

1. Open **Trade → Bank and UPI reconciliation**. Use an account alias such as Shop. Never include account numbers, credentials or full customer details. Download the [synthetic CSV example](ops/statement-example.csv) for the exact six columns. Keep the trailing comma when the reversal field is empty. Use up to 500 data rows per file and a unique statement reference.
2. Supply a positive amount in INR with at most two decimal places, the transaction date, BANK or UPI, IN or OUT and the exact statement reference. For an outgoing reversal, enter the original incoming transaction reference in the last column.
3. Another administrator compares the original merchant statement, account, date, direction, amount, reference and proposed journal. First open **Bank account mapping**. Select 1–100 unused journal entries for a single account alias and rail. Supply the evidence reference and submit the mapping. A different administrator checks the underlying journal references and approves or declines the request. Approved assignments stay in the audit history. Unmapped entries remain open. **Verify journal match** requires the approved alias and rail to agree with the statement. This records reconciliation without a second payment.
4. An unmatched or ambiguous row stays open. Investigate it in the unmatched bank book. If the upload is wrong, decline that row with evidence and import corrected data under a new batch reference. Resolve missing entries through the normal receipt, payout or correction workflow and refresh. Do not post another payment to force a match.
5. For a UPI receipt reversal, verify the original receipt first. Use the independent settlement reversal workflow with the actual outgoing reversal reference. The outgoing row can match after that compensating journal exists. Review the **Bank reconciliation** and **Unmatched bank book** Excel sheets at close.

### Grouped deposits and payouts

For an unmatched statement row choose **Match journal entries and fees**. Compare each source with the settlement advice and select entries for the same account, rail and direction. Enter a fee only if the merchant evidence shows the charge. The difference must be zero. Supply the evidence reference and verify. The importer cannot perform verification.

- A ₹99 deposit can settle ₹30 and ₹70 of bank receipts with a ₹1 fee. A ₹45 withdrawal plus ₹0.50 in charges must match ₹45.50 going out. Each fee posts once as a debit to BankFees and a credit to Bank on verification. The charge appears in the financial books and is excluded from further matching.
- Select up to 100 journals. **Apply from journal** starts at the unused amount. For a ₹100 receipt arriving in ₹40 and ₹60 deposits, enter ₹40 on the first row and verify the split. Refresh and use the remaining ₹60 on the next row. Include only charges for that row. For an exact single suggestion use **Verify journal match**.

### Correct a statement or an account assignment

1. For an incorrect match choose **Undo statement match** and give a reference and reason. Another administrator reviews it under **Bank corrections**. Undo linked reversal matches first. Approval marks the row REVERSED, releases only that row’s allocations and offsets its fee or fee refund in the open period. It leaves the customer payment in place. Import corrected evidence under a fresh batch reference.
2. To change an account or rail first clear all active allocations for the journal. In **Unmatched bank book** choose **Correct journal mapping** and submit the corrected values with evidence. A second administrator must approve under **Bank corrections**. Refresh before matching. An intervening allocation or route revision can invalidate a request.
3. Check **Bank routes**, **Bank allocations**, **Bank corrections** and **Bank reconciliation** in the workbook against the merchant advice.

### Verify a merchant reversal

For a genuine UPI reversal follow step 5 above and fully reconcile every part of the original receipt. Reference the original incoming statement row in the reversal field and use the outgoing book reference on the debit. Confirm the account, rail, date and returned fee from merchant evidence. A ₹100 receipt originally settled at ₹98 with a ₹2 fee can reverse at ₹100 if the fee is retained, ₹99 if ₹1 is returned or ₹98 if the full fee is returned. Use **Verify reversal and fee refund** and confirm the actual returned fee, including zero where applicable. A grouped settlement shares a single fee limit across its members. For a split payment the referenced deposit sets the fee limit. A partial reversal follows the same rule. A ₹40 principal reversal with ₹0.50 in fees returned requires a ₹39.50 debit. Use a separate reference for each posted reversal.

## Publisher terms and cost history

In **Trade → Publisher terms and cost history**, choose a publisher, optional title SKU and optional edition for that title. Enter the inclusive order dates and quantity range. Choose either a fixed net unit amount or a percentage off MRP. Supply source evidence. Another administrator must approve. Overlapping approved ranges at the same specificity are rejected.

On a new purchase, enter the exact edition if edition-specific terms apply. A qualifying edition takes precedence over SKU terms, then publisher terms. Without approved terms, the product's standard cost applies. The agreement is selected when the PO is created. Rate amendments preserve the original quote. Compare original and agreed rates, inventory standard and received variance in **Purchase cost comparison** or the **Purchase basis** workbook sheet.

Open **Sold and returned costs** to see the latest 500 allocations. **Sold costs** in the main workbook contains all recorded allocations. Negative units link to the original allocation. Costs remain server-side and are not included in a cashier's offline allocation.

For older invoices without proven line costs, open **Recover historical costs**. Use the original archive to enter a documented unit cost for each SKU. The invoice quantities and total posted cost cannot be changed. A second administrator checks the archive reference and approves the breakdown. Approval leaves the original journal intact. If a cost is missing or the source does not support a consistent unit amount per SKU, stop and obtain source records before attempting a refund.

## School commissions and period close

Open **Trade → School commissions and period close**. A second administrator must approve each request.

- Choose the primary school event and, only if the agreement covers them, the additional events. Enter the effective dates, reference, evidence, percentage or fixed amount, optional cap and excluded SKUs. Submit and approve before the first sale in that period. Overlapping agreements and retrospective changes to posted sales are rejected. A school without an approved agreement earns no new commission.
- At handover the system counts the original net line amount. Pending pickups, excluded lines and credit sales do not count. A fixed fee is assigned entirely to the first eligible handover across all selected events and counters. Later returns leave that fixed fee in place. Percentage agreements use the cumulative eligible amount after approved returns and round half up to the nearest paise. The cap applies to the whole period. Check **Accounting decisions** and **Commission activity** in the main Excel export.
- For a close, reconcile the books and all unresolved items first. Select **Period close**, enter a completed day in India and submit the evidence. Compare the number and total of journal pairs with the trial debit total through that day. A changed ledger requires a fresh request. **Lock period permanently** closes that day and every preceding day across all locations. No reopen operation is provided.
- To correct a closed Expense / Accrued pair, select **Correct a locked expense** and enter the corrected total, including zero for a full reversal. The second administrator checks the original source and authorizes the difference. It posts in the current period once. Use the corresponding business workflow for customer or supplier corrections.

## Financial books

Open **Trade → Financial books**. Enter optional inclusive dates and the exact journal location, such as A, shop or trade/School-A. Load the report and select an account to inspect its source entries. Cash flow combines cash and bank movements and omits transfers between them. The balance sheet includes retained results from earlier periods. Location balances describe postings tagged to that location. They do not revalue stock transferred between sites.

**Download financial books** runs a fresh query using the loaded filters. Refresh the screen if more transactions have posted. Narrow the range for more than 50,000 journal pairs. The workbook includes the journal, cash and bank books, trial balance, profit and loss, balance sheet and cash flows. See the [posting matrix](ops/accounting.md) for scope and assumptions. These management accounts require accountant validation before statutory use.

## Returns, refunds and reversals

Open **Trade → Customer receipts and credit notes → Returns, refunds and reversals**. Choose a settlement account. The first administrator records the request and a different administrator compares the evidence with the original document. Refresh customer balances after another person completes a step.

### Inspect a credit-sale return

1. Select the original posted school, wholesale or warehouse-fulfilled routed invoice. Direct publisher shipments do not create shop stock. An invoice with a pending physical return or an open route dispute is unavailable for a new return. Check the request history and resolve any hold before refreshing balances. Verify customer eligibility and the agreed return window against the source records.
2. Record total copies received for each title and how many of those copies are damaged. Keep all copies physically separate from saleable inventory. Enter a unique action reference, intake evidence ID and reason.
3. The reviewer recounts each title and checks the amount before accepting. If the price has changed because another credit posted, decline the stale request and enter a corrected intake. Record the disposition of refused goods in the decision evidence.
4. On acceptance the ERP restores usable copies to the issuing site and puts damaged copies into Inspection at that site. Follow the [inspection procedure](ops/purchasing-and-counts.md) for damaged stock. The linked credit note first clears any remaining debt on the original invoice. Unused credit stays with that customer.

The return value uses the billed line less previously issued credits, divided across remaining copies. Partial calculations round down to paise. Returning the last units absorbs any rounding difference. For example, two ₹90 copies with a ₹10.01 adjustment leave ₹169.99. The first returned copy earns ₹84.99 and the second earns ₹85.00.

For an exchange, choose **Add replacement title** during intake. Supply the new invoice reference, delivery evidence, due date, quantities and selling rates. Verify the replacement stock and total before **Approve exchange**. Approval posts the new invoice and applies the available return credit automatically. Collect any difference or retain the unused credit. No additional refund or credit should cover the same copies. If the replacement cannot post, the request stays pending without a partial stock or financial posting. The **Exchanges** sheet shows the linked documents and applied amount.

### Record a bank refund

Select **Request bank refund** and a receipt or credit note with unused funds. Verify the original payment route and payee against the evidence. Enter the requested amount, reference and reason. Once another administrator authorizes it, those funds cannot be allocated again. The ERP does not initiate a transfer.

After confirming payment through the bank, enter its unique transaction reference and completion evidence. Use **Record bank payout** once. If the bank outcome is uncertain, keep the authorization open and investigate. Use **Cancel unpaid refund** only after confirming no transfer occurred.

### Correct a posted customer document

Select **Reverse a customer document** to correct an erroneous receipt, credit note or allocation in this register. For a receipt enter the principal to reverse, up to the remaining principal displayed. Credit notes and balance applications reverse in full. The server consumes any unapplied amount first, then reopens invoice allocations in ascending invoice reference order. Verify that order against the correction evidence before approving. Reverse dependent allocations first. Active or completed refunds, linked physical returns, related credits and credit-limit conflicts can prevent reversal. A reviewer must verify the evidence independently. Keep the original and compensating documents together.

The administrator workbook lists inspection quantities and credit-note links under **Customer returns**, and approval, cancellation and payout references under **Customer actions**.

## Customer receipts and credit notes

In **Trade → Customer receipts and credit notes**, choose a settlement account. Check the account and invoice references against the customer's instructions. Amounts on the screen use rupees. Payment balances and credit notes are shown separately.

1. **Bank receipt** records one bank transaction. Enter the transaction reference, evidence ID, internal reason and full amount. Enter the amount to apply beside each invoice. Leave the allocation fields blank for an advance. Use one workflow per bank transaction. The system checks payment references across the single-invoice and multi-invoice screens.
2. **Customer credit note** records a commercial reduction. Select the original posted invoice, including a paid invoice if needed. Enter the adjustment for each affected title. Cumulative credits cannot exceed the original billed value per title. The credit first reduces that invoice. Excess stays available on the account. Do not use this action as evidence of a physical return or a cash refund.
3. **Apply unused balance** distributes all or part of one posted payment or credit note to other outstanding invoices of the same debtor. It creates no additional bank receipt.
4. **Submit for settlement review** saves the proposed amounts. Another administrator checks the evidence, split and unused balance, enters a decision reason and approves or rejects. If another payment changed the balance, refresh and check the affected invoices. Reject any stale proposal before submitting a correction with a new reference. Rejected references remain in the audit history.
5. Download the posted Excel document. The unused amount on a receipt or credit note is the amount at issue. Check the live account for the current balance. The administrator workbook contains **Customer documents**, **Customer allocations**, **Customer credit notes** and updated **Party statements**. Keep internal evidence and review notes private.

For a large account use **Find allocation invoice** to locate a reference. The form displays up to 20 invoices per page. Entries on other pages still count towards the amount and the 100-line limit. Select **Show entered allocations** to check them together. Review the remaining balance before submitting. To use more than 100 allocations, record the bank receipt once and apply the unused balance in a later instruction after approval.

An interrupted submission can require renewed administrator verification. Retry the same instruction on that screen. Once a save is confirmed, **Refresh customer balances** to check the result. After leaving the screen, locate the original reference before starting again.

For example, applying ₹1,20,000 to a ₹5 lakh invoice and ₹80,000 to a ₹3 lakh invoice uses a single ₹2 lakh payment. A ₹50,000 credit note and a new ₹1 lakh invoice leave ₹6.5 lakh in posted debt.

## Delivered credit sales

Open **Trade** and choose **Record delivered order**. Verify the debtor, channel, invoice reference, delivery evidence and due date. Give the collection authority reference or NONE. SCHOOL and WHOLESALE issue loose titles from shop stock. ROUTED defaults to publisher-direct supply unless a stock location is selected. Verify the commercial documents separately.

Enter each title once with quantity, selling rate and cost in rupees per copy. **Add credit title** supports up to 100 distinct SKUs. A second administrator must compare every line and the total before using **Approve delivery and post**. The system checks the shared debtor limit and all stock lines together. A failed check leaves the invoice unposted. No stock is reserved while the draft awaits review.

Use **Credit account** to filter documents and pending collections. Posted debt excludes drafts and verified reductions. Due dates use the Kolkata calendar. **Credit lines**, **Credit ageing** and **Credit settlements** in the administrator workbook show item values, unpaid balances by age and independently verified payments. A representative remittance reduces custody without crediting the school twice. A payment report alone cannot clear debt.

## Access and review

Use a private workstation and synthetic credentials only. The local directory contains different passwords for each test account. The two ADMIN identities are admin and controller. Neither should use the other's session. The synthetic local logins are separate from hosted invitations and MFA. Keep the app on loopback. The guest and staff origins share a host in local mode and use different cookie names. They are unsuitable for public use.

Open Finance and compare gross invoice amounts, cash after approved refunds, recognised sales and COGS. Amounts suffixed Paise are converted for display. Raw register fields, audit quantities and API amounts must be interpreted using the data dictionary. Economic results apply approved commissions at handover. The fixture uses a ₹30 guest expense on first release. POS and guest totals may coexist at one location. Treat contributions as incomplete, never as final net profit. Trade revenue is included in journal-based sales. Retail invoices and receipts are separate from trade documents.

Use Download Excel for invoices, controls, Monday–Saturday registers, full and partial sets, standalone issues, gross collections, returns, Sundays and verified trade records. Register classes are counted on first issue. Multiple releases never add another child. Check Sunday and returns tabs separately. Zero UPI in this rehearsal reflects disabled UPI. Remove local downloads from shared devices after authorised use. Read Audit for activity, actor and outcome. The same database administrator controls the audit copy.

## Trade rehearsal

1. In Trade, record a single delivered line. Use School-A for SCHOOL or ROUTED, Bookseller-A for WHOLESALE. Only these synthetic accounts have approved limits. Use a unique invoice reference. For the routed example enter BK2, 1000 units, ₹375 sale and ₹325 cost per unit. Enter a future due date, delivery evidence reference and a collection authority reference. Use NONE where agent collection is unavailable.
2. A different ADMIN checks the delivery, supplier invoice, agreement, quantity, rate and authority independently before approval. The local app records reference strings and cannot check the underlying papers. Confirming a publisher-direct invoice posts receivable and payable without physical movement. Stocked routes consume the selected location. Other channels consume shop stock. For the fixture BK1, unit cost is ₹70.
3. Verify the representative and approve a remittance agreement for the same school and authority. Report an agent collection of ₹2,00,000. Have the second reviewer verify the reference. Then report a ₹1,50,000 remittance with separate bank proof and verification. Expect ₹1,75,000 outstanding and ₹50,000 custody. A bank receipt directly reduces outstanding, while a remittance reduces custody. Never enter both for the same funds. Set-off requires explicit approval of that method.
4. Preserve the original references. For an unverified collection, use **Trade → Collection history and reversals** to decline it. For a verified instrument, document the actual reversal and obtain independent approval. Reverse the remittance first if the money was already remitted. Approval records a journal and sends no funds. For a customer receipt, allocation or credit note, follow [customer document corrections](#correct-a-posted-customer-document). For a delivered invoice error, pause the rehearsal and escalate. Never edit ledger rows.

## Import, returns and stock

As an administrator, open **Imports** and choose **Download CSV template**. Use the complete header `skuId,title,pricePaise,publisher,publisherName,category,costPaise,barcode`. Enter prices and costs in positive whole paise and keep barcodes as text. Use books, notebooks or stationery. Check each publisher code and name before creating a publisher. The four-column title list under **Import old records** omits purchase costs and barcodes. To complete an unused title missing both, use the complete template with matching SKU, title, publisher, price and category. Resolve conflicts and have a different administrator verify and publish the batch. Keep historical summaries entirely separate. The history command accepts a JSON array, ISO dates and rupees, keeps leading-zero IDs, reports repeated IDs and does not post. Its output includes originals and needs private access.

For a POS return, verify the original receipt, issued copies, reason, return window, cashier and tender. Check the payment and refund shift IDs and available drawer cash. Use the current open drawer at the same location and leave any closed drawer untouched. For an eligible late request, document the waiver. If the receipt includes a card payment and cash will go back to the customer, confirm there is no card refund and record separate exception evidence.

A standard refund request expires after 15 minutes. Approval posts the refund immediately. Under **Return payments and vouchers**, check existing evidence before handing out cash and have the cashier record the payout once. If the original cashier is unavailable, use **Original cashier unavailable** only for a verified past payment. If you edit the reference or reason, verify the payment again and tick the box. A different administrator reviews the proposal with separate evidence. Check both references, then choose **Approve payout proof** or **Reject payout proof**. Recording proof does not move money. For an exchange, check the replacement quote expiry and difference. Approval authorizes the exchange and the cashier completes it at handover. Keep returned units in inspection until disposition.

Restock entries are proposals and confer no authority to order. Unknown targets need a human decision.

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

The first blind count is retained. After count, compare the shortage field in paise with opening float plus cash receipts and signed incoming transfers, less refunds, paid vouchers, signed outgoing transfers, signed drops and the first count. Any mismatch calls for a second count and investigation. Do not alter original entries, infer guilt or deduct wages. See [Cash custody](#cash-custody) for handovers and deposits. Complete final review under **Closed drawers**.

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

Every included copy must retain at least one paise of refund value. If a price change makes the current discount too high, lower it or set it to zero and have a second administrator approve the change. Recheck the sale before collecting money. Escalate any affected past receipts or existing offline allocations for review.

The pricing migration starts with no discounts. The 5% rate is a synthetic test case. Receipt totals use integer paise. For a fractional paise, the full-set discount rounds half up and residual paise go to the largest fractional remainders, with SKU as the tie-breaker.

## Split counter payments and counter discounts

Administrators set location rules under Stock control → Counter discount rules. Choose Rule type: Percent of loose total (basis points, so 500 is 5%, or 0 to disable) or Fixed amount off in paise. Enter Minimum loose total in paise and a reason. A second administrator must approve or decline the draft. Only the newest approved rule with value above zero applies, and only to loose lines whose gross meets the minimum. Sealed bag lines keep their set pricing. The quote freezes the rule. If the active rule changes before payment, the cashier must review the sale again. Line discounts feed refunds and partial pickup releases. A rule cannot make a unit free; each loose unit keeps at least one paise.

Checkout accepts Cash, Card and Split cash and card. Card is a manual slip record with a reference. Card amount cannot exceed the total. Change comes only from cash. Drawer counts, shift shortages and refund capacity subtract card from the receipt amount. Card journal entries post to Bank. Refunds remain cash-only from the drawer. Check tender_drift, card_receipts and card_journal in reconciliation before sign-off. A manual card reference is not bank settlement evidence.

The two-hour offline reservation keeps the approved location rule, including its threshold, even when a later approval changes the online quote. Update the API and counter app together. Older phones cannot reserve new stock where a loose-book discount is active. Sync queued receipts and close old reservations before issuing fresh ones. Never clear an old queue to change the price. New offline cost entries follow invoice lines, preserving separate editions and the cost at reservation. Existing records keep their original values.

Cash amounts and change must be multiples of ₹0.50. Use an exact card amount or a split at the web counter for other totals. During an exchange only the difference changes hands. If a cash refund or cancellation cannot be paid exactly, retain the original receipt and refer the case to the manager for review. Do not round the payout or change a drawer count to compensate.

## Reconcile separate counter handovers

Finance shows the prepaid balance for counter orders awaiting issue. Download Excel and compare the Paid pickups sheet against the Invoices and Control sheets. The report lists the invoice once per reservation line and shows its value only on the first line. Check the stock location, quantity, issuing employee and time. Timestamps marked UTC differ from school register dates, which use Kolkata time.

At collection the cash receipt posts against advances. The included units remain physically present and unavailable for another sale. Exclusions go back to loose stock immediately. A confirmed handover reduces both stock and reservations, releases the advance to sales and posts cost of goods sold. The weekly school register records the sale on issue and cash on collection.

At shift close, count reserved units separately and hand the outstanding list to the next supervisor. The system leaves the liability open until issue. For missing goods, disputed handovers or cancellation before issue, stop and preserve evidence. Use normal returns only for copies already issued. For verified unissued goods use the refund review procedure below. Check the Pickup review queue for overdue collections. Escalation does not cancel the order.

### Multiple visits for one prepaid invoice

Compare Paid pickups with Pickup releases. Paid pickups lists each original reservation, units already issued and units still reserved. Pickup releases shows each visit from migration 007 onward, with the employee, UTC timestamp, item quantities, released value and prepaid balance after the visit. Visit amounts appear once per code version to avoid double counting. Earlier completed pickups remain in Paid pickups.

If four ₹100 copies are paid for and one is collected, the drawer has received ₹400. The sale recognised at this visit is ₹100. The other ₹300 stays in advances. After the remaining three copies are collected, advances for that invoice fall to zero. No additional receipt is required. Keep disputed pickups for supervisor review. For current pickups, a normal return can cover issued copies after the first release. Use pickup refund review for unissued copies.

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

## Reviewing a merchant sign

In **Administration → UPI signs and investigations**, refresh payees and verify the bank record independently. Another administrator reviews each proposal. If the approved merchant has changed, decline the older proposal and review a fresh one. Record the correction for each incident and have every till recheck the physical sign.

If confirmation is interrupted, use **Retry merchant sign action** in the same screen. After a saved action, refresh the register without submitting again. If you leave before resolving the request, check the register against the original reference first. These checks do not activate online collection.
