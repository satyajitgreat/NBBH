# Current contract 9.38.0

SHA-256 3fca8d4ba46dbf91a6049125ed6db0e4476e4cdb9f8954b1be0b64a28db20013. There are 377 operations on 355 paths. Apply migrations through 126 before starting the matching services. See [operator guidance](../ops/service-9.37.md) for payment evidence, incident delivery, recovery, returns and treasury controls. Reconcile all open holds, offline allocations, posted refunds and pending batches before switching versions.

GET /customer-actions accepts the exact settlement account in `party`. An empty value returns all action reviews and no eligible titles. Omit the parameter for the previous unfiltered administrator response. A named account limits both lists to that debtor. Only confirmed invoices with positive remaining copies and value are eligible. Review and posting permissions are unchanged.

The administrator's shift report retains counted and shortage for the first count. Use latest for the current drawer total and status for sign-off. GET /imports?view=summary pages through up to 25 pending batch headers visible to the operator. Send the returned nextCursor as the after parameter. A request with no parameters retains the original response. The [local audit](../quality/NBBH-AUDIT.md) records the verification scope. Deployment remains on hold.

The family recovery desk lists 30 cases at a time. Search by school, order or request reference. Open requests appear oldest first and the independent review filter excludes the maker. See [ADR 092](../quality/ADR-092.md).

Only ADMIN can call `simulateQuotation`. It uses the standard staff authentication, request headers and access audit. The POST accepts assumptions in the body to keep financial terms out of URLs. Each request computes a fresh projection without creating a command, school agreement, reservation, sale or journal. See [quotation assumptions](../ops/quotation.md).

For a family code, the school packer calls `inspectFamilyPickup` with the code in the POST body. The response lists outstanding items and required seal counts. Use its order ID and version with `handover` to verify and release. Counter invoices continue to use `inspectPickup` and `issuePickup`.

## Current integration notes

- Migration 125 adds immutable school offers. ADMIN can use `saveSchoolQuotation` with published terms and the expected preview digest, prices and totals. A changed projection requires review. Reuse the command key after an uncertain response. Page through `schoolQuotations` using the last returned ID as `before` while `hasMore` is true. Use `schoolQuotationPdf` with the saved ID and optional `download=1`. This PDF uses saved school-facing terms and does not accept a language parameter. See [saving and printing](../ops/quotation.md).
- Migration 126 updates `delivery_evidence` for handovers from sealed bins. Compare net signed movements across the distinct bins at the selling location. Reconcile separate pickup releases by source and respect the reporting cutoff. No new journal or stock movement is created by the migration.
- For ROUTED credit orders, `stockFrom` identifies a stocked route. Use the selected issuing location for allocations and physical returns. A publisher-direct route has no stock allocation. Verify each independent evidence file against its original. The review registers withhold pending fingerprints and show only a 12-character prefix after review. Submit the full digest of the independently obtained file.
- For supervised offline recovery include the denomination breakdown in `pieces`. Report each unopened bag once in `returnedBags` with its ID, intact confirmation and the observed security serial if one was issued. The server checks the current sample and attempt again at approval.
- The older sections below describe upgrade history. Use the matching [release controls](../ops/cutover-9.38.md) and [migration instructions](../ops/external-validation.md) for the current release. Never apply the historical steps as a substitute for the checked migration runner.

# Earlier contract 9.36.0

SHA-256 fa7fc8ead90718d1d2fb339df64e8ea71b6034556d76766cce702f7396548d5d. The register contains 288 operations on 270 paths. Run the migration runner through 068 before starting the matching worker, API and clients. Preserve recovery and delivery events, biometric preferences, protected device state and the SQLCipher ledger through upgrades. Keep the prior release away from pending recovery and invitation attempts.

## Integrating the school workflow

Stop writers and verify a backup from the actual starting branch. The local ERP migrations retain 039–061. The school workflow branch's original 039–042 now occupy 062–065, with their SQL unchanged. The runner recognises the school migration hashes inside the migration transaction and moves only those matching history rows before applying outstanding files. Any other mismatch still aborts. Use the normal migration runner. Manual renumbering or replay could duplicate business actions.

Test both histories using tests/merged-migrations.mjs in an empty disposable test database. Compare delivery returns, publisher claims, stock, payable balances and route controls before reopening. The reconciliation report keeps delivery return_drift separate from customer_return_drift. Restore both database and application from the same backup for rollback. Production remains on hold.

## Evidence and publisher review upgrade

Stop writers and verify a restorable 060 backup. Apply migration 061 once. Confirm service read and insert privileges on route_checks and route_findings and read access to route_identities, mapped_route_lines, route_payables and current_route_terms. Check the report role separately. Use matching clients and roll back binaries and database together.

All direct invoice lines present at upgrade require review before new publisher set-offs. Version 060 did not distinguish historical catalogue backfills from newer snapshots. A confirmed mapping creates a separate record and advances the invoice version. Correcting a publisher requires clearing the old publisher's pending or unreversed set-offs on that invoice. A confirmation of the same publisher preserves existing settlements. Neither action changes the original invoice cost or posts money.

Existing approved agreements retain their history but lack verified identity and document binding. Establish the representative, then file a new agreement revision. Decline obsolete pending reports and proposals. Disabled, expired and replaced identity records stop authorising settlements. A new reviewed identity never automatically reactivates an old agreement. A previously recorded correction can still be reviewed.

The browser uses Web Crypto in a secure context to compare SHA-256 fingerprints of independently selected files. Only the fingerprint, issuer, document date, references and review metadata go to the service. The API trusts the submitted fingerprint. Issuer confirmation, signature inspection and original retention remain operational responsibilities. Validate access to the approved source archive before release.

## Agreement and allocation upgrade

Stop writes and verify a recovery copy. Apply 060 with the table owner. The transaction pauses the trade line update guard while it records the current catalogue publisher for pre-upgrade lines, then restores the guard. Compare that mapping with original supplier invoices before approving further adjustments. New lines record their publisher on insertion. Legacy single-publisher adjustments and pending, declined and posted reversal portions migrate from the original instrument. No signed authority is inferred from legacy references.

Confirm runtime read and insert rights on route_terms, route_decisions, publisher_offsets and publisher_undos. Check read access to current_route_terms, route_offsets and route_payables. Run reconciliation on a copy and investigate publisher_offset_drift before reopening. Roll back the database and matching binaries together.

Register a school and authority pair before agent activity. A new decision supersedes the prior revision immediately. Expiry uses the Indian calendar through the stated day. An empty method list suspends activity. A representative change requires a separate authority. Pending instruments tied to superseded or unconfigured terms require decline and fresh evidence. Approved journals and their correction path remain available. BANK with authority NONE continues to support direct payments. No automatic transfer or settlement is enabled.

## Routed inventory, instruments and purchase lines

Stop writers, verify a restorable backup and confirm migration 058. Apply 059 once. Check access to collection_events, exposure, credit_picks, return_capacity, bank_book and disputed_routes. The service needs read and insert rights on collection_declines, collection_reversals, collection_reviews, route_disputes and route_resolutions. Confirm migration ownership, runtime grants and reconciliation on a restored copy before reopening. Roll back with the matching database and binaries together.

Existing ROUTED invoices and quotations retain direct delivery. A stockFrom value of warehouse or shop on a new routed order determines the stock ledger throughout fulfilment and inspection. A verified collection without a journal remains visible at its recorded time. Reversal requires the original journal. Investigate missing posting evidence separately. Signed collection events include approved reversals on their journal date. Retain the zero-quantity purchase row, its cancelled_quantity and its reviewed amendment even if it identifies the whole order.

Dispute creation and resolution lock the invoice. An open case suspends new instrument reports and verification. Independent resolution records evidence without a posting. Corrections remain available. Verified publisher set-off requires approved terms, confirmed custody and available direct payable for each selected publisher. Keep automatic settlement disabled. Verify live agreement scope before using this method.

## Split sourcing and delivery evidence

Pause writes, verify the backup and check 057 before upgrading. Migration 058 keeps whole-line links, reconstructs their existing per-purchase balances in supplier_carry without changing prior adjustments, and stops if those balances do not reconcile by history ID. Check read grants for supplier_parts, supplier_carry, supplier_change_totals, delivery_balance and delivery_evidence. Review the new allocation evidence column and publisher terms flag with the deployment role.

The requestSaleCost parts array replaces the entire allocation and records the return sequence. Use the purchase field for single-source links. A delivery source is required when multiple handovers await archival costs. Approval rechecks source evidence and quantities. The API and workbook support channel and completeness filters. See [operator instructions](../administrator.md#splitting-a-sale-between-suppliers) and [reconciliation](../ops/accounting.md#split-cost-reconciliation).

## Supplier links, journal repairs and historical reporting

Stop writers, verify a backup and confirm migration 056 before applying 057. Check access to the new reporting views and profit_cutoff function, read and insert grants for sale_cost_requests, sale_cost_reviews and supplier_adjustments, and usage on the adjustment sequence, and the extended unallocated_sales view. Deploy matching clients and server together. No automatic cost links or repair entries are created. Compare event totals before and after upgrading.

The school-profit API and workbook accept an optional ISO timestamp with offset in asOf. The transaction-local cutoff applies only to the reporting views. Check current and historical results, pending approvals and [reconciliation](../ops/accounting.md#supplier-costs-and-reviewed-repairs) after restore. Preserve approvals and their journal sources when recovering.

## Recovery receipt corrections and school credit

Before 056 stop writers, save a verified backup and confirm migration 055 is intact. Deploy matching workers, API, clients and reports. Check grants for commission_receipts, trade_links, trade_link_reviews, active_trade_links, school_accounts, school_invoices, school_trade_entries, retail_profitability_entries and the rebuilt profitability views. The migration extends commission_changes, preserves original recovery IDs and derives current receipt amounts from approved decisions. Verify bank candidates before and after adopting the new views.

No trade balances move on upgrade. All trade accounts and invoices start outside school totals. Link school accounts using verified school codes, then link each confirmed invoice to an event. Existing postings retain their location and dates. Check trade_school_drift, commission_change_drift, commission_overpaid and school_link_drift after restore. Compare event profitability to the selected journal sources and the school supplies workbook.

## Commission adjustments and school identity

Before 055 pause writers, verify a stopped backup and check historical commission proofs for case-insensitive duplicates. The migration seeds commission_proofs from paid transfers and retains every original voucher. Deploy matching workers, API and clients together. Verify view and trigger grants, then compare commission_positions with journal pairs, outstanding bank claims and the prior approved balances. Check commission_change_drift, school_link_drift, commission_payment_drift and commission_overpaid after restore. An overpayment requires review even when the drift checks pass.

No school identities are inferred during migration. All events start unlinked. Approve the official school code, name and academic start year for each event before using cross-year results. Report scopes use the latest approved directory and include its reference in the workbook. Preserve historical workbooks when a mapping changes.

## Commission vouchers and event profit

Before 054 pause writers and verify a stopped backup. The migration preserves accounting_requests and the original approval records. It renames the previous accounting_register view to accounting_base, adds a new accounting_register, fee_versions, commission_transfers and profitability_entries, and updates bank_book to use bank evidence on commission debits. Recheck API and reporting grants on the new views and tables. Use matching worker, API, clients and reports. Older writers do not understand supersession and must stay stopped.

Historical approvals retain their original accruals. When the payee is missing, the first commission voucher requires an explicit beneficiary. A second administrator must check the historical agreement before authorizing. Approval binds that beneficiary, including after a cancelled transfer. Check commission_payment_drift, revision_drift and commission_drift after restore. Review commission_overpaid separately. It reports paise requiring recovery after adjustments.

## Expense attribution

Pause writers and verify a stopped backup before 053. Check historical paid receipts for case-insensitive proof collisions before seeding expense_proofs. Verify grants for the new views, tables, proof triggers and purchase and publisher row locks. Existing paid vouchers linked to an event default to direct costs. Other payments stay in the unassigned pool. No legacy freight or invoice lineage is inferred. Review changes in quantities, rates and credits before replacing an approved allocation. Deploy matching API, worker and clients. Check bill_drift, credit_attribution_drift, cost_plan_drift and unallocated_expenses after restore. The last reports paise and may be nonzero.

## Expense vouchers and shift review

Take a verified stopped backup and pause writers before migration 052. Roll out the migration, API, worker and clients together. Existing closed shifts have no inferred signatures. Review the historical queue separately. Verify app and report grants for payout, shift review and deposit correction tables and views. No change to native ledger storage.

Cash requests and receipts lock the paying shift. A pending request and an approved unpaid voucher both reserve refund capacity. A paid voucher reduces expected cash. A declined or cancelled voucher releases the hold. A count or review changes the review version. The signature uses the current expected amount and latest count, including the exact signed difference. Review and sign-off never post a balancing adjustment. A bank unmatch on a signed safe deposit appends REOPEN. The shift needs another check once the new deposit is matched.

Inspect payout_drift, deposit_correction_drift and signoff_drift. Check first_count_differences, open_investigations, signed_variances and unsigned_shifts separately. A nonzero cash_differences value remains a reconciliation failure even when an administrator signed the difference. The operational checklist is in [cash custody](../administrator.md#cash-custody).

## Cash custody and principal corrections

Pause writers and take a verified stopped backup. Apply 051 and upgrade all clients together. Shift closure and recovery submissions now require denomination details. Preserve old counts without inventing pieces. Decline and resubmit any pending recovery based on a total alone. Historical full reversals copy their original invoice allocations into reversal_splits. Inspect posted_splits for net invoice balances and customer_register for remaining principal. Do not use the original payment amount as the next reversal limit.

A safe drop or transfer has no profit or loss effect. The sender’s available refund capacity reserves pending offers. Only signed receipts affect expected drawers. A bank deposit consumes whole accepted drops at one location and posts once after independent approval. Review deposit_drift, cash_handover_drift, drawer_count_drift, cash_differences and bank_reversal_drift after upgrade and restore. Recounts do not erase first-count differences. See the [cash procedure](../administrator.md#cash-custody).

## Partial allocation and bank corrections

Before applying 050 take a stopped backup and verify its restore. Existing claims consume the full journal value when their portion is null. Inspect current_routes for the latest approved assignment, live_bank_claims for active allocations and bank_remaining for the unused amount. Retain historical routes, reviews and claims for audit. After upgrade and restore require overclaimed, bank_undo_drift, bank_reversal_drift, route_drift, fee_drift and settlement_drift to be zero.

A reviewed unmatch releases the portions for that statement and offsets its fee or fee refund at the current posting date. Reverse dependent matches first. Route changes require a fully unused journal and a second administrator. Merchant reversals require posted compensating entries and a fully matched original receipt. See the [operator procedure](../administrator.md#grouped-deposits-and-payouts).

## Mapping, fee posting and original costs

Take and verify a stopped backup before migration. Migration 048 takes the account alias and rail for existing matches from their statement batches. Each new bank journal needs approved mapping before it can match. Retain the initial assignment when approving a correction. A fee-bearing match writes BankFees / Bank and links that journal to the row in bank_fees in the same transaction. Exclude these charges from subsequent matches. Confirm the app role can insert on new tables and use the cost_history sequence. Check that the reporting role can read them. Verify route_drift, fee_drift, historical_cost_drift and cost_return_drift after migration and after restore.

New retail lines preserve cost independently of the customer document. The migration reconstructs pickup lines with recorded reservation costs and unambiguous single-SKU sales with a divisible COGS journal. Migration 049 exposes older mixed invoices for documented recovery, including full legacy pickups. Approval records allocations against the original journal without posting again. Do not infer missing costs from current catalogue prices. Review unresolved cases before returns. Pre-upgrade grants lack a historical cost snapshot. Complete those grants before cutover where feasible.

Test with `APP_ENV=test bash scripts/test-fulfilment-recovery.sh costing` in an isolated test workspace. Review the [mapping and cost procedures](../administrator.md#publisher-terms-and-cost-history) and [valuation policy](../ops/accounting.md#cost-sources-and-payment-fees). Publisher terms are selected for new orders only. Verify MRP, edition and quantity tier against actual supplier evidence.

## Grouped settlements, accounting and financial statements

Rehearse 047 with writers stopped and a verified backup. The migration backfills bank_claims for prior approved matches. It preserves all prior journal entries. Before resuming sales, review and approve the applicable school agreements. The old event percentage no longer triggers new entries. Check access to the new views, bank_claims, accounting_requests, accounting_reviews, expense_corrections and commission_activity, including sequence usage. Confirm the application can lock the journal during close and the report role can run reconciliation. Rehearse privileges in staging.

Run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh accounting` only on disposable test data. Check period_drift, correction_drift, settlement_drift, agreement_drift and commission_drift on restore. A close checks the pair count, total paise and maximum journal ID again under a table lock. The journal trigger rejects backdating and existing immutability rules protect old entries. No down migration or reopen path is supplied.

See the [administrator instructions](../administrator.md#school-commissions-and-period-close) and [posting matrix](../ops/accounting.md). The two financial reports accept optional start, end and location filters. Date boundaries are inclusive in Asia/Kolkata. The XLSX and JSON handlers use the same journal computation. Unknown accounts stop generation pending classification.

## Return policies, exchanges and statement verification

Rehearse 046 with a stopped backup before enabling writers. Grant API inserts on return_policies, policy_reviews, return_terms, exchange_postings, bank_batches, bank_rows and bank_reviews. Confirm the reporting role can read the new views. The migration leaves legacy actions intact. No dated agreement is inferred from historical invoices.

Policy selection uses the latest approved effective date no later than the original trade record date in Asia/Kolkata. The last eligible date includes the full local day. Intake saves policy, deadline and any permitted late justification. Existing pending requests retain their intake terms. Later agreements do not change them.

The optional replacement object on receiveCustomerReturn supplies a reference, delivery evidence, due date, SKU quantities and unit selling prices in paise. The server supplies book costs and original customer and channel. Independent approval posts the return, credit note, new invoice and application together. The credit check accounts for only the portion of the replacement not covered by usable credit. Prior debt is reduced first. A failed stock, credit or cost check rolls back all effects.

Statement verification uses the existing bank journal. A single-entry match requires independent approval and one unused journal with the same reference, direction, paise and reversal link. A fee-free match does not post a journal. The approved account alias and payment rail must match the statement. Check the date and merchant evidence manually. For UPI reversals the referenced incoming row must agree on account and rail and be dated no later than the reversal. Match the posted reversal principal less any confirmed return of charges. Ambiguous results stay unresolved. Decline a malformed row before importing its corrected replacement with a fresh batch reference. Never import account credentials.

Run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh exchange` on clean synthetic data. Run `node tests/finance-ui.mjs` with a separately seeded local test API, worker and built staff browser. See the [statement procedure](../administrator.md#bank-and-upi-reconciliation).

## Physical returns, bank refunds and settlement reversals

Pause writers and rehearse migration 045 on a restored copy. Compare outstanding debt and unused funds before reopening. Grant the service role the required inserts on customer_actions, action_reviews and refund_results, plus access to the new views. Use read-only access for reporting. Older writers cannot interpret the new authorization holds and reversal history.

Customer actions use the original invoice or settlement revision at submission. The action has its own revision for review and refund completion. Use one idempotency key per command. The API locks the affected source records, then rechecks eligibility at approval. Rejected requests and posted documents retain their references. Return evidence must identify one physical intake per invoice.

| Stage | Inventory or ledger effect |
| --- | --- |
| Physical intake pending | Register inspection evidence. No saleable units or credit yet. |
| Return accepted | Return usable copies to the issuing location and damaged copies to its #inspection bin. Publisher-direct deliveries are ineligible. Debit Inventory and credit COGS at original cost. Issue a linked customer note for the remaining net value of the returned copies. |
| Refund authorized | Reserve unused funds. They remain in the liability ledger until payment is recorded. |
| Refund completed | Debit CustomerFunds or CustomerCredits and credit Bank. A cancelled unpaid request releases the reservation with no journal. |
| Settlement reversed | Post opposite entries against a new action ID, remove the reversed splits from exposure and preserve the original journal. Reversing an allocation restores the parent balance. |

Run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh customer-actions` in a clean disposable Linux image. Reconciliation checks physical movements, cost, quantities, linked credit, refund payments and compensating journals. A cash payout, reversal of a legacy representative collection or reversal of physical custody requires a different workflow.

## Customer payments, account balances and credit notes

Pause writers and take a restorable backup. Migration 044 preserves legacy collections, preloads case-insensitive bank references and updates exposure in place. Confirm API access to the new tables, triggers, identity sequence and views. Confirm read-only reporting access. Rehearse on a restored copy and compare per-invoice outstanding balances before enabling traffic. Older code cannot interpret the new subledger.

The settlementDesk lists all customer documents for administrators. customerReceipt records a single bank transaction with zero to 100 invoice allocations. customerCreditNote uses the invoice revision and positive, unique SKU adjustments. No title may receive more than the original billed amount across approved notes. applyCustomerBalance needs a posted receipt or note and its current revision. A pending application reserves no funds. Each proposal requires reviewSettlement by a different administrator. A reviewer can decline a stale proposal even after another payment wins. Rejected documents retain their references. Keep the same idempotency key for retries of a command.

| Approved event | Debit | Credit |
| --- | --- | --- |
| Full bank receipt | Bank | CustomerFunds |
| Full customer note | SalesAllowances | CustomerCredits |
| Amount applied, immediately or later | Original CustomerFunds or CustomerCredits account | Receivable |

A verified commercial adjustment reduces the original invoice up to its outstanding debt. Excess stays on the customer's account. These entries do not return inventory, reimburse cash, verify representative custody or amend tax returns. Confirm accounting and statutory treatment before live use.

Run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh receivables` in a clean disposable image. This runs the payment tests and migration fixture, then checks balances and an unposted application on an isolated copy. Run `bash scripts/test-work-orders.sh` after a verified test build to cover the staff UI. Reconciliation verifies posted splits, source balances, invoice debt, SKU caps and liability journals.

## Partial stock commitments, wholesale cartons and exceptions

Pause writers before migration 043. Back up and restore a copy first. Confirm the report role can read credit_exceptions, credit_relief, credit_allocations, credit_picks and delivery_cartons. Only the API needs inserts on the new tables. The migration records earlier physical holds as full allocations at revision zero. It does not replay stock movements. Never run older writers against partial allocations.

The version on the quote controls every action. Retain each idempotency key on retries. reserveCredit accepts optional lines of skuId and quantity. A first hold checks the full debtor exposure. Later calls add physical copies without increasing financial exposure. Omitting lines reserves all unallocated copies. Omitting delivery lines still means delivering all outstanding units, which fails if any are unallocated. Publisher-direct routed orders never accept stock allocations. From migration 059, stocked routes use the selected issuing location.

requestCreditException records the maximum additional amount in paise, a reason and expiry. reviewCreditException requires another administrator. An approved exception is usable only when the first reservation is made. The locked debtor check takes the smaller actual excess and refuses to extend a debtor already above the ordinary limit. The original credit limit remains unchanged. Posting a held invoice converts exposure to debt. Repaying or releasing that order reduces its remaining coverage. No new order may borrow the grant.

deliverCreditQuote accepts an optional cartons array for WHOLESALE. Each carton has a unique reference and positive SKU quantities. Quantities summed across cartons must equal the submitted lines exactly. The API writes all carton IDs, the delivery and the unconfirmed invoice in one transaction. The challan and administrator register read the saved manifest.

Run `APP_ENV=test bash scripts/identity-test.sh cartons` in a clean local test image. Run the [recovery rehearsal](#grouped-packing-reservations-and-delivery) on separate data.

## Grouped packing, reservations and delivery

Pause writers and take a backup. Migration 042 links previously delivered quotes to their original invoices without inventing holds. Confirm read access to credit_holds, credit_deliveries, credit_reserved and credit_remaining, plus API inserts on the two tables. Keep earlier API versions offline after migration. They ignore pending commitments.

requestPacking accepts the original recipeId and target or a plans array containing those fields. Revisions apply to the group as a whole. reserveCredit holds the order after acceptance. deliverCreditQuote automatically reserves an accepted order if necessary. Omit lines to invoice the remaining balance or supply skuId and quantity pairs for a partial shipment. Every delivery needs a distinct invoice reference and proof. The returned version belongs to the order. Use the invoice's own version for tradeConfirm. Read deliveries for all invoices, including the final invoice also exposed by invoiceId.

Run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh` on a clean Linux test workspace. It runs the fulfilment suite, copies the stopped test database into a separate directory, checks the remaining copy, credit and unposted invoice on port 55433 and reconciles the restored database. Run the work and supply suites on separate fresh clusters. Reconcile stock movements, releases, quoted rates, quantity ceilings and confirmed trade totals before continuing.

## Packing requisitions, supplier amendments and credit quotes

Pause writers during the migration. Rehearse with a copy of the actual schema and confirm scoped access to work_requests, work_decisions, request_bags, current_requests, purchase_amendments and the new identity sequence. Confirm the reporting role can read these records. Test the updated incoming_lines view with cancellations. Prior releases do not interpret cancelled orders correctly.

Packing and quotation requests use the current request version for If-Match. New decisions are immutable. Submit a unique request reference and keep the idempotency key through retries. Packing approval does not guarantee stock. Sealing recomputes ready bags, required editions and component availability. One approved batch creates one set of physical identifiers with an independent sample task. Quote acceptance requires a unique purchase order per debtor. An accepted order can be delivered after the offer expires. Delivery creates an unconfirmed trade document. Confirming it separately checks stock and credit exposure.

A supplier amendment uses the current purchase version, the existing supplier review queue and a unique supplier evidence reference upon approval. Full cancellation requires no receipts and no outstanding billing. A quantity amendment includes all lines and their revised totals. Existing payments, linked returns or unresolved bills can prevent an amendment. Historical requests retain initial quantities. The linked purchase shows its current commitment. See the [operating guide](../ops/purchasing-and-counts.md#change-an-approved-supplier-order).

Run APP_ENV=test bash scripts/identity-test.sh work on a clean disposable cluster. Use the supply suite on a separate fresh cluster for the linked cancellation drill. After the standard build and verification run bash scripts/test-work-orders.sh to exercise staff workflows and downloads on separate data.

## Requisitions and delivered credit sales

Pause writers during migration. Migration 039 backfills one immutable line per legacy trade invoice. It stops on non-integral historical unit rates. Investigate the source documents in that case. Old single-title payloads remain valid. Multi-line requests carry lines with skuId, quantity, unitPaise and costPaise. The header SKU is null for multi-line invoices. Consumers must read lines. Invoice and cost are totals in paise. The existing credit check serializes confirmations for a debtor.

Migration 040 adds numbered requests and append-only decisions. Grant scoped access to the new tables, views and identity sequence before hosted use. Submit with the shortage revision in If-Match and the plan version in the request. Review and conversion use the request version. Write requests require idempotency keys. The worker and conversion share one calculation. Conversion locks the affected item and stock, checks the live proposal and posts one linked document in the same transaction. Approved transfers still require source dispatch. See the [operating procedure](../ops/purchasing-and-counts.md#requisition-review-and-conversion).

Run APP_ENV=test bash scripts/identity-test.sh supply in an untouched isolated test workspace for the purchase, transfer, credit and legacy upgrade cases. The standard browser run uses a separate database and also tests the independent reviewer.

## Search and replenishment

Migration 037 stores title trigrams in a generated column and indexes title and active local-name trigrams without extensions. Exact SKU, barcode and active aliases take priority. Literal substring results precede any fallback. For name-only misses of 5 to 80 characters, the fallback orders candidates by descending Dice similarity of distinct character trigrams, then SKU. The local 0.45 cutoff is provisional. Never auto-add a suggestion. Test with real multilingual catalogue examples before enabling in stores.

Migration 038 backfills one snapshot per existing draft and adds an immutable history trigger. Check that the worker can insert shortage_history, the application can read it and incoming_lines, and the application can update policy and insert plan_changes. Allow for the products table rewrite and index build. Test the migration time on a disposable copy before cutover. Run migrations before resuming writers. No historical revisions are invented.

GET shortages/{id}/plan returns local ADMIN or MANAGER supply sources, the current policy and up to 20 changes and 20 draft revisions. POST to the same route requires ADMIN, a reason, an idempotency key and If-Match against the plan version. The worker processes the outbox asynchronously. The plan version is independent of the draft revision. If pending, refresh after the sweep. A deadline is optional. Undated, overdue or late arrivals do not reduce the recommendation. The legacy inbound field is still treated as timely and must exclude quantities already linked to a transfer or purchase.

Run bash scripts/identity-test.sh planning with APP_ENV=test in an untouched disposable workspace for the separate purchase and workbook drill. The standard verification uses a different shared stock fixture.

## Physical seal verification and refused claims

Both sendBag and receiveBag now require the seal string from the security strip in addition to the bag ID. Upgrade staff clients together. Confirm pre-existing in-transit bags against dispatch paperwork before rollout. Migration 036 distinguishes older transfers from new ones. For shipments with an approved opening, dispatch and receipt must match that opening. Older transfers without a linked opening store an unverified arrival observation. Each verified handoff has an immutable transfer_seal_checks row. Review seal_check_drift and investigate any unverified legacy handoffs.

A refused claim can have multiple receipts and disposal certificates. The staff screen lists each parcel and its quantity, with certificate references restricted to administrators. Receiving and certified disposal consume the same remaining quantity. A stale proposal requires fresh evidence and review. Retain the supplier balance until a separate credit is verified.

## Split counter tenders and independent counter discount rules

035 adds immutable receipt_tenders rows and a receipts.card column with a limit check. Checkout accepts one CASH tender, one CARD tender or one of each for the same total. A CARD tender needs a manual reference. Card amount can equal the total but cannot exceed it. Change comes only from cash. Cash posting covers total minus card and Bank posting covers the card amount. Drawer counts, shift reports and refund capacity subtract card from the receipt amount. Refunds stay cash-only from the drawer. Existing receipts receive one CASH tender row with their recorded cash amount and card zero. Older clients that insert receipts by position must stop before migration.

The same migration adds counter_discounts with an immutable history and one pending draft per location. `counterDiscounts` lists locations and their latest approved rule and pending draft. `proposeCounterDiscount` requires ADMIN, a matching previous approved rule ID, a value change, a value above zero when no prior rule exists and no pending draft. PERCENT values are basis points up to 5000 and zero disables. AMOUNT values are paise. `decideCounterDiscount` requires a different ADMIN and the matching If-Match version. The newest approved rule with value above zero applies to loose lines when their gross meets the minimum. Sealed bag lines keep their set pricing. The quote stores the rule snapshot and line discountPaise and netPaise. Checkout rejects a changed active rule with QUOTE_CHANGED. Separate pickup releases use the line net. Refunds use the line net. A counter discount leaves at least one paise per unit, so every release and refund has value. Reconciliation checks tender_drift, card_receipts against card_journal and cash against journal_cash. Use `APP_ENV=test bash scripts/identity-test.sh counter` for the focused suite.

## Supplier disposal and independent sample openings

033 adds supplier disposal certificates against a refused claim. The administrator proposes the certificate reference, quantity and reason with certified set to true. `disposeClaim` accepts only a case in RETURN_DUE and no more than the outstanding copies. A second administrator reviews through `reviewChange` within 24 hours. Approval writes off the certified quantity at recorded cost to Damage. It leaves the supplier payable unchanged. `refused_totals` counts returned parcels and disposal certificates separately. Check `disposal_drift` and the inspection certificates after migration. Historic single return receipts stay valid through the changed key on `rejection_receipts`.

034 adds immutable sample openings. A packed batch creates a PACK task with the selected bag and every member. Warehouse staff request a DISPATCH task on `requestOpening` with a bag and a different warehouse destination. `checkOpening` requires a manager or administrator who did not pack the bag, the selected bag ID, a count for every line, an intact seal declaration and a new seal ID when the check passes. A failed check stays INVESTIGATE and blocks the batch until a later check passes. `cancelOpening` cancels only a dispatch task that is not under investigation. A passed dispatch opening authorises one `sendBag` by its requester to its destination within 24 hours. `sampleDesk` lists tasks for the location; administrators see every location. Migration 034 queues a PACK opening for existing unallocated, unopened warehouse bags. Check `pending_openings` and `opening_drift` in reconciliation. Use `APP_ENV=test bash scripts/identity-test.sh supplier-controls` for the focused suites, including `tests/samples.mjs`.

## Rate, refusal and seal count controls

031 preserves each purchase line's original cost in valuation_cost, including historic orders. The approved supplier rate remains in unit_cost. The journal records the difference for prior and later receipts. Check rate_drift, adjustment_drift, inspection_drift and the supplier balance after migration. The old writer lacks the required valuation column. Pause writes, back up and deploy matching versions together. A rejection leaves the remaining units in publisher transit until the warehouse records physical return or accounts approves certified disposal. Payment holds include RETURN_DUE.

032 adds immutable seal counts and independent observations. The expected list includes every unconsumed bag at the assigned location. Counted IDs stay hidden until both readings are complete. Movement or a changed list invalidates the session. The latest result at every counted location must be MATCHED for unresolved_seals to clear. Start a new count after resolving discrepancies. No count action changes inventory. From the project root in separate disposable containers, use `APP_ENV=test bash scripts/identity-test.sh seal-close` and `APP_ENV=test bash scripts/identity-test.sh supplier-controls`. The first requires a pristine seed with 100 loose copies of each common title. The second transfers stock between locations. Each command requires an empty local test directory.

## Adjustment and custody controls

029 adds immutable supplier change requests and decisions. Financial changes require a second administrator, a current source version and approval within 24 hours. Review takes the original order or case lock before checking dependencies. An accepted split reversal excludes the bill from current_splits. Whole replacements use a new journal generation. Preserve the original numbers, snapshots, matches and offset entries through any export or restore. Compare purchase_payable against purchase_ledger. Check adjustment_drift for inconsistent approvals.

030 moves the complete sealed bin to a transfer-specific location and keeps the same bag ID through receipt. Reconcile seal_drift and overdue_bags. The destination may unpack or return the seal. Set discounts are scoped to the original event for both online and offline pricing. Never run earlier clients and writers against transferred stock. Reconcile any outstanding offline grants before migration.

Use an isolated test database with synthetic credentials to run `node --test tests/custody.mjs` separately. Its reserved component fixture temporarily changes a stock hold and must never run against business data.

## Supplier documents, curriculum and packing

Pause writes before migration. Retain a consistent backup and reconcile queued counter commands. Deploy the matching clients, worker and API together. Older writers cannot account for partial credits or retired recipes. Restore a compatible snapshot for rollback only after accounting for all later transactions.

- 026 shares the supplier invoice registry across whole and split documents. Choose one mode per order. Each split uses cumulative quantities by SKU. A receipt can match several bills. Reuse the original request key after an uncertain response. Check split_drift before settlement. Partial credits reduce the pending units at recorded cost. Omitting quantity credits all remaining units.
- 027 separates a proposal from the published variant. A second administrator reviews the exact snapshot. Rebuild stale proposals and refresh draft quotes. Retain old recipes for sealed bags and accepted orders.
- 028 records packing changes. Keep warehouse actions scoped to the assigned location. A batch consumes only free components and commits together. A repack retires the previous ID. Reprint the existing label after a printer failure.

See [Booklists and packing](../ops/booklists-and-packing.md) for operator steps.

## Purchasing and stock control

The stock desk GET supports optional `transferQuery`, `purchaseQuery` and `countQuery` filters of up to 100 characters. Each prefix also accepts `Scope` (all or open) and `Page` (a positive integer of up to eight digits). Each list has a 200-record limit and its own `page` and `hasMore` under `pages.transfers`, `pages.purchases` or `pages.checks`. Search is case-insensitive and treats wildcard characters literally. One response uses one database snapshot. Pages may move after writes.

Read the [operating procedure](../ops/purchasing-and-counts.md) before rehearsal. Do not run an old writer with new multi-line orders. It could treat internal lines as independent purchases. Pause writes and retain a consistent pre-upgrade backup.

- 021 adds grouped purchase lines and independent count decisions. The first procurement row owns the public ID and supplier invoice. Only the header accepts commands. The API retains single-line request compatibility. Use the lines array to display quantities and rates. Each accepted receipt writes one receiving note per included SKU with a shared document reference. Approval and invoice matching lock the whole order.
- 022 retains invoice correction proposals, original values and independent decisions. Only exact corrections to existing terms qualify. The original publisher, invoice number, fiscal year and date remain fixed.
- 023 separates inspection, damage loss, dispatch and publisher credit. Physical units remain in custody until final disposition. The label inspection is reserved for the customer return bin. Review existing bag IDs for this name before migrating real records.
- 024 adds manual bank evidence and supplier advances. Lock the publisher and recheck the invoice balance, pending returns and advance before posting. Use a distinct reference for each document. No banking connection is involved.
- 025 indexes the read-only movement drill-down. Stock history compares current and rebuilt balances within one repeatable-read snapshot. Older movement pages use a descending movement ID cursor. Refresh to start a new investigation.

The application role needs access to the new tables and views. Validate hosted grants separately. Include inspection, supplier and count evidence in restore drills. The report role requires read-only access. The synthetic upgrade fixture runs the migrations in sequence.

## Earlier migration notes

- Migration 017 copies staged and published CSV sources into an immutable revision history. Reviewers must have no authorship in the batch. On HTTP 412, fetch importHistory and retain the operator's draft until they decide how to resolve it.
- Migration 018 adds seven-day replay. Only the serialized outbox worker assigns replay positions. Use nextCursor only after a successful snapshot or refresh. Empty, unknown, expired and out-of-scope anchors request a fresh snapshot. A null checkpoint is valid when the stream is empty. Replayed notifications never authorize a sale. Guest event visibility follows current order ownership.
- Migration 019 stores drafts by shift and device. A held draft invalidates the previous quote. A successful revised quote updates the stored draft. Resume, cancel or finish all drafts before close. Quote and stock changes remain transactional. Older clients cannot manage these drafts.
- Migration 020 adds local catalogue names and ISBN entries. Exact SKU and barcode matches take precedence. Retiring a name preserves the original record. Grant the existing application role access to the new tables and sequence before attempting a restricted deployment.
- Do not downgrade with live drafts or revised imports. A prior client could display obsolete source evidence. Rehearse recovery from a consistent pre-migration backup first.

## Existing identity and recovery operations

- deviceCheck accepts the device secret and grant ID. Its only business response is an active flag. It does not issue a login or disclose the allocation. A disconnected device can still use the existing lease until local expiry.
- stepUp accepts an unused time code on an authenticated administrator session. Its freshness is session-specific. No session lifetime extension or new bearer token is issued.
- requestRecovery accepts a quarantined grant ID, next server sequence, original unposted entries, counts in allocation order, full drawer cash in paise, device custody declaration, verification and reason. No release occurs on proposal.
- decideRecovery accepts the proposal ID, independent approval or decline, and a reason. The approval transaction rechecks the revoked identity, shift, drawer, pending refunds, receipt evidence and stock before applying the existing offline sale and return operations. The original cashier remains disabled.
- Operator transport requires AWS CLI v2. Use a private RAM-backed TMPDIR for staging sends. The temporary file is removed after provider acceptance or refusal. The hosted health command also validates signed-out routes and HTTPS response headers. See [test scope](../ops/staging-and-android-tests.md).
- Invitation delivery commits a SENDING attempt before contacting the provider. A late response cannot reactivate an invalidated link. Recover initial delivery failures using the operator procedure.

See [incident procedures](../ops/recovery-and-access.md) for scope, evidence and reproduction.

# Historical contract 9.2.0

SHA-256 02d8634d8cf1136beeeb220a88ac8fe0e5c06fa2e82feab936dd5c2894f8b45c. Apply 014 and 015 together after 013. Existing single-SKU leases use the original command shape. Existing refund reviews stay with their original payment shift. Do not downgrade an active mixed allocation, pending queue or refund. Preserve the encrypted queue, local acknowledgement database, server command records and movement history through an upgrade.

## Offline cash

Use allocateOffline with shiftId, loose (an array of skuId and quantity pairs) and bagIds. Either array may be empty. The combined limit is 100 copies and ten bags. Hold the entire sealed container. A grant is device-, user-, shift- and location-specific. Its provisional receipt range is grant ID plus sequence 1 through quantity inclusive. Server invoice numbers remain separate.

When lines are present, use only line-level prices and quantities. Top-level pricePaise is zero to prevent a single-price checkout on an older client. Keep the returned order of lines for the lifetime of the grant. Send quantities with every syncOffline command, including zero for omitted lines, and the sum as quantity. Use the sale intent as the retry key. Return with counts in the same order and their sum as remaining. Any mismatch blocks the whole command.

The first sale against a bag moves its contents from the sealed bin to held loose stock and retires the ID on sync. The sale consumes only the selected units. A complete bag receives its frozen approved set discount once. Unopened returned bags stay sealed. Keep leftover copies separated by source bag on the device until counted. The offline_components and offline_component_errors views compare component balances, sales, lease holds, unpacking, returns and invoice amounts. A quarantined grant can reconcile arithmetically while still requiring investigation.

## Pickup refund

Only the original cashier at the payment location can initiate a refund in an open shift. Drawer funds are checked before review and posting, with other pending refunds reserved. The administrator sees paymentShift and refundShift in pickupWatch. The review locks collection and paying-shift closure. Approval applies to that drawer and outstanding invoice version. Post with the original request ID as the retry key. The Cancellations worksheet records both shifts. Never adjust the opening cash or count of the closed payment shift. Goods already delivered follow the separate returns process.

## Delivered goods

Migration 015 adds the paying drawer to returns and provides return_drawers for historical and new records. The original cashier can request a return in a later open shift at the original location. The server reserves capacity for active requests until their 15-minute expiry and rechecks funds under the paying shift lock when approving. The administrator's approval posts the reversal and moves copies to inspection. The report, Returns worksheet, Drawer control and reconciliation use the paying shift. Test with the last case in tests/pickup.mjs, which replays both commands and compares the closed shift, inspection stock, workbook and dashboard.

# Historical contract 9.1.1

SHA-256 d32eba80ace6c15fe7925bd2b9822f6517b880553723d6c4de7e6f6aaac97652. The generated register contains 86 operations on 83 paths. Apply migrations 011–013 together after 010. Do not deploy the intermediate direct cancellation flow. A prior cancellation without review evidence is flagged for manual investigation. Rollback must preserve all pending decisions and stock holds. Do not switch back to an API that cannot enforce pending approvals.

The cashier requests cancellation using the current pickup version. ADMIN decides using the request ID and the same pickup version. Approval authorizes only the original cashier, location, open shift, invoice version and outstanding balance. The final call includes requestId and countConfirmed, with the request ID reused as the command key. Current clients must refresh the pickup list after review. The 9.0.0 local checkpoint below is historical.

# Historical contract 9.0.0
SHA-256 facd8f2a20952f28f3fa07304b39c06fad1d8d9cd6ab3cf47e3249077da3308e. JSON-form OpenAPI 3.1 in packages/contracts/openapi.yaml. Run npm ci, node scripts/generate.mjs --check and ./ops up --env local. Only synthetic accounts in .local/local/users.json. Use cashier / shop / BK1 for a ₹100 cash handover. Never switch to fixtures on network failure. See operations.csv for the registered subset. Response schemas are partial. Contract 9.0.0 adds nine identity and offline operations and migration 010. Migrations 001 to 010 remain unchanged through 9.0.0.

## Staff invitations, MFA and device pairing

ADMIN can queue an invitation with admin/staff/invite (userId, verified email, locationId, role). A userId or a pending or verified email cannot be reused. Staff access lists invites and statuses, and admin/staff/{id} accepts REVOKE or RESEND with a reason. RESEND clears the old link. Activation uses the single-use link token in the staff site hash fragment, a password of 15 to 128 characters, a 32-character base32 beginner seed and the first 6-digit time code. Only the link digest is stored. The seed is encrypted with AES-256-GCM under NBBH_TEST_MFA_KEY in local and test, or /run/secrets/mfa_key in hosted mode (64 lowercase hex characters). The invitation is consumed, the account is created and the first time step is recorded.

Sign-in requires a current time code for every activated account. Replays and older codes fail. A CASHIER can bind one device by sending a new 64-character hex deviceSecret with sign-in; later sign-in from another secret fails with DEVICE_DENIED. Privileged ADMIN mutations require a sign-in within the last five minutes; sign in again with a fresh code when FRESH_MFA_REQUIRED is returned. REVOKE disables the user, revokes the identity, deletes all sessions and quarantines open offline grants. Hosted delivery uses scripts/staff-invites.mjs send with SES_SENDER and APPROVED_INVITE. Do not send messages from tests. There is no production seed.

## Leased offline cash

Offline grants are limited to a paired CASHIER with an open shift. offline/grants reserves 1 to 100 copies of one SKU for two hours and returns a grant with remaining copies and the next sequence. A cashier has at most one open grant. offline/current returns the open grant for the signed-in device. offline/grants/{id}/sales posts one sale when the sequence matches, the sale time is inside the lease, the cash covers price times quantity and the client retries with the same Idempotency-Key (the sale intent ID). It returns a normal receipt with offlineNumber equal to grant ID and sequence. Partial or extra cash is refused. offline/grants/{id}/return requires the next sequence, the exact remaining count and countConfirmed true; it closes the grant and releases the held copies. Shift close is blocked while any grant is open or quarantined. admin/offline lists outstanding and quarantined grants.

The client ledger helpers live in packages/offline.ts and the mobile screen persists the ledger in SQLCipher before it shows a provisional receipt. Each grant covers one SKU only. There are no bag, receipt-range or multi-SKU leases, and an expired lease authorises no new sale until the cashier returns or an administrator reviews it. Run APP_ENV=test bash scripts/identity-test.sh on a fresh disposable database before ./ops verify --env test. The browser invitation flow is tests/identity-ui.mjs. Device and native SQLCipher evidence remain untested.

For stateless sample responses run `APP_ENV=test node scripts/mock.mjs` on loopback port 4110. The mock cannot prove permissions, stock availability or successful payment. Use the disposable API for workflow tests. Each POST has a request example. The first cash sale and stock control operations have additional response checks.

## Sealed bag pricing

The ADMIN operations setPrices, proposePrice and decidePrice list active rules, submit a proposal against the previous approved ID or null, and decide a pending version. Each decision requires a different ADMIN. A quote snapshots the applicable rule ID and returns group pricing plus net line values. A checkout with a superseded rule returns QUOTE_CHANGED. Request a new cart revision before resubmitting. Legacy bag quotes created before migration 005 also require a new review. Previously issued receipts retain their recorded prices.

## Separate counter handover

Use SEPARATE on sales/quotes and reservationConfirmed set to true on sales/checkout. IMMEDIATE continues to require handoverConfirmed. Send one acknowledgement matching the quoted mode. The server returns RESERVED for separate checkout. A proof appears once and only its digest is retained. A command replay returns the original receipt without the proof. Query sales/pickups for the cashier’s outstanding invoices and request a versioned replacement with a reason when needed.

The receiving employee posts a code to sales/pickups/check. For a reserved result match the physical items and submit the proof with confirmed set to true to sales/pickups/{id}/issue using the current version. Check a code with a fresh command key after an uncertain result. An issue replay with its original key returns the saved result. A fresh scan after issue returns ISSUED and alreadyIssued with the original actor and timestamp. Keep codes out of URLs, browser storage, screenshots and logs.

## Multiple visits

On a new invoice each included entry has a pickupLine. An inspected code returns the remaining groups and remainingPaise. For issuePickup, send lines as an array of objects with line and quantity, using the current proof and version. Omit unselected entries. Omitting the entire array releases all remaining items. Zero, duplicate, excessive, unknown or incomplete bag selections are invalid. Older reservations without the per-unit cost snapshot can still be issued together.

A partial result has state PART_RELEASED and includes releasePaise, remainingPaise and a one-time proof for the next visit. Store no proof in logs. The caller must privately pass the new proof to the customer. A fresh scan of an earlier code returns the historical release with alreadyIssued set to true and no new proof. Use the latest code or the cashier’s current list for the live balance. A lost response requires the original cashier to replace the missing code after verifying the receipt. The final visit returns ISSUED.

## Prepaid loose copies

Use LATER for an opted-in loose line and SEPARATE handover. Require explicit customer acceptance before sending backorderConfirmed true. Display ready and waiting units separately. A WAITING result authorises no issue. Submit only selected ready quantities against the current proof. Replace the proof after a partial issue. A stock receipt can increase readiness without another payment. See tests/pickup.mjs for concurrent receipt and rollback examples.

## Pickup reviews

ADMIN can GET /api/v1/admin/pickup-watch and POST /api/v1/admin/pickup-watch/{id}. Use the review version as If-Match, a new Idempotency-Key for each new action, and send pickupVersion plus reason. Reuse the key for a transport retry. On HTTP 412 refresh before resubmission. The POST locks the pickup, checks proof revision and completion and records the current outstanding amount. The queue includes uncollected invoices only. Staff myPickups returns priority and dueAt within the existing owner and location restrictions.
