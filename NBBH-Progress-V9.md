# Navin Bharati Book House · V9 work in progress

The current local contract is 9.38.0 through migration 126. Administrators can [save school quotations and export PDFs](docs/ops/quotation.md). [V9.38 production controls](docs/ops/cutover-9.38.md) add a release-bound Lightsail profile, strict accounting close and evidence verification. See [payment and customer service](docs/ops/service-9.37.md), [contract verification](evidence/v9-verification-9.38.0.txt) and [release gates](docs/V9_PRODUCTION_READINESS.md). Live payments and production remain on hold.

The current local implementation includes the digital payment review workbook, split settlement decisions, printable family cash receipts, private handwritten recovery, partial pickup balances, exchange cash evidence, Hindi and Bengali guide phrases, service restrictions with independent reopening and private rolling health checks. Startup verifies the migration ledger. See [incident controls](docs/ops/incidents.md) and [performance limits](docs/V9_PERFORMANCE_REPORT.md).

## Printing and catalogue review

See [printing and exceptions](docs/ops/printing.md) for the supported document types, language choices, published edition lookup and offline conflict filters. The [performance report](docs/V9_PERFORMANCE_REPORT.md) distinguishes timed rehearsals from short bursts.

## Historical statements and family recovery

Migration 123 adds saved statements and decisions. A second administrator compares the completed period with a separate register. Verified copies remain available after later corrections. Hindi and Bengali recovery checks cover interrupted order loading and status updates. See [statement procedures](docs/ops/party-statements.md) and [local test evidence](evidence/v9-verification-9.37.0.txt).

## Financial follow-up

Administrators can now review [customer statements and supplier history](docs/ops/party-statements.md) under Trade. The family report checks the settlement of returned merchandise, including later refunds of replacement goods. See [pickup reconciliation](docs/ops/family-bookshop.md).

## Post-merge review

See the [gap assessment](docs/V9_POST_MERGE_GAPS.md) for completed fixes, unfinished local work and external release gates. [Burst measurements](docs/V9_PERFORMANCE_REPORT.md) now include the merged migration 122 build.

## GitHub integration

The family bookshop opens at `/`. Combined child orders, receipts, disputes and refunds remain available at `/collection`. The pickup desk routes disputes and refund reviews to reviewers, then authorized cash refunds to cashiers.

The merged database keeps ERP migrations 001–105. The bookshop branch's 066–082 scripts now occupy 106–122. The migration runner checks historical ledger hashes before remapping those entries. Use the runner for upgrades and retain a verified backup.

## Verification and recovery

The staff and school web clients now support keyboard skip links and narrow-screen checks at 150% text size. The browser runner includes the digital payment queue, school register, accounting, profitability, cost assignment, routing, custody and shift control. See the [local measurements](docs/V9_PERFORMANCE_REPORT.md) for the 30-round pilot, simultaneous order bursts and worker restart with 50,000 school policies.

The [recovery runbook](docs/V9_DISASTER_RECOVERY.md) covers real age encryption with disposable identities, source comparisons across 280 tables for restore and 279 for deployment (which excludes migration receipts) and separate agreement and representative evidence. The [rehearsal instructions](docs/ops/external-validation.md) use a local object store fixture. Record hosted measurements separately. Never count a fixture as business approval or proof of live delivery.

## Earlier checkpoints

[Invoice review and local reports](docs/ops/invoice-review.md) now support the eight-line printed layout, independent sample scoring, two-year demand exports and bank fee comparison. [Test evidence](evidence/invoice-review-069.txt).

Migration 069 and [external validation procedures](docs/ops/external-validation.md) extend the local 9.36.0 snapshot. Production is on HOLD. See [verification](evidence/external-069.txt).

Continues the V8.1.6 pickup review build. See [baseline](docs/V9_INFRASTRUCTURE_AUDIT.md), [gate decisions](docs/V9_PRODUCTION_READINESS.md) and [all business gaps](docs/backend/progress.md).

## Family billing and administrative controls · contract 9.36.0

Migration 067 records guest cash refund cases, decisions and payments. Migration 068 adds reviewed party changes, historical balances and access reviews. See [operator instructions and limitations](docs/ops/controls-9.36.md) and [verification](evidence/v9-verification-9.36.0.txt). This is an unsigned local build with synthetic records.

## Offline reconciliation and customer billing · contract 9.35.0

Migration 066 adds immutable offline failure and resolution records. The counter now supports receipt and availability lookup. Guest families can switch between separate orders and print the original bill after the first release. The 281 operations include 266 modeled JSON responses and 15 file downloads. See the [operator guide](docs/ops/reconciliation-9.35.md) and [local verification record](evidence/v9-verification-9.35.0.txt). Production remains on hold.

## Combined ERP and school operations · contract 9.34.0

Integrated the work through V9.33 with the school workflow changes through 271483b. The shared API contains 279 operations on 261 paths. Both fulfilment suites are retained. See the [upgrade notes](docs/backend/handoff.md) and [school operations](docs/ops/school-fulfilment.md).

- [Both upgrade paths](evidence/v9-merge-9.34.0.txt) preserve the original tables and all 65 migration hashes on repeat application. The four school migrations retain their original contents under 062–065.
- [Routed billing and evidence](evidence/v9-routing-9.34.0.txt) passed 17 focused checks including restore. [Order recovery](evidence/v9-fulfilment-9.34.0.txt) passed eight checks and preserved the partial order. [Combined regression](evidence/v9-regression-9.34.0.txt) passed 127 Node tests, including school handover and return workflows. Eight load checks reported zero errors. Restore preserved 211 receipts and invoices at movement 941, eight unsigned test shifts and one pending synthetic replacement. Operational release remains on HOLD.

## Historical publisher and authority reviews · contract 9.33.0

Apply 061 after 060 with a verified recovery copy and stopped writers. The [handoff](docs/backend/handoff.md) covers 257 operations on 239 paths. See [administrator procedures](docs/administrator.md) before upgrading.

- All existing direct invoice lines require document review before new publisher set-offs. Earlier snapshots do not distinguish backfills from new entries. Approval changes the effective publisher and retains the original supplier, cost and settlement history. Resolve affected commitments before moving an active payable.
- A second administrator verifies representative appointments, renewals and withdrawals. Agreements bind to that specific identity revision and expire no later than the appointment. Previous agreements without verified evidence require a fresh revision. File comparison occurs in the browser using SHA-256. The service compares supplied fingerprints and records who reviewed the evidence. Staff must independently verify the issuer and signature and retain source files.
- [17 focused and upgrade checks](evidence/v9-routing-9.33.0.txt) passed. A migrated payable stayed at ₹29 after publisher confirmation. A separate ₹280 line moved from P6 to P7 without changing debt. Restore retained the original and corrected publisher, evidence fingerprints and disabled authority. Inventory and the ledger both totalled ₹4,09,190.
- [Nine browser workflows](evidence/v9-routing-ui-9.33.0.txt) passed, including representative verification, independent agreement review and publisher correction. [Order and customer recovery](evidence/v9-recovery-9.33.0.txt) passed 25 checks. [Bank and profit recovery](evidence/v9-bank-profit-9.33.0.txt) passed 42. [Android preview](evidence/v9-preview-9.33.0.txt) passed local configuration, type and bundle checks.
- [Regression](evidence/v9-regression-9.33.0.txt) passed 119 Node tests and 47 browser workflows. Eight synthetic load checks reported zero errors. Restore matched 211 receipts and invoices at movement 647 with eight unsigned test shifts. The focused checks also ran after the final validation changes for existing representative codes, names and suspensions.
- Production remains on HOLD. Match real records and signatures before applying live changes. AWS and physical Android verification remain outstanding. See [remaining requirements](docs/backend/progress.md).

## Route agreements and publisher allocations · contract 9.32.0

Apply migration 060 after 059 with writers stopped and a verified backup. The [handoff](docs/backend/handoff.md) covers 253 operations on 235 paths. The [administrator guide](docs/administrator.md) explains the new controls.

- A second administrator approves school authority terms. Methods cover payment to NBBH, representative remittance and documented publisher adjustment. Approval replaces the previous revision. Terms can expire or be suspended. Verification rejects a report tied to superseded terms. Representative changes need a new authority.
- A direct invoice can settle several publisher payables under one reference. Only approved publishers can participate. Each allocation is capped at the remaining amount owed to that publisher and the aggregate is capped at custody. Reversals preserve the original and restore selected portions. No school debt is discharged twice.
- All [14 routing and upgrade tests](evidence/v9-routing-9.32.0.txt) passed. Competing approvals produced just one active revision. In the two-publisher example, a ₹110 adjustment split ₹70 and ₹40. Restoring ₹30 to the second publisher left ₹0 and ₹60 payable. The school still owed ₹20 and ₹100 remained in custody. Restore preserved these portions and the suspended authority. A separate upgrade case retained a ₹40 previous adjustment with ₹5 reserved for a pending reversal.
- [Seven browser checks](evidence/v9-routing-ui-9.32.0.txt) exercised approval, two-publisher allocation, filtering and a selective reversal alongside purchasing, stock, dispute and collection checks. The [bank and profit suites](evidence/v9-bank-profit-9.32.0.txt) passed 42 tests and restored the ledgers.
- [Order and customer recovery](evidence/v9-recovery-9.32.0.txt) passed 25 tests. The [Android preview](evidence/v9-preview-9.32.0.txt) passed configuration checks, type checking and bundle export. The [regression suite](evidence/v9-regression-9.32.0.txt) passed 119 Node tests and 47 browser workflows. Eight synthetic load checks reported zero errors. Restart and restore matched 211 receipts and invoices at movement 647, with eight unsigned test shifts. The focused browser suite was rerun after the final explicit settlement method selection change.
- Production remains on HOLD. Historical publisher snapshots use the catalogue at migration time. Check them against source invoices. Custody age assumes oldest funds settle first. Real identity, agreement and source evidence validation, hosted testing and physical device checks remain outstanding. Automatic transfers remain disabled. See [remaining requirements](docs/backend/progress.md).

## Routed fulfilment and settlement corrections · contract 9.31.0

Stop writers and verify a restorable backup before upgrading 058 to 059. The [handoff](docs/backend/handoff.md) covers 250 operations on 232 paths. Use the [administrator guide](docs/administrator.md) for location selection, dispute handling and correction procedures.

- Existing routed orders stay publisher-direct. Stocked routes use one selected location for reservations, deliveries, releases, sound returns and damaged inspection. The direct example continues to post payable without physical movement.
- A disputed invoice stops new settlement reports and verification until independent resolution. Reviewed reversals preserve the original, apply a signed journal and recheck available custody and credit headroom. Direct single-publisher set-off requires explicit agreement evidence and never discharges school debt twice. A ₹350 collection against a ₹240 payable left ₹110 custody. A ₹40 reversal raised custody to ₹150 and left ₹50 due from the school.
- Approved purchase amendments can permanently cancel unreceived titles before invoicing. The first line can retain the order identity with zero units. Received quantities and the remaining invoice workflow stay intact.
- [Ten focused tests and restore](evidence/v9-routing-9.31.0.txt) passed. Inventory and the ledger matched at ₹4,09,190. The credit-limit test left ₹5,00,000 debt and ₹160 custody across the synthetic account. [Order and debtor checks](evidence/v9-recovery-9.31.0.txt) passed 25 cases. [Bank and profit checks](evidence/v9-bank-profit-9.31.0.txt) passed 42. Each suite restored its own database.
- [Five browser workflows](evidence/v9-routing-ui-9.31.0.txt) passed for purchasing, warehouse delivery, dispute review, partial reversal and publisher set-off. [Local regression](evidence/v9-regression-9.31.0.txt) passed 119 Node tests and 47 browser workflows. Eight synthetic load checks reported zero errors. Restart and restore matched 211 receipts and 211 invoices at movement 647 with eight unsigned test shifts. [Android preview](evidence/v9-preview-9.31.0.txt) passed configuration, type checks and offline bundle export.
- Production remains on HOLD. Confirm actual agreement methods, publisher identities and original documents. Automatic settlement remains disabled. Multi-publisher allocation, journal reconstruction for legacy records, hosted checks and physical-device verification remain open. See [remaining requirements](docs/backend/progress.md).

## Split supplier sourcing and historical delivery evidence · contract 9.30.0

Apply migration 058 after 057 with a verified backup and stopped writers. The [handoff](docs/backend/handoff.md) covers 244 operations on 226 paths. Existing whole-line links remain valid.

- [Alternate suppliers and split costs](docs/administrator.md#splitting-a-sale-between-suppliers) support independent approval of a second supplier for a specific title, dates and quantity tier. Sale quantities must reconcile exactly across matched purchases. [Returns and source changes](docs/ops/accounting.md#split-cost-reconciliation) use the approved sequence and preserve the prior basis.
- [Historical delivery recovery](docs/administrator.md#recovering-costs-by-delivery) uses each release separately. Reviewers can record costs for the documented portion. Missing movements stay visible and prevent premature journal corrections.
- [Report-wide filters](docs/administrator.md#filtering-the-whole-report) apply channel and cost evidence selections to period totals, year comparisons, source detail and Excel. Common expenses and fees stay separate from channel sales.
- [Focused tests](evidence/v9-profit-9.30.0.txt) passed 30 cases, including two releases from one invoice, alternate supplier limits, a return spanning both source purchases, restored split quantities and recovery evidence. The restored inventory and ledger both measured ₹4,05,900. [Browser checks](evidence/v9-profit-ui-9.30.0.txt) passed 18 workflows. [Related suites](evidence/v9-recovery-9.30.0.txt) passed 24 tests and three restores.
- [Local regression](evidence/v9-regression-9.30.0.txt) passed 119 Node tests and 47 browser workflows. Eight synthetic load checks reported no errors. Restart and restore preserved 211 receipts and invoices at movement 647 with eight unsigned synthetic shifts. [Android preview](evidence/v9-preview-9.30.0.txt) passed configuration checks, type checking and export.
- Production remains on HOLD. The [remaining requirements](docs/backend/progress.md) include routed warehouse fulfilment and reversals, selected-line purchase cancellations, credit-sale return corrections, commission variants and external validation. No AWS deployment or physical device validation was attempted.

## Sales costs and historical school profitability · contract 9.29.0

Apply 057 after 056 with writers stopped and a verified backup. The [handoff](docs/backend/handoff.md) covers 244 operations on 226 paths.

- [Supplier links](docs/administrator.md#linking-costs-to-a-sale) require independent approval against matched purchase quantities. Verified supplier credits and landed charges affect linked sale costs. Returns reverse the original share. [Dated adjustments](docs/ops/accounting.md#supplier-costs-and-reviewed-repairs) preserve prior periods and track the remaining purchase capacity.
- [Cost recovery](docs/administrator.md#repairing-missing-costs) reconstructs fully missing direct sale lines from documented costs and matching movement quantities. A separate review posts missing or incorrect cost differences in the current open period. No stock quantities change.
- [Historical reporting](docs/administrator.md#profitability-as-of-a-time) uses an IST cutoff for school and invoice assignments, approved expenses, cost changes, trade debt and custody. The workbook includes supplier basis and dated adjustments.
- [Focused tests](evidence/v9-profit-9.29.0.txt) passed 27 cases and the restored database matched inventory and ledger at ₹4,06,140. [Browser tests](evidence/v9-profit-ui-9.29.0.txt) passed 14 checks. [Related suites](evidence/v9-recovery-9.29.0.txt) passed 24 tests across costing, attribution and accounting, including three restores. [Android preview](evidence/v9-preview-9.29.0.txt) passed configuration, type checks and export.
- The [regression run](evidence/v9-regression-9.29.0.txt) passed 119 Node tests and 47 browser workflows on the final local build. A counter sign-in timeout in the initial run did not recur in either full rerun. Restore matched 211 invoices and receipts at movement 647 with eight unsigned synthetic shifts. All eight local load checks reported zero errors.
- Production remains on HOLD. A sale line currently takes one supplier source. Incomplete legacy movement evidence, split sourcing, channel-wide and completeness filters, routed warehouse fulfilment and settlement exceptions remain in the [gap register](docs/backend/progress.md). AWS and physical Android gates remain open.

## Recovery receipt corrections and school supplies · contract 9.28.0

Stop writers and verify the backup before applying 056 after 055. The [handoff](docs/backend/handoff.md) covers 241 operations on 223 paths.

- [Recovery receipt corrections](docs/administrator.md#correcting-a-recovery-receipt) require independent review. Voids and replacements preserve the original evidence and post compensating journals. Resolve existing bank matches first.
- [Trade accounts and school supplies](docs/administrator.md#trade-accounts-and-school-supplies) require separate approval for an account and each confirmed direct or routed invoice. Current approved links attribute historical postings to the selected school year. [Posting rules](docs/ops/accounting.md#receipt-corrections-and-school-credit-attribution) distinguish sales, returns, credits, cost, debt and agent custody. Collections and remittances do not add sales.
- Local [focused checks](evidence/v9-profit-9.28.0.txt) passed 22 tests and verified the restored corrections and links with zero drift. [Browser checks](evidence/v9-profit-ui-9.28.0.txt) passed eleven checks including [posting review](docs/administrator.md#reviewing-sales-and-cost-evidence) with a simulated missing cost line. The browser suite ran again after adding these filters. [Related suites](evidence/v9-recovery-9.28.0.txt) passed 29 tests and three restores. [Regression](evidence/v9-regression-9.28.0.txt) passed 119 Node tests and 47 browser workflows. Restart retained 211 receipts at movement 647 with eight unsigned synthetic shifts. [Android preview](evidence/v9-preview-9.28.0.txt) passed configuration, type checking and export.
- Production remains on HOLD. See [open requirements](docs/backend/progress.md) for supplier adjustments against sales, incomplete cost review, historical reporting and routed fulfilment. Hosted AWS validation and physical Android restart remain outstanding.

## Commission recovery, payout corrections and cross-year reporting · contract 9.27.0

Apply 055 after 054 with writers stopped and a verified backup. The [handoff](docs/backend/handoff.md) covers 238 operations on 220 paths. See [voucher adjustments](docs/administrator.md#commission-recoveries-and-corrections), [school links](docs/administrator.md#school-identity-and-academic-years) and [posting rules](docs/ops/accounting.md#payout-and-reporting-controls).

- Trade records independently reviewed partial and complete bank recoveries. A correction reverses the active posting and optionally posts a replacement. Active matches must first be undone. The original, correction, recovery and current net amount remain traceable. No external funds move.
- Economics supports independently reviewed event links, academic year filters and combined school margins. Names are never used to infer identity. An unlinked event remains in unfiltered totals. Current links apply to the entire event. The scoped workbook includes academic years and mapping references. The administrator workbook includes correction and link history.
- [Sixteen focused checks](evidence/v9-profit-9.27.0.txt) include competing receipts, corrections after recovery, bank matches and a stopped restore. In the synthetic example a ₹79 posting was corrected to ₹76. Two bank receipts of ₹16 and ₹10 reduced the net payout to ₹50. Overpayment and reconciliation differences were zero after restore. The two-event year showed ₹420 contribution on ₹2,400 sales at 17.5%.
- [Seven browser checks](evidence/v9-profit-ui-9.27.0.txt) exercised approval, correction, full recovery, proof revision, year filters and workbook download. [Three related recovery suites](evidence/v9-recovery-9.27.0.txt) passed 30 checks. The [wider regression](evidence/v9-regression-9.27.0.txt) passed 119 Node tests and 47 browser workflows. Restore reproduced 211 invoices and receipts at watermark 647 with eight unsigned synthetic shifts. The focused checks cover the later refinement allowing a proof correction after recovery. Counts overlap. [Android preview](evidence/v9-preview-9.27.0.txt) passed configuration, type checking and export.

Production remains on hold. [Open work](docs/backend/progress.md) includes correction of recovery receipts, links from trade accounts and routed supplies to schools, historical as-of reports, and supplier adjustments linked to sales. No hosted AWS or physical device validation was performed.

## Commission vouchers, agreement revisions and school profitability · contract 9.26.0

Apply 054 after 053 with writers paused and a verified stopped backup. The [handoff](docs/backend/handoff.md) covers 233 operations on 215 paths. See [administrator instructions](docs/administrator.md#commission-agreements-and-payouts) and [posting rules](docs/ops/accounting.md#commission-versions-and-management-reporting).

- Trade supports prospective independently approved revisions with named beneficiaries. Existing accruals and returns stay on their agreement. A partial payout reserves available commission. Authorization, bank confirmation, decline and unpaid cancellation are separate actions. The first authorized legacy payout binds a verified payee. Confirmation records an external transfer and enables bank matching. The ERP initiates no transfer.
- Economics reports provisional results by event and inclusive IST dates, with weighted combined margins, channel splits from cost history, direct expenses, outstanding estimates, overhead, journal entries, SKU costs and commission activity. The scoped file has five sheets. The general workbook also includes balances and payout evidence.
- [Nine focused checks](evidence/v9-profit-9.26.0.txt) include upgrade, competing reservations, original-cost returns, future supplier pricing, duplicate proof rollback and statement matching. The stopped restore retained the P02 fixed fee result of ₹300 contribution on ₹1,700 sales at 17.65%. P07 recovered ₹120 contribution at 17.14% after Geography was returned. The simulated ₹29 overpayment remained visible. Commission, revision and payment drift were zero.
- [Browser workflows](evidence/v9-profit-ui-9.26.0.txt) covered agreement approval, payee revision, payout, filtered workbook download and expense assignment. [Three related recoveries](evidence/v9-recovery-9.26.0.txt) passed 30 checks. [Regression](evidence/v9-regression-9.26.0.txt) passed 119 Node tests and 47 browser workflows. Restore reproduced 211 invoices and receipts at watermark 647, with eight unsigned synthetic shifts. Counts overlap. [Android preview](evidence/v9-preview-9.26.0.txt) passed configuration, type checking and export.

Production remains on hold. Commission overpayment recovery, posted payout correction, explicit school mapping across years and trade accounts, sales-linked supplier cost adjustments and [other work](docs/backend/progress.md) remain open. No AWS or physical device validation was performed.

## Landed costs, supplier credits and expense assignment · contract 9.25.0

The [handoff](docs/backend/handoff.md) covers 228 operations on 210 paths. Apply 053 after 052 with writers paused and a verified stopped backup. Review [expense assignment](docs/administrator.md#expense-assignment) and [accounting treatment](docs/ops/accounting.md#expense-attribution-and-landed-goods).

- Economics shows agreed purchase rates, verified credits, retained quantities, inward charges and residual paise per line. Weighted proposals use retained quantities or net goods value. Reviewers can see changed bases. Assignments preserve booked costs and historical sales.
- Paid cash vouchers enter the expense pool automatically. Unpaid bills accrue once after independent review. A manual allocation can split a source between direct costs, shared costs and landed charges with a visible unassigned remainder. Linked estimates drop out of contribution only while replaced. Seven administrator workbook tabs expose sources, decisions, revisions and provisional school results.
- [Six attribution and upgrade checks](evidence/v9-attribution-9.25.0.txt) include concurrent approvals, duplicate proof rollback, negotiated credits, workbook checks, releases and a stopped database restore. The fully credited test line retained 400 paise of goods cost and 501 paise of charges. [Browser review](evidence/v9-attribution-ui-9.25.0.txt) assigned ₹70 of ₹75.25 and kept ₹5.25 unassigned. [Related suites](evidence/v9-recovery-9.25.0.txt) passed 23 checks across three restores. Counts overlap.
- [Regression](evidence/v9-regression-9.25.0.txt) passed 119 Node tests and 47 browser workflows. Restore reproduced 211 invoices and receipts at watermark 647 with eight unsigned synthetic shifts. The dedicated browser run covers the subsequent Economics refresh change. [Android preview](evidence/v9-preview-9.25.0.txt) passed configuration, type checking and export.

Production remains on hold. School results cover recorded event activity across all dates. Commission payouts, revised agreements, complete period and channel margins, invoice drill-down and [other requirements](docs/backend/progress.md) remain open. No hosted AWS or physical device validation was performed.

## Payouts, shift investigations and school registers · contract 9.24.0

Apply 052 after 051 with writers paused and a verified stopped backup. The [handoff](docs/backend/handoff.md) covers 223 operations on 205 paths. See the [administrator guide](docs/administrator.md#cash-custody), [cashier instructions](docs/employee-guide.md#paying-a-business-expense) and [posting matrix](docs/ops/accounting.md).

- A cashier submits an expense voucher. An administrator authorizes or declines. Reserved cash cannot also fund a refund, transfer or second payment. Recording payment requires the original cashier and a unique signed receipt. Only completed payment debits Expense and credits Cash.
- Every discrepant count opens an investigation. The case retains its investigator, notes, receipts, findings, review returns and signatures. A new count invalidates submitted findings. Independent sign-off locks recounts. Signing never clears a physical cash difference or deducts wages.
- Each accepted safe drop must be matched through a bank deposit before sign-off. Undoing that match reopens the affected signed shifts. Independent deposit correction posts an offset and returns the drops to safe custody. Both entries remain in the books and are excluded from new statement matches.
- The [school register](docs/administrator.md#school-register) shares event and IST date filters across daily totals and a school-only workbook. Handover, collection, approved return and pickup refund dates remain separate. Verified school UPI attribution and manual historical summaries remain open.
- [Regression](evidence/v9-regression-9.24.0.txt) passed 119 automated tests and 47 browser workflows. The stopped restore reproduced 211 invoices and receipts at movement 647. Eight synthetic shifts were unsigned. None had an unresolved cash discrepancy. The control check verifies integrity and reports unsigned shifts separately. Independent signatures were exercised in the dedicated shift tests.
- [Shift controls](evidence/v9-shift-controls-9.24.0.txt) passed seven checks including concurrent payments, duplicate receipt rollback, concurrent signatures, stale findings, deposit correction, workbook scope and upgrade. [Four recovery suites](evidence/v9-recovery-9.24.0.txt) passed 32 checks including repeated upgrades and the intentional bank posting failure. Each restored a stopped database. Counts overlap. [Ten browser workflows](evidence/v9-shift-ui-9.24.0.txt) cover simulated cash handling, recovery and school reporting. The [Android preview](evidence/v9-preview-9.24.0.txt) passed configuration, TypeScript and export.

Production remains on hold. [Remaining requirements](docs/backend/progress.md) include landed cost, supplier credit attribution, actual expense assignment and commission payouts. Hosted staging, SES delivery and biometric restart on physical Android hardware remain unverified.

## Partial reversals, cash custody and blind counts · contract 9.23.0

Apply 051 after 050 with writers paused and a verified stopped backup. Upgrade clients together. The [handoff](docs/backend/handoff.md) covers 214 operations on 196 paths. See [cash custody](docs/administrator.md#cash-custody), the [employee checklist](docs/employee-guide.md) and the [posting matrix](docs/ops/accounting.md).

- A receipt can be reversed in several independently approved parts. Unused value comes first, then original invoice allocations in reference order. The remaining principal limits each new reversal. Credit notes and applications still reverse in full. Merchant fee refunds remain capped across all linked reversals. No external money movement is initiated.
- Signed transfers move cash between open tills at one location. Pending offers reserve funds and block close. Numbered drops move cash into safe custody. A second administrator verifies a deposit before the bank journal is posted. Use the existing bank desk to reconcile the actual statement.
- Cashiers enter physical denominations before close. The original count and each blind recount remain available for administrator review. Closed drawer discrepancies can be filtered. Supervised offline recovery records the actual proposer and requires an independent decision. Legacy totals remain intact without inferred quantities.
- [Main regression](evidence/v9-regression-9.23.0.txt) passed 119 automated tests and 47 browser workflows. The stopped restore matched 211 invoices and 211 receipts at movement 647 with no cash, count, deposit, allocation or reversal differences.
- [Custody tests](evidence/v9-custody-9.23.0.txt) passed seven supplier checks and five cash and upgrade checks in separate databases. They cover competing offers, locked tills, bank deposit matching, duplicate protection, partial principal, exports, legacy reversals and a stopped restore.
- [Cash workflows](evidence/v9-cash-ui-9.23.0.txt) passed four browser scenarios including supervised recovery. [Receipt workflows](evidence/v9-receipts-ui-9.23.0.txt) passed seven and [finance workflows](evidence/v9-finance-ui-9.23.0.txt) passed thirteen. The [Android preview](evidence/v9-preview-9.23.0.txt) passed configuration, TypeScript and export.
- [Order recovery](evidence/v9-order-recovery-9.23.0.txt) passed 40 checks on five databases. [Accounting recovery](evidence/v9-accounting-9.23.0.txt) passed 27 checks. [Customer actions, custody and bank recovery](evidence/v9-bank-changes-9.23.0.txt) passed 26 checks including repeated migrations. These suites overlap. The P0001 entry in the bank suite is a deliberate posting failure to verify rollback and retry.

Production remains on hold. [Open work](docs/backend/progress.md) includes non-refund cash payouts, discrepancy assignment, final shift sign-off, correction of posted deposits and filtered school registers. Hosted staging, SES and physical Android restart remain unverified.

## Split settlements and bank corrections · contract 9.22.0

Apply 050 after 049 with writers paused and a verified backup. The [handoff](docs/backend/handoff.md) covers 208 operations on 190 paths. See the [bank procedure](docs/administrator.md#grouped-deposits-and-payouts) and [posting matrix](docs/ops/accounting.md).

- Match a journal across statements, combine partial amounts and confirm net deposits or withdrawals with charges. Historical claims retain their full amount.
- Independent review can undo a statement match or correct an unused journal’s account and rail. The workbook retains the allocation and approval history. Undo offsets any fee adjustment in the current period and leaves principal unchanged.
- UPI reversal matching requires the original fully allocated payment and its posted reversal. The merchant may retain, partially return or fully return the fee. A group shares one refund ceiling. Evidence is manual. Partial principal reversals remain open.
- [Bank checks](evidence/v9-bank-changes-9.22.0.txt) passed 12 tests and a cold restore. The P0001 entry is the deliberate posting failure used to verify rollback and retry. [Finance browser checks](evidence/v9-finance-ui-9.22.0.txt) passed 13 workflows. [Accounting recovery](evidence/v9-accounting-9.22.0.txt) passed 27 checks and [order recovery](evidence/v9-order-recovery-9.22.0.txt) passed 50, including repeated upgrade tests.
- The [main regression](evidence/v9-regression-9.22.0.txt) passed 119 tests and 46 browser workflows and restored 211 receipts at movement 647. Subsequent grouped and split reversal refinements were covered by targeted bank and recovery checks. The [Android preview](evidence/v9-preview-9.22.0.txt) passed configuration, TypeScript and export.

Production remains on hold. [Remaining requirements](docs/backend/progress.md) include cash controls and expense allocation. Hosted staging, SES, live provider evidence and physical Android testing remain outstanding.

## Bank routing, settlement fees and historical costs · contract 9.21.0

Apply migrations 048 and 049 in order after 047 with writers paused. The [handoff](docs/backend/handoff.md) covers 204 operations on 186 paths. See the [administrator guide](docs/administrator.md#bank-and-upi-reconciliation) and [accounting rules](docs/ops/accounting.md#cost-sources-and-payment-fees).

- Approved bank mappings link a merchant account alias and rail to each journal entry. The migration preserves previous matches. Unmapped entries wait for independent review. Matching enforces account, rail, direction, exact net amount and one use per journal.
- Deposits can include deducted fees and withdrawals can include added fees. A verified fee posts once, with the statement and fee journal linked. The Bank reconciliation worksheet shows net, fee and gross amounts.
- Approved publisher terms support date and quantity ranges, SKU and edition specificity, MRP discounts and fixed unit costs. Purchase basis retains the original quote, inventory standard, edition and applicable terms after rate changes.
- Counter, guest, pickup and offline retail postings preserve sold costs. Approved returns reverse the original allocated amount. New offline grants keep the cost snapshot on the server. Legacy breakdowns require proof and a second administrator when the original journal alone is insufficient.
- The [cost and fee tests](evidence/v9-costing-9.21.0.txt) include a migration with a ₹69 current standard and ₹64 historical unit cost, incoming and outgoing fees, XLSX verification, original refund cost, mixed invoice recovery and a cold restore. The [three recovery suites](evidence/v9-accounting-9.21.0.txt) passed 27 checks including repeated upgrades. The [earlier order suites](evidence/v9-order-recovery-9.21.0.txt) passed 50 checks across six databases with three additional restores. The [finance browser tests](evidence/v9-finance-ui-9.21.0.txt) passed ten scenarios. The [Android preview](evidence/v9-preview-9.21.0.txt) passed configuration, type checking and export.

The [full regression](evidence/v9-regression-9.21.0.txt) passed 119 automated checks and 46 browser workflows. The restored database matched 211 invoices and 211 receipts at movement 647. Bank mappings, fee postings, historical costs and return allocations reconciled with zero discrepancies. The focused suite counts above overlap with the upgrade and recovery coverage.

Production remains on hold. [Remaining work](docs/backend/progress.md) includes split journal matching, correction of approved mappings, fee-bearing settlement reversals, landed-cost allocation, supplier credit attribution, commission payouts and statutory validation. No AWS, physical Android hardware or live payment integrations were used.

## Settlements, period close and school commissions · contract 9.20.0

Apply migration 047 after 046 with writers paused. The [handoff](docs/backend/handoff.md) covers 197 operations on 179 paths. Review the [administrator guide](docs/administrator.md#school-commissions-and-period-close) and [posting matrix](docs/ops/accounting.md) before enabling sales.

- One unmatched statement row can claim 2–100 unused same-direction bank entries with an exact total. The importer cannot verify it. The migration preserves earlier single matches. Linked UPI reversals remain on the single-entry path.
- Another administrator approves an inclusive past IST cutoff against a fresh journal snapshot. A database trigger prevents new postings in closed periods. Approved accrued expense corrections post only the difference in the open period with a link to the original pair.
- Approved agreements cover named events, effective dates, percentages or a fixed amount, caps and SKU exclusions. Counter sales, synced offline sales, separate pickups and guest orders accrue at recognized handover. Approved POS returns reduce percentage accruals. The old implicit guest rate no longer applies. Approve agreements before taking sales.
- The ADMIN financial books support date and location filters, trial balance drill-down, profit and loss, balance sheet, cash flows, cash and bank books, journal sources and matching XLSX export.

The [main regression](evidence/v9-regression-9.20.0.txt) passed 119 automated checks and 46 browser workflows. The restore matched 211 invoices and receipts at movement 647. The [accounting and exchange checks](evidence/v9-accounting-9.20.0.txt) passed 10 accounting and upgrade checks and nine exchange and upgrade checks on separate databases. Both restored successfully. They cover a single ₹75,000 fee across three counters in two events and a ₹95,000 commission on ₹20 lakh sales less ₹1 lakh approved returns at 5%. The [additional browser run](evidence/v9-finance-ui-9.20.0.txt) passed seven workflows. The [earlier order and payment suites](evidence/v9-order-recovery-9.20.0.txt) passed 50 checks with three more restores. Suite counts include repeated upgrade tests. The [Android preview](evidence/v9-preview-9.20.0.txt) passed its configuration, type and export checks.

Production remains on hold. The [remaining requirements](docs/backend/progress.md) include bank account and rail mapping, net payouts with fees, historical costing, actual expense allocation, commission payouts and statutory review. No AWS, live payment rail or physical Android device was used.

## Return windows, exchanges and bank matching · contract 9.19.0

Apply migration 046 after 045 with writers paused. The [handoff](docs/backend/handoff.md) covers 189 operations on 171 paths. Follow the [return policy guide](docs/administrator.md#return-windows) and [statement import guide](docs/administrator.md#bank-and-upi-reconciliation).

- A second administrator reviews customer-specific agreements. A dated policy governs eligible invoice dates. Intake preserves the applicable deadline and any late justification. Existing customers without a configured agreement still require a manual check.
- Approval of a physical exchange posts stock, credit, replacement invoice and allocation together. Unpaid original debt is settled first. Any remaining price difference is due on the replacement or retained as unused credit.
- Staff can import up to 500 [normalized CSV rows](docs/ops/statement-example.csv) per batch. A separate reviewer links existing bank entries without posting duplicate money. Unmatched and ambiguous rows remain visible. A UPI reversal requires the matched receipt and posted compensating journal.
- The [focused suite](evidence/v9-exchange-bank-9.19.0.txt) passed nine checks. Restored records retained the original policy, applied exchange amount, matched UPI reversal and unresolved ambiguity.

The [full regression](evidence/v9-regression-9.19.0.txt) passed 119 automated tests and 46 browser workflows. The main restore matched 211 invoices and receipts at movement 647. The [additional browser run](evidence/v9-finance-ui-9.19.0.txt) passed three new workflows. The [earlier suites](evidence/v9-order-recovery-9.19.0.txt) passed 50 checks on six fresh databases with overlapping upgrade coverage. The [Android preview](evidence/v9-preview-9.19.0.txt) passed configuration, type checking and export.

Production remains on hold. The journal has no bank account or rail mapping, so reviewers must confirm the account, rail and date against merchant evidence. [Remaining requirements](docs/backend/progress.md) include multi-entry bank settlements, accounting period controls, commissions and financial statements. No AWS, live payment rail or physical Android device was used.

## Physical returns, bank refunds and settlement reversals · contract 9.18.0

Apply migration 045 after 044 with writers paused. The [handoff](docs/backend/handoff.md) covers 183 operations on 167 paths. See the [administrator procedure](docs/administrator.md#returns-refunds-and-reversals).

- Shop credit sales support partial returns by title. Approval uses the original net value after prior credits. Damaged copies go to Inspection. The linked note reduces posted debt before leaving any spendable balance. For replacements, allocate that balance to the new invoice and settle the difference.
- Refund approval reserves unused payment or note funds. Completion requires evidence and a unique bank reference. Staff must execute the transfer separately. A cancellation releases an unpaid reservation.
- An independent reviewer can reverse a posted customer receipt, credit note or balance allocation. Compensating entries preserve the original journal. The ERP blocks corrections that would break stock links, spend a balance twice or exceed the debtor limit.

The [full regression](evidence/v9-regression-9.18.0.txt) passed 119 automated tests and 46 browser workflows. The main restore matched 211 invoices and receipts at stock movement 647. The [customer action suite](evidence/v9-customer-actions-9.18.0.txt) passed ten tests and restored a damaged copy, completed refund, outstanding refund authorization and reversed receipt. The [settlement browser run](evidence/v9-actions-ui-9.18.0.txt) passed six workflows. The [earlier order suites](evidence/v9-order-recovery-9.18.0.txt) passed 40 checks across five separate databases with overlapping migration coverage. The [Android preview](evidence/v9-preview-9.18.0.txt) passed configuration, TypeScript and export checks.

Production remains on hold. The [remaining requirements](docs/backend/progress.md) include return-window policy, an integrated exchange screen, physical custody corrections, legacy collections, bank reconciliation and period controls. No AWS services, actual bank transfers or physical Android devices were used.

## Customer receipts, unused funds and credit notes · contract 9.17.0

Apply migration 044 after 043 with writers paused. The [handoff](docs/backend/handoff.md) covers 177 operations across 161 paths. The [staff procedure](docs/administrator.md#customer-receipts-and-credit-notes) covers payment entry, allocations and review.

- A bank receipt can pay several invoices for one debtor. Staff can leave some or all of the receipt unapplied. Another administrator verifies the evidence and amounts before the ledger changes. Verified payments retain their bank reference across both payment screens.
- A commercial credit note adjusts a posted invoice by title. It reduces debt up to the outstanding balance. Excess remains available as customer credit. Applying unused funds later creates no second bank receipt. Physical returns and cash refunds are outside this workflow.
- Posted Excel documents omit internal notes. The administrator workbook includes document history, allocations, credit lines and updated party statements.
- The [customer ledger suite](evidence/v9-receivables-9.17.0.txt) passed seven checks and a recovery drill. The prompt example left ₹6.5 lakh outstanding. Restored test data included ₹2,100 in unused payments, ₹5,020 in unused credit notes and an unposted application. The [staff browser run](evidence/v9-work-ui-9.17.0.txt) passed seven workflows, including three new payment scenarios.

The [full regression](evidence/v9-regression-9.17.0.txt) passed 119 automated checks and 40 browser scenarios. The three new browser scenarios ran separately alongside four prior scenarios. The primary restore matched 211 invoices and receipts at movement 647. The [order suites](evidence/v9-order-recovery-9.17.0.txt) passed 33 checks across four fresh databases, including repeated migration tests. The [Android preview](evidence/v9-preview-9.17.0.txt) passed configuration checks, type checking and offline export.

Production remains on hold. The [remaining requirements](docs/backend/progress.md) include physical customer returns, refund disbursement, reviewed settlement reversals, bank matching and period controls. AWS and physical Android validation remain outstanding.

## Stock allocations, wholesale cartons and credit exceptions · contract 9.16.0

Apply migration 043 after 042 with writers paused. The [handoff](docs/backend/handoff.md) covers 171 operations on 155 paths. Follow [Trade instructions](docs/administrator.md#credit-quotations-and-customer-orders) for the staff workflow.

- Reserve selected loose copies across multiple visits, keeping the full financial commitment against the debtor. Pick lists include only reserved and unshipped copies. Release closes the remaining balance and frees only unused holds.
- Record wholesale carton IDs and per-title quantities. Verify the printed challan against each box. The administrator export includes carton contents and open quantities by title.
- A second administrator can review a request for extra credit. The request records the reason, maximum amount and expiry. The first reservation uses only the excess needed. It leaves the debtor limit unchanged. The administrator register records the decision and the amount applied.
- The [carton suite](evidence/v9-cartons-9.16.0.txt) passed five checks covering stock races, expiry, self-approval, repayment, retry, rollback, split boxes and prior holds. The [browser suite](evidence/v9-work-ui-9.16.0.txt) covered independent approval and physical allocations. The [Android preview](evidence/v9-preview-9.16.0.txt) passed local checks and export.

The [full regression](evidence/v9-regression-9.16.0.txt) passed 119 automated tests and 40 browser workflows. Restoring the stopped test cluster reproduced 211 invoices and receipts at stock movement 647. The [order and recovery suites](evidence/v9-order-recovery-9.16.0.txt) passed 10 work order, 10 supply and 8 fulfilment checks on separate clusters, with overlapping migration coverage. The partial order retained its outstanding hold and unposted invoice after recovery.

Production remains on hold. This release does not validate AWS services or a physical Android device. [Remaining requirements](docs/backend/progress.md) include multi-invoice receipts, unapplied balances, credit notes, returns and other operations.

## Grouped packing and credit deliveries · contract 9.15.0

Apply migration 042 after 041 with writers paused. The [handoff](docs/backend/handoff.md) covers 169 operations on 153 paths and the separate recovery rehearsal.

- [Packing](docs/ops/booklists-and-packing.md#request-a-packing-batch) accepts multiple recipes for one location, subtracts ready bags separately and checks combined requirements against stock and approved work. One approval covers up to 50 additional bags. The slip identifies the recipe for each label.
- [Trade](docs/administrator.md#credit-quotations-and-customer-orders) reserves the full order against the debtor limit and, for shop issues, loose stock. Partial shipments retain quoted prices. Each shipment has its own proof, challan and independently posted invoice. A cancellation closes the undelivered balance. The administrator workbook adds party statements, available credit and backorders.
- The [fulfilment suite](evidence/v9-fulfilment-9.15.0.txt) passed eight checks and a separate recovery drill. Restoring an unfinished routed order retained one unshipped copy, a ₹200 hold and the unconfirmed invoice. The [work order](evidence/v9-work-orders-9.15.0.txt) and [supply](evidence/v9-supply-credit-9.15.0.txt) suites each passed ten checks, including overlapping upgrade coverage. The [browser tests](evidence/v9-work-ui-9.15.0.txt) exercised the grouped slip, labels, reservation, partial delivery and challan. The [Android preview](evidence/v9-preview-9.15.0.txt) passed local configuration, type checking and export.

The [full local regression](evidence/v9-regression-9.15.0.txt) passed 119 automated checks and 39 browser workflows. The stopped-cluster restore matched 211 invoices and receipts at stock movement 647. Focused suites use separate data and overlap with this run.

Production remains on hold. The [remaining work](docs/backend/progress.md) includes partial stock reservations when the order exceeds stock, mixed cartons, independently reviewed credit exceptions, customer credit notes and overpayments. No AWS or physical Android checks ran.

## Packing requests, supplier commitments and quotations · contract 9.14.0

Apply migration 041 after 040 with writers paused. The [handoff](docs/backend/handoff.md) covers the 165 operations across 149 paths and the isolated test commands.

- [Packing requests](docs/ops/booklists-and-packing.md#request-a-packing-batch) calculate the uncovered quantity from the target and ready bags. Independent approval, shared component checks, downloadable slips, label recovery and required sample opening use the existing packing workflow.
- [Supplier amendments](docs/ops/purchasing-and-counts.md#change-an-approved-supplier-order) preserve approval evidence and receipts. Revised quantities and arrival dates update linked requisitions. Whole-order cancellation before receipt and billing removes scheduled supply. The worker recalculates the original shortage.
- [Credit quotations](docs/administrator.md#credit-quotations-and-customer-orders) preserve quoted prices and customer-facing terms. The approved Excel document excludes costs and collection authority. Acceptance records the customer PO. A complete delivery creates an invoice for independent posting. No stock is reserved or debt posted at quotation acceptance.

The [regression and restore](evidence/v9-regression-9.14.0.txt) passed 119 automated tests and 39 browser scenarios, including three new workflows on a separate fresh cluster. The primary restore retained 211 invoices and receipts at movement 647. The [work order suite](evidence/v9-work-orders-9.14.0.txt) and [supply and credit suite](evidence/v9-supply-credit-9.14.0.txt) each passed ten checks with overlapping upgrade coverage. The [Android preview](evidence/v9-preview-9.14.0.txt) passed configuration, type checking and export. No AWS or physical device tests were performed.

Production remains on hold. Each packing request covers one recipe. Supplier amendments retain at least one unit per line unless the entire order is cancelled. Quotations cover full delivery. See the [requirements matrix](docs/backend/progress.md) for remaining work.

## Requisition conversion and credit invoices · contract 9.13.0

Apply migrations 039 and 040 after 038 with writes paused. The [handoff](docs/backend/handoff.md) describes compatibility and permissions. The contract has 151 operations across 137 paths.

- [Restock](docs/ops/purchasing-and-counts.md#requisition-review-and-conversion) supports one pending request per shortage at a time. A second administrator reviews the request. The approver converts a purchase, while source warehouse staff dispatch loose transfers. Recalculation blocks stale conversions. Numbered PDF and Excel slips retain submitted evidence, the latest draft and decision history. The PDF directs readers to Excel for non-ASCII fields.
- [Trade](docs/administrator.md#delivered-credit-sales) supports up to 100 distinct titles on one delivered credit invoice. Ordinary school and wholesale deliveries draw from shop stock. Routed deliveries do not move stock. The debtor filter and workbook cover posted debt, overdue balances, title-level values and verified settlements.

The [main regression](evidence/v9-regression-9.13.0.txt) passed 119 Node tests and 36 browser scenarios. The stopped-cluster restore matched all 211 retail invoices and receipts at movement 647. Retail billing of INR 30,572.50 matched cash and card. Trade debt of INR 175,400 matched the receivables ledger. No requisition link or credit line discrepancies were found. The separate [credit and supply suite](evidence/v9-supply-credit-9.13.0.txt) passed nine checks and the [planning suite](evidence/v9-planning-9.13.0.txt) passed three, with overlapping migration coverage. The [Android preview](evidence/v9-preview-9.13.0.txt) passed configuration, type checks and export.

Production remains on hold. These checks used synthetic data and no physical device or AWS account. The [remaining work](docs/backend/progress.md) includes grouped and packing requisitions, amendments, credit quotations, reservations, partial dispatches, credit notes and accounting controls.

## Catalogue, replenishment and archive comparison · contract 9.12.0

Apply 037 and 038 after 036 before resuming writes. The [API handoff](docs/backend/handoff.md) covers the generated title index, policy history and role grants. The generated contract registers 145 operations on 131 paths.

- Exact codes and local aliases retain priority. Misspelled names can return ranked, labelled suggestions for explicit selection. See the [catalogue measurements](docs/V9_PERFORMANCE_REPORT.md) for the broad and narrow cases.
- The [Restock screen](docs/ops/purchasing-and-counts.md#restock-and-incoming-supply) now exposes incoming purchase and transfer references, remaining quantities, timing, target, minimum, pack size and recent changes. It includes a pupil demand estimate. Only administrators can edit plan settings. The administrator workbook includes **Restock drafts** and **Incoming supply**.
- The [offline archive comparison](docs/ops/archive-comparison.md) uses reviewed alias mappings and reports cash and unverified UPI changes between two complete copies. It blocks totals for unresolved exceptions. Source boundaries and reviewer identities are supplied by the operator and require independent verification. Nothing posts to stock or accounts.

The [main regression](evidence/v9-regression-9.12.0.txt) passed 115 automated tests and 34 browser scenarios. The stopped-cluster restore matched 211 invoices and receipts at movement 647. INR 30,572.50 billed matched INR 29,877.50 cash and INR 695.00 card. A separate [planning, workbook, migration and archive run](evidence/v9-planning-9.12.0.txt) passed seven checks, including an overlapping upgrade check. Archive tests were added to the standard verification command after the main run started. The identity test now reuses the exact login OTP to test replay across clock boundaries. Production authentication behaviour did not change. The [Android preview](evidence/v9-preview-9.12.0.txt) passed configuration, type checks and export.

Local release decision remains HOLD. No hosted or physical device validation was performed. See [the remaining requirements](docs/backend/progress.md) for requisition approval and conversion, trading, accounting, imports and other open work.

## Supplier returns and replacement seals · contract 9.11.0

The warehouse can track each parcel, disposed quantity and remaining copies on a refused claim. The [supplier checks](evidence/v9-supplier-controls-9.11.0.txt) cover separate inspections, duplicate and excess returns, stale actions and payment holds. The browser exercise returned two copies in two parcels and closed the last copy with an independently approved disposal certificate. Disposal records an inventory loss and leaves the supplier payable unchanged.

An independent opening records the replacement seal. Staff must enter its serial separately from the bag ID at dispatch and receipt. A mismatch leaves the bag in transit. Apply migration 036 after 035 with writes paused and update clients together. Review older transfers without a linked sample against original paperwork. The [seal rehearsal](evidence/v9-seal-close-9.11.0.txt) used synthetic bags.

The [regression](evidence/v9-regression-9.11.0.txt) passed 112 Node tests and 31 browser scenarios including held cart and guest recovery. Restore matched 211 invoices and receipts at movement 647. INR 30,572.50 billed matched INR 29,877.50 cash and INR 695.00 card. The purchase ledger matched INR 11,885.00 payable. See [contract checks](evidence/v9-contract-9.11.0.txt), [counter tests](evidence/v9-counter-9.11.0.txt) and [load results](docs/V9_PERFORMANCE_REPORT.md). Keep production on hold pending the release gates, including hosted and physical device validation.

## Split counter payments and counter discounts · contract 9.10.0

Apply migration 035 after 034. The [handoff](docs/backend/handoff.md) lists 143 operations on 130 paths.

- Checkout accepts Cash, Card and Split cash and card with a manual card reference. Card amount cannot exceed the total and change comes only from cash. Receipts store immutable tender rows. Drawer counts, shift reports and refund capacity subtract card; refunds stay cash-only from the drawer. Receipts and PDFs show each tender.
- Administrators set location counter discount rules in Stock control. Percent (basis points up to 5000, zero disables) or fixed paise apply to loose lines above the minimum. A second administrator approves the draft. Quotes store the rule and line net; a changed rule returns QUOTE_CHANGED. Separate pickup releases and refunds use the line net. Reconciliation checks tender_drift, card_receipts and card_journal.
- [Main regression](evidence/v9-regression-9.10.0.txt) passed on a Linux container with Node 24.24.0 and Chromium 156: 83 Node tests and 28 browser workflows, including the new counter discount and split payment screen. The restart and restore kept 211 invoices and 211 receipts, INR 30,572.50 billed, card receipts and journal of INR 695.00 and movement 642. The restore matched all control totals with zero drift.
- [Focused counter checks](evidence/v9-counter-9.10.0.txt) passed 2 tests on a fresh database, including independent rule approval, split and card-only sales, separate pickup split and discounted refund. [Local checks](evidence/v9-local-check-9.10.0.txt), [local HTTPS](evidence/v9-https-9.10.0.txt), [Android preview export](evidence/v9-preview-9.10.0.txt) and the [Linux SQLCipher restart](evidence/v9-cipher-9.10.0.txt) passed for 9.10.0 with simulated biometrics. Hosted services and card terminals were not used. Production stays on HOLD.

## Supplier disposals and independent sample openings · contract 9.9.0

Apply migrations 033 and 034 after 032. The [handoff](docs/backend/handoff.md) lists 140 operations on 128 paths.

- [Disposal certificates](docs/ops/purchasing-and-counts.md) let an administrator write off refused copies that stay with the publisher. The case must be RETURN_DUE. A second administrator reviews the signed certificate within 24 hours. Approval writes off only the disposed quantity at recorded cost. The payable remains unchanged. Returned parcels and disposal certificates stay separate. The administrator screen includes the disposal form and review text.
- [Independent sample openings](docs/ops/booklists-and-packing.md) block every packed batch until a manager or administrator counts one chosen bag line by line and applies a new seal. A failed check stays under investigation and keeps the batch blocked. A dispatch opening is bound to one bag, destination and requester and allows one dispatch within 24 hours. The Stock control screen records checks and recounts; Packing bench shows pending openings and requests dispatch openings. Existing unallocated, unopened warehouse bags receive a PACK opening from migration 034.
- [Main regression](evidence/v9-regression-9.9.0.txt) passed on a Linux container with Node 24.24.0 and Chromium 156: 80 Node tests and 27 browser workflows, including the new independent sample opening screen for a packed batch and a dispatch request. The school bag flow now records an independent opening before the sale. The restart and restore kept 204 invoices and 204 receipts, INR 29,357.50 billed and INR 12,005.00 net purchase payable at movement 627. The restore matched all control totals with zero drift.
- [Focused supplier and sample checks](evidence/v9-supplier-controls-9.9.0.txt) passed 7 tests on a fresh database, including supplier disposal and dispatch sample openings. [Earlier local checks](evidence/v9-local-check-9.9.0.txt) recorded contract drift, TypeScript and 50 unit, release and V9 tests. [Local HTTPS](evidence/v9-https-9.9.0.txt), [Android preview export](evidence/v9-preview-9.9.0.txt) and the [Linux SQLCipher restart](evidence/v9-cipher-9.9.0.txt) passed for 9.9.0 with simulated biometrics. Hosted services were not used. Production stays on HOLD.

## Purchase rates, claim refusals and seal counts · contract 9.8.0

Apply migrations 031 and 032 after 030. See the [handoff](docs/backend/handoff.md) for the 135 operations on 124 paths.

- [Purchasing](docs/ops/purchasing-and-counts.md) supports rate changes on approved unbilled lines, including partially received orders. Independent approval applies the new rate to the whole line. The difference from stored cost posts to PurchaseVariance. Check the valuation policy with accounts before live posting.
- Record accepted credits before submitting a refusal. A second administrator verifies the refusal. The warehouse then confirms the full rejected balance into a fresh inspection. The original payable remains on hold until receipt. Partial deliveries of refused copies and disposal by a publisher need separate handling.
- [Blind seal counts](docs/ops/booklists-and-packing.md) compare two independent observations with a location snapshot. Discrepancies stay visible and never write off stock. In supported staff browsers the camera fills bag, product, delivery and count fields. Manual and keyboard input remain available.
- [Main regression](evidence/v9-regression-9.8.0.txt) passed 107 Node tests and 27 browser workflows. Restart and restore retained 204 invoices, 204 receipts, INR 29,357.50 gross billed, INR 11,585 net purchase payable and movement 565. [Performance results](docs/V9_PERFORMANCE_REPORT.md) cover local synthetic requests.
- [The 100-bag rehearsal and migration](evidence/v9-seal-close-9.8.0.txt) identified exactly one missing seal and one loose Geography copy independently, then cleared both after recount. Historic cost and partial credit survived upgrade. [Separate supplier and custody checks](evidence/v9-supplier-controls-9.8.0.txt) used another fresh database. The suites overlap the main run.
- [Local HTTPS](evidence/v9-https-9.8.0.txt), [Android preview export](evidence/v9-preview-9.8.0.txt) and [Linux SQLCipher restart](evidence/v9-cipher-9.8.0.txt) passed. Browser camera input and biometric responses were simulated. No AWS access, signed handset build or physical device test was used. See [remaining work](docs/backend/progress.md) and the [release hold](docs/V9_PRODUCTION_READINESS.md).

## Supplier adjustments and sealed transfers · contract 9.7.0

Apply migrations 029 and 030 after 028. See the [API handoff](docs/backend/handoff.md) for 128 operations on 118 paths.

- [Accounts](docs/ops/purchasing-and-counts.md) can propose positive negotiated notes on whole returned units. Record the agreed payable reduction and the difference from inventory cost. Whole and split invoice reversals preserve receipt quantities, supplier references and journal history. Requests require independent administrator approval within 24 hours. Payments, linked returns, open corrections and later overlapping bills block reversal.
- [Warehouse staff](docs/ops/booklists-and-packing.md) can transfer sealed bags between locations. Both warehouses see the reference and due date. The receiving operator verifies the intact seal and bag ID. A bag cannot be sold or unpacked in transit. Original event discounts stay local.
- [Focused regression](evidence/v9-procurement-9.7.0.txt) passed 13 tests also covered in the main run. [Two additional custody tests](evidence/v9-custody-9.7.0.txt) passed for concurrent claims, reserved stock, unmatched bills and stale approvals.
- [Full regression](evidence/v9-regression-9.7.0.txt) passed 104 Node tests and 23 browser workflows. The stopped-cluster restore matched 204 invoices, 204 receipts, INR 29,357.50 billed and INR 11,364.00 net purchase payable at movement 534. Search and checkout returned zero errors in the [load run](docs/V9_PERFORMANCE_REPORT.md).
- [Local HTTPS](evidence/v9-https-9.7.0.txt), [Android preview](evidence/v9-preview-9.7.0.txt) and [Linux SQLCipher](evidence/v9-cipher-9.7.0.txt) passed. The restart harness simulates biometrics. AWS, external email, physical devices and production data remain outside this run.
- [Remaining work](docs/backend/progress.md) includes supplier rejection and zero settlements, changes to agreed rates, independent physical seal counts, sample openings, camera capture and broader reporting. [Release remains on hold](docs/V9_PRODUCTION_READINESS.md).

## Supplier bills, credits, booklists and packing · contract 9.6.0

Apply migrations 026–028 in order. The [handoff](docs/backend/handoff.md) covers 121 operations on 112 paths.

- [Purchasing](docs/ops/purchasing-and-counts.md) supports several invoices against one order. Each bill matches cumulative deliveries independently. Partial credit notes cover whole units at recorded cost. Uncredited returns hold settlement. [Procurement tests](evidence/v9-procurement-9.6.0.txt) cover allocation, duplicate references and controls. Split reversals, rate changes and negotiated claim amounts remain open.
- [Booklists and packing](docs/ops/booklists-and-packing.md) covers manual editing, spreadsheet paste, independent publication, guest choices, shared stock, batch labels, lookup, unpacking and repacking. [Focused tests](evidence/v9-packing-9.6.0.txt) and a [QR decode](evidence/v9-qr-9.6.0.txt) passed. Physical printing, camera scanning, sealed transfers and counts by seal still need work.
- [Local regression](evidence/v9-regression-9.6.0.txt) passed 102 Node tests and 21 browser workflows. After restart and restore, 204 invoices and 204 receipts matched at watermark 473 with INR 29,357.50 billed. All reconciliation checks passed.
- [Local TLS authentication](evidence/v9-https-9.6.0.txt) passed after waiting for Caddy to accept HTTPS connections. [Android preview export](evidence/v9-preview-9.6.0.txt) and [Linux SQLCipher restart](evidence/v9-cipher-9.6.0.txt) passed with simulated biometric responses for restart. AWS and physical device validation remain outstanding. See the [remaining requirements](docs/backend/progress.md).

## Purchasing, inventory and supplier accounts · contract 9.5.0

The [handoff](docs/backend/handoff.md) covers 113 operations on 106 paths. Apply migrations 021–025 in order. See the [operating guide](docs/ops/purchasing-and-counts.md), [remaining work](docs/backend/progress.md) and [release decision](docs/V9_PRODUCTION_READINESS.md).

- One approved purchase can carry up to 100 distinct SKUs from one publisher to one location. Receive any subset in installments. The order stays blocked for payment until every billed line agrees with the approved terms and delivered units. A corrected invoice requires separate review. Warehouse PDFs and spreadsheets omit financial terms.
- Stock history compares balances with the movement ledger. Adjustment requires two consistent counts and independent administrator review. Moved stock, disagreement or reserved copies prevent an unsupported loss. Inspection, write-off, dispatch and supplier credit have separate records.
- Administrators can record completed bank transactions, apply publisher advances and check balances. A pending publisher return pauses settlement. Credits and payments are serialized by publisher and independently reviewed. No funds or supplier documents are sent.
- [Focused tests](evidence/v9-procurement-9.5.0.txt) cover rollback, stale versions, independent approval, withheld costs, concurrency, payment holds, duplicate posting and upgrades. [Local HTTPS](evidence/v9-https-9.5.0.txt) and [Android preview compilation](evidence/v9-preview-9.5.0.txt) used disconnected test containers.

The [full regression](evidence/v9-regression-9.5.0.txt) passed 99 automated Node tests and 19 Chromium workflows. The focused tests overlap that count. Restore matched 204 invoices and receipts, INR 29,357.50 gross, INR 405,800 inventory and INR 55 unused publisher advances at movement 394. Purchase, stock, variance, inspection, supplier, offline and cash discrepancies were zero. The restore used a stopped synthetic cluster.

Local scope remains limited to one full invoice per order, full-value supplier credits, recorded product costs and manually verified bank evidence. Partial credits, invoice splits, publisher claim rejection, automated statement matching and production acceptance remain open. AWS, real suppliers, bank systems and physical Android hardware were outside this run.

## Local workflows · contract 9.4.0

The [API handoff](docs/backend/handoff.md) covers 99 operations on 94 paths and migrations 017–020. [Staff procedures](docs/employee-guide.md) cover the new screens.

- A02 and A03 support location-specific search names and ISBN lookup, paged checkout search, immutable CSV revisions, stale-edit recovery and independent publication. Publishing creates catalogue titles without adding stock.
- A07 saves draft carts against the open shift and device. Holding invalidates previous quotes. Resume requires a fresh quote and new tender. Checkout and cancellation stop obsolete submissions. Resolve remaining drafts before closing.
- A08 and A16 support seven-day event replay. Unknown or expired cursors trigger a snapshot. The mobile counter retains unsent receipts and recomputes availability from the authenticated allocation. Guest actions pause on a failed status check until the order refreshes. Seven days and a maximum of 20 outstanding drafts per shift are implementation defaults for review.
- V11 covers two Chromium tabs, an administrator export and subsequent cashier denial. Files saved to user-controlled storage require operational controls.
- [V12 results](docs/V9_PERFORMANCE_REPORT.md) cover four local load stages with concurrent administrator reports, up to 100 cashier sessions and 100 guests, followed by database restart.

The [main rehearsal](evidence/v9-regression-9.4.0.txt) passed 92 Node tests and 15 Chromium workflows. The stopped database restore matched 204 invoices and receipts, INR 29,357.50 gross and INR 1,550 pickup refunds at watermark 359. Cash, inventory and offline differences were zero. [Local TLS authentication](evidence/v9-https-9.4.0.txt), [Android preview export](evidence/v9-preview-9.4.0.txt) and [Linux SQLCipher restart](evidence/v9-cipher-9.4.0.txt) passed separately. The native run verifies encrypted cursor persistence and repeats two restart cases counted in the main run. Biometric success and failure are simulated.

The [remaining work matrix](docs/backend/progress.md) still includes multi-line purchasing, variance resolution, curriculum editing, multi-child guest orders, expanded financial controls and approved migration data. Live UPI, OCR and assistant features remain disabled. No physical device, AWS account, live mail or production data was used.

## Android, invitation and staging validation · contract 9.3.0

The ERP API and migrations remain at 9.3.0 and 016. This pass added restart tests, disabled Android app backup, checked the generated preview manifest and replaced the invitation CLI's Unix-only input path with a temporary private file. The hosted health command now checks staff and guest HTTPS responses and signed-out API routes. The automated workflow includes these new tests. Hosted CI itself has not run here.

- Expo's bundled SQLCipher 4.7.0 ran natively on Linux. Independent processes exercised schema upgrade, unreadable data with the wrong key, abrupt exits before and after commit, queue restoration and one durable receipt. The harness calls Expo's prefixed C functions. It uses a test double for biometric authentication. Android preview configuration, TypeScript and Hermes export passed. No signed handset installation was performed.
- The installed AWS CLI submitted synthetic SES messages to a loopback-only endpoint. Acceptance, rejection without an automatic retry and private input cleanup passed. No real email left the test environment.
- The local staging rehearsal ran both Next.js sites behind Caddy over HTTPS and connected the API to PostgreSQL over TLS. It used generated certificates and a simulated invitation. The isolated build reused the existing test dependency image. External DNS, certificate issuance, a managed database and real SES delivery remain unverified.
- The main regression passed 90 Node tests and 14 Chromium workflows. The additional native database case, CLI transport case and hosted-mode sign-in case passed separately. The native run repeats two restart tests already counted in the 90. The stopped-cluster restore matched 204 invoices and receipts and INR 29,357.50 gross at watermark 359. Stock, drawer and offline differences were zero.

Production remains on HOLD. The next external gates require a dedicated Android handset and signed upgrade pair, a controlled staging mailbox and an approved hosted target.

[Validation instructions](docs/ops/staging-and-android-tests.md) · [Native database](evidence/v9-cipher-validation.txt) · [Android preview](evidence/v9-preview-validation.txt) · [SES transport](evidence/v9-ses-validation.txt) · [Local HTTPS](evidence/v9-https-validation.txt) · [Full regression](evidence/v9-full-validation.txt)

## Earlier 9.3.0 checkpoint

Migration 016 adds immutable recovery proposals, decisions and invitation delivery events. Biometric restart is opt-in per allocation. It restores only the assigned offline counter and checks the saved receipt sequence and clock. Privileged administrators can refresh MFA within their session. A separate administrator must approve recovery. Stock stays quarantined on a mismatch, incomplete evidence or decline. Approval reconciles missing receipts, stock and the drawer without enabling the account.

The main synthetic run passed 88 Node tests and 14 Chromium workflows. Its stopped-cluster restore matched 204 invoices and receipts, INR 29,357.50 gross and watermark 359. A separate hosted-mode TLS database test and one additional Chromium recovery workflow passed. The recovery API fixture reconciled five receipts totalling INR 3,150, including a recovered unsynced bag sale. The final targeted rerun covered 11 unit and 10 identity and recovery cases already represented in the main count. Android TypeScript and the Hermes development export passed.

Remaining evidence includes native biometric and SQLCipher restart, crash and upgrade tests on an assigned handset, a controlled real mailbox with delivery and bounce verification, staging ingress and managed database validation, signed releases and pilot acceptance. No production data, deployment or external messages were involved.

[Full run](evidence/v9-regression-9.3.0.txt) · [Cold restart checks](evidence/v9-cold-9.3.0.txt) · [Hosted-mode test](evidence/v9-hosted-9.3.0.txt) · [Supervisor UI](evidence/v9-recovery-ui-9.3.0.txt) · [Android export](evidence/v9-mobile-9.3.0.txt) · [Operating procedures](docs/ops/recovery-and-access.md)

## Historical checkpoint 9.2.0

Migrations 014 and 015 support mixed offline baskets, sealed bag allocations and later-shift refunds. The allocation retains the existing two-hour lease and 100-copy ceiling, with up to ten sealed bags. Prices and approved discount rules are frozen when issuing the allocation. Breaking a bag retires its ID and leaves the other copies reserved for that device. The phone stores pending sales and confirmed receipt history in SQLCipher. Provisional numbers are grant-scoped. The original cashier may request independently approved refunds from a funded later shift at the same location for unissued pickups and delivered goods. Closed drawer counts remain unchanged.

The disposable regression passed 85 Node tests and 14 Chromium workflows. A stopped-cluster restore matched all 204 invoices and receipts, INR 29,357.50 gross billed and received, INR 1,550 pickup refunds and watermark 359. Cash, inventory, pickup and offline differences were zero. The separate identity test reconciled four sales for INR 2,650 and kept one revoked device allocation under quarantine as intended. The Android development bundle exported. A focused rerun after correcting the dashboard shortage query verified both refund paths against the dashboard, inspection stock, Excel workbook and drawer balances. Its two cases overlap the main suite.

Remaining limits include hosted sign-in and invitation delivery evidence, a signed phone installation, native SQLCipher upgrade and crash testing, disconnected cold sign-in, supervised resolution of quarantine, and live release gates. A different cashier cannot refund the original sale. Real-money settlements, physical inventory and production recovery remain unverified.

[Full regression](evidence/v9-regression-9.2.0.txt) · [Drawer recheck](evidence/v9-drawers-9.2.0.txt) · [Android export](evidence/v9-mobile-9.2.0.txt) · [Migration and API notes](docs/backend/handoff.md)

## Historical checkpoint 9.1.1

The API now has 86 operations on 83 paths. Apply migrations 011 through 013 together after 010. Concurrent staff invitations for the same mailbox are rejected. Offline reconnect restores shift details. A pending return keeps its retry key and stops new offline sales until the server confirms the outcome. Count remaining copies even when the device sold the last copy.

For paid pickup cancellations the original cashier requests a review. An administrator can decline or approve the outstanding balance. While review or payment is pending, collection and shift close are blocked. The original cashier confirms the physical count and posts the approved refund once in the same shift. Released copies can fulfil the next waiting order. Receipts and finance exports retain the transaction history.

The isolated run passed 83 Node tests and 14 Chromium workflows. The restart and retry test passed. The stopped synthetic database restored with 202 receipts for 202 invoices at watermark 352. Billed and cash controls matched at INR 29,157.50, with INR 1,450 in pickup refunds and no reconciliation differences. The issuePickup error in the log is an intentional rollback test. Android TypeScript and the development Hermes export passed.

Outstanding work includes hosted invitation delivery, multi-product and bag allocations, receipt ranges, quarantined device recovery, cross-shift refunds, signed builds and physical device tests with SQLCipher. No live data, deployment or release approval was involved.

[Regression and restore](evidence/v9-regression-9.1.1.txt) · [Android export](evidence/v9-mobile-9.1.1.txt) · [API handoff](docs/backend/handoff.md)

## Historical checkpoint 9.0.0

- The API contract was 9.0.0 with 83 operations. Migration 010 adds staff invitations, TOTP identity, device pairing and leased offline cash. Migrations 001 to 010 remain unchanged.
- Staff access now supports invitation-only activation with hashed single-use links, time-based codes with replay rejection, encrypted authenticator seeds, one-device CASHIER pairing, revocation with session removal and offline grant quarantine, and fresh sign-in within five minutes for ADMIN changes. The mobile counter can reserve offline stock, keep a provisional offline receipt in SQLCipher before display, sync with replay protection and return unused copies.
- Added hosted PostgreSQL settings, TLS, distinct browser hosts, secure cookies, worker recovery, Caddy, scheduled reconciliation, resource limits and a staging release path. Kept local Compose and optional ECS configuration.
- Added encrypted backup and recovery tooling, private assistant adapter tests, cost and scaling guidance. External systems remain uncommissioned.
- Final local checks on 23 December 2026: contract drift check and TypeScript passed. 48 unit, verifier and V9 checks passed, including the offline ledger helpers. Five identity and offline API tests passed on a fresh database and reconciled one ₹200 sale with zero drift. The full regression passed 56 Node tests and 13 Chromium workflows, including invitation, activation, sign-in and revocation. Mobile TypeScript and the Android Hermes export passed. The final reconciliation matched 197 invoices and receipts, ₹27,507.50 billed and cash, with zero stock, journal, pickup or allocation discrepancies at watermark 324.
- Three synthetic load runs each produced 179 invoices, 179 receipts and matching cash and stock. Read [performance evidence](docs/V9_PERFORMANCE_REPORT.md) for test limitations and restart proof.
- The first Docker build spanned source changes and failed during report startup. A clean rebuild passed the sale retry, restart and isolated logical restore. See [both attempts](evidence/v9-docker.txt).
- No live changes. Production stays on HOLD. Continue with hosted credentials, approved invitation delivery through SES, signed builds, protected staging and outstanding V8 business acceptance tests. Offline leases cover one SKU only and no physical phone evidence exists.

### Historical local verification

Contract 9.0.0 transcripts: [unit checks](evidence/v9-unit-9.0.0.txt) record 48 passing checks for release, unit, offline ledger and V9 rules. [Identity and offline API tests](evidence/v9-identity.txt) record 5 passing checks with a clean reconciliation of one ₹200 offline sale. [Full regression](evidence/v9-regression-9.0.0.txt) records 31 release and unit checks, 12 core API tests, 8 warehouse and upgrade tests, 5 pickup tests and 13 Chromium workflows passing with no skipped tests. [Mobile bundle](evidence/v9-mobile-9.0.0.txt) records TypeScript success and the Android Hermes development export. Earlier V8 evidence files remain in evidence/.

The full test database reconciled 197 invoices and receipts, ₹27,507.50 billed and cash, watermark 324 with ok true. Restoring a stopped synthetic cluster took 1,172 ms before control comparison completed. No transactions were in flight. The separate ₹100 sale survived restart and repeat migrations.

The Linux runner used Node 24.24.0 with the current API, worker, scripts and tests in a container with no network. Commands were node scripts/generate.mjs --check, tsc, node --test scripts/release.test.mjs tests/unit.mjs scripts/v9.test.mjs, APP_ENV=test bash scripts/identity-test.sh, bash ops verify --env test, and the mobile tsc plus expo export in the mobile image. ops verify now sets a fresh test MFA key for the API and runs the invitation browser test. No hosted service, real mailbox, phone or public certificate was used.

The original SHA256SUMS refers to the supplied archive. V9-SHA256SUMS identifies the unsigned working snapshot excluding transient local files. This is not a signed candidate.
