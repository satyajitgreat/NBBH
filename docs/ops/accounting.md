# Journal posting and correction matrix

These are management rules for local verification. A pair contains one debit and one equal credit in integer paise. The examples below are in INR. The journal ID identifies a pair. The source identifies the document or business event. Multiple pairs can come from the same event. The sum of active portions across statements cannot exceed the journal amount.

| Source and recognition event | Debit | Credit | Example | Correction path |
| --- | --- | --- | ---: | --- |
| Approved non-stock expense bill | Expense | Accrued | 100 | Release assignments first and use the reviewed correction process for closed periods |
| Authorized expense voucher paid against a signed receipt | Expense | Cash | 100 | Preserve the voucher, approval, payment evidence and journal link |
| Reversal of an erroneous posted deposit | Cash | Bank | 100 | Independently approve after statement unmatch, then re-deposit under a new reference |
| Approved safe deposit | Bank | Cash | 100 | Match the deposit journal to the bank statement |
| Partial receipt reversal | CustomerFunds | Bank | 40 | Verify the bank debit and any separate fee refund |
| Reopened invoice allocation within that reversal | Receivable | CustomerFunds | 30 | The first 10 consumed unapplied funds |
| Counter invoice handed over | Cash or Bank | Sales | 500 | Approve a refund against the original net SKU amount |
| Paid reservation before issue | Cash or Bank | Advances | 700 | Cancel only unissued value against Advances |
| First pickup or guest release | Advances | Sales | 500 | Keep the unissued 200 in Advances |
| Released stock | COGS | Inventory | 350 | Check the original sale channel before assigning returned copies |
| Reverse a recovery receipt posted in error | Accrued | Bank | 20 | Unmatch first. Preserve the original receipt and review evidence |
| Corrected recovery receipt | Bank | Accrued | 15 | Match only this incoming entry. No replacement for a void |
| Verified partial or complete commission recovery | Bank | Accrued | 20 | Match the incoming receipt to its unique proof |
| Reverse an incorrect commission posting | Bank | Accrued | 100 | The correction pair is excluded from statement matching |
| Replace an incorrect posting at its actual value | Accrued | Bank | 80 | Match this debit only. A void has no replacement |
| Commission bank transfer confirmed against proof | Accrued | Bank | 50 | Match the bank debit by proof. Never charge the school expense twice |
| Commission on eligible handover | Commission | Accrued | 50 | Recompute the agreement total on approved returns and reverse the decrease |
| First guest release expense | Expense | Accrued | 30 | Correct a closed amount through independent approval |
| Correction from 30 to 25 | Accrued | Expense | 5 | Keep the original and link the adjustment through the correction request |
| Credit invoice confirmed | Receivable | Sales | 500 | Apply an approved note against the balance |
| Stocked routed delivery cost | COGS | Inventory | 350 | Check the issuing location and quantity |
| Publisher set-off | Payable | Custody | 240 | Direct sale only. Cap at remaining payable and custody |
| Reverse publisher set-off | Custody | Payable | 40 | Reopens supplier liability without changing customer debt |
| Reverse agent collection | Receivable | Custody | 30 | Requires custody and credit headroom |
| Reverse remittance | Custody | Bank | 30 | Preserve the original bank reference |
| Reverse bank receipt | Receivable | Bank | 20 | Confirm bank evidence and credit headroom |
| Publisher-direct delivery cost | COGS | Payable | 350 | Verify supplier and customer evidence separately |
| Agent collection | Custody | Receivable | 500 | Resolve differences before recognizing remittance |
| Agent remittance | Bank | Custody | 500 | Verify the bank reference and merchant evidence |
| Unallocated customer receipt | Bank | CustomerFunds | 500 | Review a linked reversal before using the funds |
| Approved physical return against a stocked trade invoice | Inventory | COGS | 350 | Restore saleable copies to the issuing site and isolate damaged copies there |
| Approved customer note | SalesAllowances | CustomerCredits | 100 | Use the linked adjustment workflow |
| Apply customer funds or credit | CustomerFunds or CustomerCredits | Receivable | 100 | Reverse the application before reversing the source |
| Completed customer payout | CustomerFunds or CustomerCredits | Bank | 100 | Preserve the payout reference and review exceptions |
| Receive supplier goods | Inventory | GoodsClearing | 350 | Inspect, return or adjust the receipt separately |
| Matched supplier invoice | GoodsClearing | Payable | 350 | Review a linked supplier reversal |
| Supplier prepayment | SupplierAdvances | Bank | 100 | Apply the advance against Payable after invoice verification |
| Fee on verified deposit or withdrawal | BankFees | Bank | 1 | Link the charge to the statement row and exclude it from further matching |
| Returned portion of merchant fee on verified reversal | Bank | BankFees | 0.50 | Confirm the returned amount against the original charge |
| Reviewed undo of a charged match | Bank | BankFees | 1 | Release the allocations for that statement only |
| Reviewed undo of a fee refund | BankFees | Bank | 0.50 | Restore the refundable fee allowance for that deposit |
| Historical issue cost above inventory standard | Inventory | CostVariance | 5 | Reverse the difference on return using the original allocation |
| Bank statement verification without fee | No posting | No posting | 0 | Decline an incorrect open row and import corrected evidence |

## Stocked trade returns and exchanges

In **Customer receipts and credit notes**, refresh balances and select the settlement account. Under **Returns, refunds and reversals**, choose the original invoice. A pending return or open route dispute removes it from the list for new physical returns. Review the existing request or resolve the dispute before trying again. Publisher-direct supplies have no warehouse stock to return.

Enter all received copies, including the damaged subset. An independent approver checks the original delivery, quantity, condition and credit amount. Approval reverses the returned cost and creates a credit note. The note first reduces the original invoice balance. For an exchange the ERP applies available credit to the replacement invoice. For example, a fully paid item with ₹90 of remaining return value exchanged for a ₹110 replacement leaves ₹20 receivable. Verify both references and the remaining balance before collecting any difference. A bank refund requires a separate authorization and a recorded bank outcome.

## Recognition and rounding

The date of the recognized handover in India selects a school agreement. The same agreement can cover more than one event. Excluded SKUs contribute zero. A fixed agreement assigns its entire fee to the first eligible handover. Later report windows carry the balance, with no repeat charge or rounding residual. A percentage agreement rounds the cumulative eligible paise times basis points divided by 10,000 to whole paise, half up. Each activity line receives the difference from the previous rounded total after the cap. For two eligible sales of 5 paise each at 10%, the first earns 1 paise and the second earns 0. A return against an older agreement reduces the amount in the current open period. Fixed fees remain due. Returns consume the eligible balance for the invoice and SKU in original agreement order.

The accounting export records original journal IDs for expense corrections. For source IDs beginning with CORRECT use the request ID in expense_corrections. For FEE use the agreement ID and the release or refund source in commission_activity. Bank claims refer to bank_reviews and the original statement row. Keep the source documents for review.

## Cost sources and payment fees

A new purchase snapshots MRP, edition, quantity, quoted rate and the applicable approved term. MRP discounts use integer basis points and round the net unit amount half up to paise. The existing standard inventory method continues. At receipt the negotiated price difference is recorded through PurchaseVariance. Later amendments do not change the original purchase basis.

Immediate counter sales record line costs at checkout, guest orders at handover and separate pickups from the reserved unit cost. New offline grants freeze cost on the server and recognize it at sync. Pre-upgrade grants without a stored cost use the standard at sync. Refunds consume the original SKU cost allocations in order, including earlier refunded quantities. Differences between frozen cost and current inventory standard pass through CostVariance. A unit sold at ₹350 and returned at a current standard of ₹360 credits COGS ₹350, credits CostVariance ₹10 and debits Inventory ₹360. Historical allocation approval creates evidence only.

Pending and authorized unpaid vouchers reserve physical funds without reducing book cash. Only recorded payment posts the expense. First-count shortage equals opening float plus cash receipts and net transfers, less paid expenses, refunds and the first count. A positive difference is short. A negative difference is over. Recounts and final signatures retain the original observation and post no journal. Never infer a wage deduction from a shortage.

Signed transfers and safe drops change physical custody without posting a journal. Recounts are evidence. They never post income or expense. Deposit approval uses whole drops and a second administrator. Compare the bank journal against the statement separately.

A merchant reversal of a 100 receipt with 0.50 in returned fees requires an existing outgoing principal journal of 100 and a statement debit of 99.50. Reconciliation posts only the 0.50 refund. Undo posts an equal opposite adjustment at the original location on the current posting date. A closed period retains the original pair. A route correction alone creates no journal.

Bank deposits equal gross receipts less charges. Outgoing payments equal gross transfers plus charges. Verification posts only the charge. Assign the charge to the common journal location when available, otherwise to the bank alias location. Account mapping does not establish provider confirmation. Settlement and mapping approvals require separate checks from the respective submitter.

## Report interpretation

Trial balance shows opening and closing debit less credit and both gross movements. Profit and loss includes Sales, SalesAllowances, COGS, Commission, Expense, BankFees, CostVariance, Damage and stock, purchase and return variances. The balance sheet carries opening equity and cumulative earnings, including results before the requested window. Cash flow gives signed movements across the perimeter of Cash and Bank. Agent custody, customer claims and reserves are separate. The filtered books read posted journals only. All locations together describe the entity. A site filter does not allocate shared overhead, inventory transfers or inter-site clearing.

Before live use obtain accountant approval of revenue timing, cost layers, commission exclusions and payout terms, bank and clearing classification, invoice numbering, agency authority, tax treatment, financial-year close and statutory presentation. Confirm account aliases and rails from original merchant evidence. No bank transfer, payment confirmation, statutory filing or external message is performed here.

## Expense attribution and landed goods

Allocation is a management report. It creates no second expense, inventory posting or payable. Goods value uses received quantities at agreed rates less verified supplier credit amounts. Retained quantities exclude credited quantities. The workbook separates the credit from the standard inventory amount and its return variance. Unmatched orders remain provisional. Approved landed charges increase the reported line value. The unit floor and residual reconcile to the line total. With no retained units the whole amount is residual.

Weighted shares use integer quotients and largest remainders, breaking ties by purchase line ID. Later changes flag the snapshot for review. There is no automatic revaluation of past sales. Actual direct costs replace only explicitly linked estimates in the management view. Each active source reconciles to landed, direct, shared and unassigned amounts. Source corrections affect reporting while prior journals remain intact. Contribution excludes shared costs. Both margin percentages are undefined for nonpositive sales. Results are cumulative and provisional.

## Commission versions and management reporting

Effective dates use India time. A revision ends its predecessor before the revision starts. Existing activity remains on the agreement that earned it. Each version applies its own cumulative percentage, cap and exclusions. Fixed amounts belong entirely to the first eligible posting within the shared agreement. This allocation has zero residual paise. Percentage deltas use the difference between rounded cumulative entitlement and previous accruals. Cash at the counter remains untouched.

A reservation reduces available commission. A confirmed transfer reduces the accrued balance. Returns after payment can make a balance negative. Display that amount as a recovery exception. Do not silently offset another beneficiary or generate a bank receipt. An unpaid cancellation has no journal effect.

The period report groups by event and posting date. It uses original expense dates for the latest approved cost allocations. Subsequent allocations may restate an earlier management report. Closed financial journals remain unchanged. Credit sales without explicit event links and purchase-level landed charges are outside event profit. The workbook contains the filtered journal, cost lines, fee detail and scope. The administrator workbook adds commission balances and transfer evidence.

## Payout and reporting controls

Net paid equals the latest approved gross voucher less verified recoveries. Balance equals accrued commission less net paid. A recovery records an actual receipt. A correction reverses the full active posting in the open period and records any replacement with its proof. Neither transaction changes expense or contribution. Retain the original journals and decisions. The administrator workbook records the previous, reversal and replacement IDs and the school link history.

Year comparisons group only reviewed event links by permanent code and academic start year. They aggregate integer amounts before computing each percentage. Zero and negative sales have no percentage. Missing links are not invented from payees, customer names or posting dates.

## Split cost reconciliation

An approved split records an ordered list of purchases and exact units. When replacing it, release the existing allocation for the capacity check. Evaluate each matched purchase separately. Returns consume the sold units in the recorded sequence. For example, if one unit came from A and two from B, a return of two reverses one unit from each. A second return can reverse only the remaining B unit.

Reconcile the net adjustment per cost history ID and purchase against supplier_change_totals. Legacy transfers between suppliers may have opening offsets in supplier_carry. Their sum per history ID must be zero. No new financial entries are created on upgrade. A split may generate separate positive and negative changes against the same invoice. Reconcile the signed sum, never the absolute amounts.

Archived costs are recorded against the actual handover source. For a partially documented sale, compare delivered, moved and costed quantities before approving further evidence. Existing cost totals must be supported in full before closure. Review exceptions even when a period filter hides the original delivery.

## Supplier costs and reviewed repairs

A matched purchase contributes its recorded received cost less verified supplier credits plus approved landed charges. Divide by retained units. Allocate each purchase’s assigned units in cost history ID order using the difference between rounded cumulative values. Returns unwind the original slice in return order. Return quantities do not free the purchase for another assignment. If linked units exceed retained units or total cost becomes negative, suspend the purchase adjustments and investigate.

BASIS is the signed difference from recorded cost for management reporting. The journal ID identifies the original sale or refund. The immutable supplier adjustment register records the difference at approval, credit verification or return. The Cost adjustments worksheet includes the cause, change, cumulative amount and retained units less linked units. This last quantity shows unassigned purchase capacity and does not replace a stock count. No new supplier liability, inventory or bank journal is created by a link. Check the Supplier basis sheet for the calculation and assignment references. An empty delta indicates suspension.

For example, a two-unit receipt at ₹350 per unit plus ₹10.01 of approved freight costs ₹710.01. When the first sale line covers one unit, the assigned cost is ₹355.01. The remaining ₹355.00 belongs to the unassigned unit. If the supplier later credits ₹350 for that unassigned unit, the retained unit now costs ₹360.01. The register adds ₹5 on the credit date. A subsequent customer return reverses the full ₹10.01 variance alongside the original ₹350 booked cost.

Cost repairs compare signed historical line costs with original inventory postings and previous approved corrections. Review independent source documents before approval. For a positive difference debit COGS and credit Inventory. For a negative difference debit Inventory and credit COGS. A REPAIR journal carries the request ID and the report groups it under the original source. No quantity moves. The database period guard applies. Check supplier_adjustment_drift, repair_drift, historical_cost_drift and inventory value after restore.

As-of reporting uses recorded journal, evidence and review timestamps in a repeatable-read transaction. Historical school and invoice assignments, expense plans and corrections, supplier links and credits use the cutoff. Posting-day filters then select activity. School supplies reconstructs the selected invoices’ outstanding amounts using posted splits less approved reversal amounts and verified collections through the cutoff. A later school assignment can revise how earlier postings are grouped in the current view. Supplier adjustments remain dated to the change. An approved ledger repair affects its posting date. Use signed period-close statements for statutory close records.

## Receipt corrections and school credit attribution

Only the latest approved amount counts toward recovery on each receipt. The bank reversal uses the current incoming journal amount. The replacement must be covered by the outstanding overpayment plus the current receipt. Payout gross, commission expense and school contribution stay unchanged. Each voucher serializes receipt and payout changes together. A concurrent bank match must be removed before correcting its journal.

School credit accounts use a permanent reviewed code. Each confirmed invoice has at most one active event assignment. Its original Sales and COGS postings, credit allowances, reversed allowances and returned inventory cost follow that assignment. Trade links never write inventory, commission, debt or custody entries. Publisher-direct deliveries use their own supplier cost and create no warehouse movement. A stocked route consumes inventory at the issuing location. A collection reduces exposure according to the existing authority rules. Remittance reduces custody. Neither counts as additional sales. Unassigned invoices stay in the financial books and outside school results.

For publisher set-off, compare each direct trade line’s quantity times cost with its reviewed publisher allocation. Reconcile Invoice publisher history to the original snapshot and Authority and supplier checks. A publisher review, appointment or agreement decision has no debit or credit. The original line remains unchanged. Lines present before migration 061 must be reviewed before new allocations. In Publisher allocations add the signed posted portions per invoice and publisher. Their sum matches the net set-off journal amount. Pending reversals reserve capacity only. A posted reversal restores the selected publisher payable and the same amount of custody. Debt stays unchanged.

Routed exposure estimates custody age by applying remittances and offsets to the oldest verified collections first, after netting each original collection’s reversals. Days use Indian calendar boundaries. This ageing assumption does not assign a bank transaction to a particular paper receipt.

Reconcile signed collection events by journal date. For older verified instruments lacking a journal, the record date is the available fallback. Exclude pending and declined entries. Net agent collections equal custody plus net remittances plus net publisher set-offs. Each approved reversal posts the opposite pair once. Pending requests reserve reversal capacity. A dispute hold and its resolution make no postings.

The administrator workbook includes Recovery receipts, School trade links and School trade exposure. The filtered workbook includes School supplies and Verified collections. Reconcile the dated journal detail separately from the current debt and custody balances.

## Opening corrections and payout proof in 9.37

| Approved event | Debit | Credit |
| --- | --- | --- |
| Increase opening receivable | Receivable | Opening |
| Decrease opening receivable | Opening | Receivable |
| Increase opening payable | Opening | Payable |
| Decrease opening payable | Payable | Opening |
| Void erroneous unmatched opening payment | Original credit account | Original debit account |
| Verify an existing cash payout | None | None |
| Carry a customer deposit | Opening | CustomerDeposit |
| Carry a supplier prepayment | SupplierPrepayment | Opening |
| Apply to an opening or current receivable | CustomerDeposit | Receivable |
| Apply to an opening or current payable | Payable | SupplierPrepayment |
| Reverse an advance or application | Original credit account | Original debit account |

Revisions post the absolute difference under OPENREV. A void posts the original amount under OPENVOID. Retain the source documents, old balance, original posting and bank evidence. Follow the [operating procedure](service-9.37.md) and verify that a payout has already been handed over before recording confirmation.
