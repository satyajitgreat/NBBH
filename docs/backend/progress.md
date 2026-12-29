## Current checkpoint · 9.38.0

Use the [current handoff](handoff.md) through migration 126, including saved school quotations and historical sealed-bin handover evidence. Check [service controls](../ops/service-9.37.md), [cutover requirements](../ops/cutover-9.38.md) and [release status](../ops/release-status.md). Production stays on hold.

The [verification record](../../evidence/v9-verification-9.38.0.txt) describes the build tested at that time. Earlier checkpoints, the acceptance matrix and regression deck below retain their original scope. Recheck open items against the current build before planning work.

## Prior checkpoint · 9.36.0

The [handoff](handoff.md) covers migrations through 068, current contracts and recovery considerations. [Validation records](../../NBBH-Progress-V9.md) separate local evidence from external gates.

The merged school workflow includes [carton receiving](../ops/carton-sorting.md), [school handover](../ops/school-fulfilment.md), [live workflow](../ops/live-workflow.md), delivery exceptions, return inspection and publisher replacements. Validate physical handover, printer and camera behaviour on operational equipment before release.

## Previous checkpoint · 9.13.0

See the [handoff](handoff.md) for migrations 039 and 040 and the [current validation record](../../NBBH-Progress-V9.md). The restock workflow supports independently reviewed supplier purchases and loose warehouse transfers. Trade now records multi-title delivered invoices for schools, booksellers and direct publisher shipments.

## Previous checkpoint · 9.12.0

The [handoff](handoff.md) covers search ranking and supply planning migrations. See [the progress record](../../NBBH-Progress-V9.md) for the latest tests.

## Previous checkpoint · 9.11.0

See the [handoff](handoff.md) for migration 036 and the versioned transfer contract. The warehouse enters the tamper seal and bag identifiers separately. The shipment and receipt each preserve a check against the independent dispatch opening. The rejected-claim screen lists parcel quantities and the remaining payment hold. Certificates are visible to administrators. See the [current validation record](../../NBBH-Progress-V9.md).

## Previous checkpoint · 9.10.0

See [handoff](handoff.md) for the API, replay rules and migration 035. This pass adds split counter tenders with manual card references and independent location counter discount rules for loose lines. Checkout accepts cash, card or one of each, stores immutable tender rows, excludes card from drawer cash and keeps refunds cash-only. Counter discount rules need two administrator decisions and freeze into each quote. Contract drift, TypeScript and 34 unit and release tests passed. The [Linux regression](../../evidence/v9-regression-9.10.0.txt) passed 83 Node tests and 28 browser workflows, then the restart and restore drill kept 211 invoices and receipts, INR 30,572.50 billed and card receipts and journal of INR 695.00 at movement 642 with zero drift. The [focused counter checks](../../evidence/v9-counter-9.10.0.txt) passed 2 tests on a fresh database. [Local checks](../../evidence/v9-local-check-9.10.0.txt), [local HTTPS](../../evidence/v9-https-9.10.0.txt), [Android preview export](../../evidence/v9-preview-9.10.0.txt) and the [Linux SQLCipher restart](../../evidence/v9-cipher-9.10.0.txt) passed for this checkpoint with simulated biometrics. Hosted gates were not rerun. [The current progress record](../../NBBH-Progress-V9.md) supersedes prior validation counts. The matrix below separates local coverage from remaining requirements. The physical Android, real card terminal and AWS gates were outside this pass.

## Historical checkpoint · 9.9.0

See [handoff](handoff.md) for the API, replay rules and migrations 033–034. This pass adds verified supplier disposal certificates and independent sample openings with a browser screen in Stock control. Contract drift, TypeScript and 50 unit, release and V9 tests passed. The [Linux regression](../../evidence/v9-regression-9.9.0.txt) passed 80 Node tests and 27 browser workflows, then the sale restart and restore drill kept all controls at movement 627 with zero drift. The [focused supplier controls](../../evidence/v9-supplier-controls-9.9.0.txt) passed 7 tests on a fresh database. [Local HTTPS](../../evidence/v9-https-9.9.0.txt), [Android preview export](../../evidence/v9-preview-9.9.0.txt) and the [Linux SQLCipher restart](../../evidence/v9-cipher-9.9.0.txt) passed for this checkpoint with simulated biometrics. Hosted gates were not rerun. [The current progress record](../../NBBH-Progress-V9.md) supersedes prior validation counts. The matrix below separates local coverage from remaining requirements. The physical Android and AWS gates were outside this pass.

## Historical checkpoint · 9.8.0

See [handoff](handoff.md) for the API, replay rules and migrations 031–032. [The current progress record](../../NBBH-Progress-V9.md) supersedes prior validation counts. The matrix below separates local coverage from remaining requirements. The physical Android and AWS gates were outside this pass.

## Android, invitation and staging validation · contract 9.3.0

The ERP API and migrations remain at 9.3.0 and 016. This pass added restart tests, disabled Android app backup, checked the generated preview manifest and replaced the invitation CLI's Unix-only input path with a temporary private file. The hosted health command now checks staff and guest HTTPS responses and signed-out API routes. The automated workflow includes these new tests. Hosted CI itself has not run here.

- Expo's bundled SQLCipher 4.7.0 ran natively on Linux. Independent processes exercised schema upgrade, unreadable data with the wrong key, abrupt exits before and after commit, queue restoration and one durable receipt. The harness calls Expo's prefixed C functions. It uses a test double for biometric authentication. Android preview configuration, TypeScript and Hermes export passed. No signed handset installation was performed.
- The installed AWS CLI submitted synthetic SES messages to a loopback-only endpoint. Acceptance, rejection without an automatic retry and private input cleanup passed. No real email left the test environment.
- The local staging rehearsal ran both Next.js sites behind Caddy over HTTPS and connected the API to PostgreSQL over TLS. It used generated certificates and a simulated invitation. The isolated build reused the existing test dependency image. External DNS, certificate issuance, a managed database and real SES delivery remain unverified.
- The main regression passed 90 Node tests and 14 Chromium workflows. The additional native database case, CLI transport case and hosted-mode sign-in case passed separately. The native run repeats two restart tests already counted in the 90. The stopped-cluster restore matched 204 invoices and receipts and INR 29,357.50 gross at watermark 359. Stock, drawer and offline differences were zero.

Production remains on HOLD. The next external gates require a dedicated Android handset and signed upgrade pair, a controlled staging mailbox and an approved hosted target.

[Verification records](../../NBBH-Progress-V9.md)

## Earlier 9.3.0 checkpoint

Migration 016 adds immutable recovery proposals, decisions and invitation delivery events. Biometric restart is opt-in per allocation. It restores only the assigned offline counter and checks the saved receipt sequence and clock. Privileged administrators can refresh MFA within their session. A separate administrator must approve recovery. Stock stays quarantined on a mismatch, incomplete evidence or decline. Approval reconciles missing receipts, stock and the drawer without enabling the account.

The main synthetic run passed 88 Node tests and 14 Chromium workflows. Its stopped-cluster restore matched 204 invoices and receipts, INR 29,357.50 gross and watermark 359. A separate hosted-mode TLS database test and one additional Chromium recovery workflow passed. The recovery API fixture reconciled five receipts totalling INR 3,150, including a recovered unsynced bag sale. The final targeted rerun covered 11 unit and 10 identity and recovery cases already represented in the main count. Android TypeScript and the Hermes development export passed.

Remaining evidence includes native biometric and SQLCipher restart, crash and upgrade tests on an assigned handset, a controlled real mailbox with delivery and bounce verification, staging ingress and managed database validation, signed releases and pilot acceptance. No production data, deployment or external messages were involved.

See [verification evidence](../../NBBH-Progress-V9.md).

## Historical checkpoint 9.2.0

Migrations 014 and 015 support mixed offline baskets, sealed bag allocations and later-shift refunds. The allocation retains the existing two-hour lease and 100-copy ceiling, with up to ten sealed bags. Prices and approved discount rules are frozen when issuing the allocation. Breaking a bag retires its ID and leaves the other copies reserved for that device. The phone stores pending sales and confirmed receipt history in SQLCipher. Provisional numbers are grant-scoped. The original cashier may request independently approved refunds from a funded later shift at the same location for unissued pickups and delivered goods. Closed drawer counts remain unchanged.

The disposable regression passed 85 Node tests and 14 Chromium workflows. A stopped-cluster restore matched all 204 invoices and receipts, INR 29,357.50 gross billed and received, INR 1,550 pickup refunds and watermark 359. Cash, inventory, pickup and offline differences were zero. The separate identity test reconciled four sales for INR 2,650 and kept one revoked device allocation under quarantine as intended. The Android development bundle exported. A focused rerun after correcting the dashboard shortage query verified both refund paths against the dashboard, inspection stock, Excel workbook and drawer balances. Its two cases overlap the main suite.

Remaining limits include hosted sign-in and invitation delivery evidence, a signed phone installation, native SQLCipher upgrade and crash testing, disconnected cold sign-in, supervised resolution of quarantine, and live release gates. A different cashier cannot refund the original sale. Real-money settlements, physical inventory and production recovery remain unverified.

See [migration and API notes](handoff.md) and [verification](../../NBBH-Progress-V9.md).

## Historical checkpoint 9.1.1

The API now has 86 operations on 83 paths. Apply migrations 011 through 013 together after 010. Concurrent staff invitations for the same mailbox are rejected. Offline reconnect restores shift details. A pending return keeps its retry key and stops new offline sales until the server confirms the outcome. Count remaining copies even when the device sold the last copy.

For paid pickup cancellations the original cashier requests a review. An administrator can decline or approve the outstanding balance. While review or payment is pending, collection and shift close are blocked. The original cashier confirms the physical count and posts the approved refund once in the same shift. Released copies can fulfil the next waiting order. Receipts and finance exports retain the transaction history.

The isolated run passed 83 Node tests and 14 Chromium workflows. The restart and retry test passed. The stopped synthetic database restored with 202 receipts for 202 invoices at watermark 352. Billed and cash controls matched at INR 29,157.50, with INR 1,450 in pickup refunds and no reconciliation differences. The issuePickup error in the log is an intentional rollback test. Android TypeScript and the development Hermes export passed.

Outstanding work includes hosted invitation delivery, multi-product and bag allocations, receipt ranges, quarantined device recovery, cross-shift refunds, signed builds and physical device tests with SQLCipher. No live data, deployment or release approval was involved.

See [regression evidence](../../evidence/v9-regression-9.1.1.txt) and [migration notes](handoff.md).

## Historical contract 9.0.0 · staff invitations, MFA, pairing and offline grants — 23 December 2026

Migration 010 adds staff_invites, staff_identity, staff_sessions, auth_limits, offline_grants and offline_sales. The API now provides invitation-only staff access, time-based one-time codes, encrypted authenticator seeds, one-device CASHIER pairing, session revocation with grant quarantine, and single-SKU leased offline cash with replay-safe sync and return. The staff website has Staff access and the activation screen. The mobile counter has the offline allocation, provisional receipt, sync and return screen on the SQLCipher ledger. Contract revision is 9.0.0 with 83 operations; migrations 001 to 009 are unchanged. The API, migration runner and release command still refuse production.

Evidence: tests/identity-offline.mjs (5 API cases), tests/identity-ui.mjs (one Chromium invitation, activation, sign-in and revocation case), tests/unit.mjs offline ledger checks and the mobile TypeScript plus Android Hermes export. See evidence/v9-identity.txt, evidence/v9-unit-9.0.0.txt, evidence/v9-regression-9.0.0.txt and evidence/v9-mobile-9.0.0.txt. Remaining: real invitation delivery and bounce handling with an approved mailbox, a multi-SKU and bag leases, device-range receipt blocks, revocation review actions for quarantined grants, physical phone and SQLCipher upgrade evidence. Production stays on HOLD.

## V9 continuation · 23 December 2026

The inherited G0–G6 matrix below remains the business backlog. For new hosting changes, verification and open gates see [V9 progress](../../NBBH-Progress-V9.md). The current default deployment design targets Mumbai Lightsail with an external encrypted managed database. Existing ECS assets remain optional. No live release has been authorized.

# Implementation record • 23 December 2026

**BLOCKED for release.** Applicable work remains in every gate. No existing repository, application source, legacy ledger, remote, target credentials or approved production settings were present. No records have been moved. Legacy write surface, attribution, deletion, exports, reclassification, payment flags and upsert controls remain unverified. All experiments used generated test data.

## Acceptance matrix

The complete V8 register governs outstanding work. A passed subcase never closes the row. Tests reside in tests/erp.mjs, tests/pickup.mjs, tests/counter.mjs, tests/counter-ui.mjs, tests/unit.mjs, tests/load.mjs, apps/admin/e2e.mjs, apps/admin/school.mjs, tests/trade-ui.mjs and scripts/release.test.mjs. See evidence for output and docs/frontend for interaction coverage.

| Gate and group | Completed local scope | Pending, failed or blocked |
|---|---|---|
| G0 · shared | Greenfield TS, PostgreSQL migrations, OpenAPI 9.36.0, test mock, POST examples, generated requests, operation and screen CSVs, synthetic identity | Complete example coverage and review historical extension fields, schema compatibility and stakeholder review. No original data to dry-run |
| G1 · A01 | Role checks, passwords, sessions, location and shift enforcement, revocation check, blind close, invitation-only activation with hashed single-use links, TOTP MFA, CASHIER device pairing and revocation with session removal | Real mailbox delivery and bounce tests, production roles, full business date policies |
| G1 · A07 | J01 cash, card and split tenders with manual reference, receipt after dropped response and reload, API restart, injected rollback, V01, PDF | Tax, statutory numbering, custody confirmation, card terminal settlement and real payment rails need review |
| G2 · A02 | 5,000 seeded titles, 105 publishers, SKU, barcode, ISBN, location-specific local names and title search, pagination, ranked name suggestions | Edition histories, party inactivation policy and pricing changes. Administration now supports independently reviewed customer and supplier edits |
| G2 · A04 | Multi-line purchasing and partial delivery, PDF and Excel, independent invoice correction, movement drill-down, transfers, blind counts and variance decisions, damage inspection, publisher dispatch, split supplier invoices, independently reviewed whole and split reversals, partial and negotiated credits, reviewed rate changes, refused claims, partial receipts, physical reinspection and independently reviewed supplier disposal certificates, quantity and arrival amendments, full pre-receipt cancellation, selected unreceived line cancellation and approved edition and volume terms | Verified opening balances |
| G2 · A06 | Versioned school booklists, independent edition review, spreadsheet intake, language and section choices, shared-stock planning, bulk QR labels, unpacking, repacking, sealed inter-location transfers, blind physical seal counts, independent sample openings that gate packed batches and dispatch, physical seal ID verification at both handoffs and supported browser QR input | Print and real camera acceptance |
| G2 · A07 | Cash POS, bag and loose quantities, pricing, server quote, receipt and change, V05 sealed-set discount, split cash and card tenders, independently approved counter discounts on loose lines, V04 separate handover, partial POS pickup, loose prepaid backorders and overdue review, held carts and fresh quotes on resume | Native mobile camera capture, card terminal integration and hosted payment reconciliation |
| G3 · A16 | Family order switching, public event link, catalogue, exclusion, consent, track, digest recovery, revision comparison, fresh consent and withdrawal | Publication controls, assisted lost-proof process and service desk. Combined quotes support up to five children |
| G3 · A17 | Scoped polling, competing claims, timed release and atomic stock holds, removal proposals, event pause | Assignment escalation, resumable stream, cap by event |
| G3 · A18 | Owner-only guest PDF after first release, CASH_DUE, assigned cashier, packing checks, proof, partial release, fresh proof, single invoice | Sealed sets and reviewed refunds of unreleased cash advances implemented. Provider callbacks, late payments, mixed sealed and loose guest allocations and post-handover returns remain |
| G4 · A08 | Scoped replay, seven-day cursor reset, SQLCipher ledger, multi-product and bag allocations, queued cash, returns, supervised lost-device review, failed-sync inbox and sign-off guard | Physical restart and signed upgrade, field reconciliation, evidence retention and alert policy |
| G4 · A09 | Multi-line delivered invoices, independent ADMIN confirmation, shared credit limit, bank allocation, debtor filter, ageing, verified payment workbook, reviewed quotes, customer PO acceptance and reservations, partial shipments, pick lists, challans, released backorders, internal party statements, staged stock allocation, wholesale carton manifests and independently approved expiring exceptions, multi-invoice bank receipts, unused balances, customer credit notes, physical returns, damaged quarantine, bank payout recording and reviewed settlement reversals, dated return agreements and integrated credit-sale exchanges | Customer statement delivery, automatic bank transfers, legacy collections missing original journals and physical return corrections |
| G4 · A10 | Publisher-direct shipment, routed warehouse and shop stock, partial fulfilment, collections, custody, remittance, instrument rejection, reviewed partial or full reversals, reviewed route agreements, expiry and suspension, multi-publisher allocation, selective reversals, custody ageing, disputes, reviewed historical supplier mappings, representative appointments and withdrawals, agreement document matching, V09 | Live method confirmation, real identity and issuer verification, original record retention and historical invoice review |
| G4 · A11 | Balanced debit and credit pairs, advances, COGS, cross-shift POS returns, publisher advances, customer funds and allowances, allocations, manual payment evidence and independent approval, single and grouped bank matching, linked UPI reversals, irreversible IST close, reviewed accrued expense corrections, account and rail assignment and exact net settlements with charges, split journal allocations, reviewed route and statement corrections, fee-bearing UPI reversals, partial principal reversal and invoice restoration, commission voucher approval, cancellation, bank proof, partial recoveries, reviewed voids and replacement postings for payouts and recovery receipts | Other correction types and external provider verification |
| G4 · A12 | ADMIN report, XLSX, school week, Sunday and returns tabs, shift shortage, filtered journal, cash and bank books, trial balance, balance sheet, P&L, cash flow and Excel, signed till transfers, safe drops, reviewed deposits, denomination counts, recounts, discrepancy investigation and independent sign-off, authorised expense vouchers, reviewed deposit corrections, filtered school register and scoped Excel | Verified school UPI attribution, historical manual summary imports, field rehearsal and accountant sign-off |
| G4 · A13 | Append-only evidence triggers, denial logs, duplicate guard, separate approvals | Denied-access monitoring and review implemented. Independent archive, external alert delivery, incident assignment and configurable thresholds remain |
| G4 · A20 | P02 broken-set economics, partial recognition, estimated direct expenses, effective approved fixed and percentage agreements, exclusions, period caps, approved return adjustments and source-level export, historical retail SKU costs, reviewed legacy allocations, purchase basis and discount tiers, purchase-line credit and landed-cost analysis, reviewed actual bills and allocations, shared costs, revised commission agreements, payout balances, event and combined period margins, channel breakdowns, journal and SKU drill-down, scoped Excel, approved school identity and multi-event academic-year margins, school account and direct or routed invoice assignments, dated credit note reversals and return costs, posting review by channel and evidence with signed cost comparisons, matched purchase attribution, reviewed missing and incorrect COGS postings, historical IST reports with cutoff-aware assignment, credit evidence and school invoice exposure, split sourcing across matched suppliers, independent alternate title terms, recovery by delivery with partial evidence, report-wide channel and evidence filters | Physical lot tracing and missing source documents, negotiated commission variants by category and channel |
| G5 · A03 | Pasted CSV new-title stage, revision history, independent publication, stale-write rejection, exact duplicate rejection and 5,000-row import | CSV party and opening imports, worksheet conversion, manual correction and local OCR preview implemented. Resumable uploads, archive storage and reviewed reversals remain |
| G5 · A05 | Outbox worker, zero-stock draft, missing targets, sharing surplus, rounding, automatic retry after kill, V07 paid demand and receipt allocation, source references, deadlines, minimum orders, draft history, Excel monitoring, lateness, independent approval, numbered PDF and Excel slips, one-time purchase and transfer conversion, partial receipt tracking, linked amendments, cancelled supply, grouped packing requests and batch slips | Grouped purchase and transfer requisitions and separate policy approvals |
| G5 · A14 | Pupil estimate screen, deterministic group allocation and V07 arithmetic | Historical estimates and offline forecasting implemented. Lead times, aliases and demand overrides remain |
| G5 · A19 | Assistant, OCR and UPI routes absent and tested for exclusion | Windows OCR and local forecasting tools require representative samples. Hosted assistant and payment adapters remain disabled |
| G6 · A15 | Read-only JSON dry-run, checksum, source IDs, duplicate issues, [reviewed school mappings and two-export comparison](../ops/archive-comparison.md), restore of stopped synthetic cluster | Reviewed opening entries tested locally. Live adapter, real openings, source-verified delta watermark, provider reconciliation, production PITR, object restoration, pilot and signed acceptance |

D0–D6 owner responsibilities and blockers are in docs/ops/release-status.md. Add local database restore evidence to D3 only. No deployment gate has passed. The first technical checkpoint remains G0 contract completion. Keep the existing wire revision for this local rehearsal.

## Regression deck

| Cases | Result |
|---|---|
| J01 | Browser and PostgreSQL subcase passed including response loss and API restart |
| J02, J03, J05, J06, J07, J08 | Partial evidence in the named tests. Transfers, full payment lifecycle, offline devices, broad migration and production recovery not covered |
| J04 | Untested offline sales |
| V01, V09 | Local duplicate intent and direct routed amounts passed, including school-linked profitability, trade readback, Excel and restore |
| V02, V06 | Local retry, interrupted writes, queue recovery and quarantine. Physical device and recipe-change drill still pending |
| V03 | Merchant UPI remains disabled pending commissioning |
| V04, V05, V07 | Local pickup, full-set pricing and replenishment tests |
| V08 | Revision conflict, immutable source, author exclusion, independent publication and zero inventory posting |
| V10 | Guest scope, replay and cursor expiry, offline snapshot refresh with unsent receipts |
| V11 | Shared browser session reset. Independently verify device search history and exported file handling |
| V12 | Local mixed load, concurrent reporting and lag sampling. Hosted capacity remains unmeasured |
| P01–P06, P10–P12 | Partial API and browser paths. Missing provider callbacks, complete expiry race, refunds, real phone and model evidence |
| P07 | Geography return at original cost, unchanged direct charge, commission reversal, overpayment and future publisher terms tested. Missing-cost handling and combined pickup scenarios need further coverage |
| P08–P09 | Full scenarios untested |

The early register query failed on an unquoted date alias. The correction and new workbook checks passed. A clean load run on ba1be5e missed the exact search target at 100 concurrent requests. The next revision changed the search path and reduced unnecessary contention. Preserve both measurements. Do not use the short bursts as proof of sustained performance.

## Docker Desktop follow-up

Added Windows startup, private synthetic cashier credential display and a smoke test in the migration image. Compose v2.39.4 validated seven services. Running the smoke script against host-native PostgreSQL, API, worker and Next sites passed both web pages, public event discovery, cashier sign-in, report denial and logout. Read-only reconciliation passed with zero invoices and no pending jobs. Docker CLI, daemon socket and Windows runtime unavailable here. Image build, Windows startup and Docker volume persistence remain unverified. D1 stays open.

## Contract 8.1.1 checkpoint

The current run supersedes previous local measurements. See NBBH-Progress-8.1.1.md, tests/warehouse.mjs, tests/upgrade.mjs, tests/warehouse-ui.mjs and evidence/verify-811.txt. Reconciliation checks transit, purchase receipts, invoice disputes, count exceptions and overdue transfers. The worker splits dated incoming supply from uncertain supply. End-to-end deadline planning, permanent vendor disputes and authorised stock adjustments remain pending. Deployment is blocked at the Docker stage.

## 23 December 2026 · Docker and recovery

Completed native sale retry and full service restart, independent logical restore, physical recovery, regression and Compose configuration checks. Added a disposable seven-service Docker drill and CI job. See NBBH-Docker-Check.md and evidence/docker-update.txt. D1 and recovery acceptance remain open pending actual container and target evidence. No Windows, staging, production or mobile signing claim.

## Contract 8.1.2 · Sealed sets

The V05 checkout case passed on PostgreSQL. A complete sealed bag receives the independently approved recipe discount. Removing an item reprices the bag and restores the excluded copy to loose stock on successful checkout. Original discounts constrain approved refunds. The latest run passed 50 automated tests and eight browser workflows. See NBBH-Progress-8.1.2.md and evidence/verify-812.txt. Docker image build remains blocked. Guest, native and offline pricing extensions remain pending.

## Contract 8.1.3 · V04 counter handover

Completed separate cash reservations, customer code replacement, scoped issue and duplicate checks, advances, stock and issue reconciliation, and a Paid pickups worksheet. The test run passed 52 automated checks and nine browser workflows. Physical and logical recovery matched. See NBBH-Progress-8.1.3.md and evidence/verify-813.txt. Image build stopped at the unavailable Docker engine. Separate POS handover currently requires all items to be available and issued together. Backorders, partial POS pickups, pre-issue cancellation and time-based escalation remain pending.

## Contract 8.1.4 · Partial releases

Web counter pickup now supports loose quantities and whole bag selections across visits. Migration 007 adds immutable release records and costs for new reservations. Earlier reservations retain full issue. The final run passed 53 tests and 10 browser checks with both recovery drills. Search p95 exceeded the local target in one burst and passed on rerun. See NBBH-Progress-8.1.4.md for measured results and limits. Backorders, pending-invoice refunds, cancellations, escalation, native parity and live Docker execution remain pending.

## Contract 8.1.5 · Prepaid loose copies

Migration 008 and A07 link waiting copies to same-location stock in invoice order. A05 includes unallocated demand in the shortage calculation. The V07 example retained a single draft for 18 throughout receipt and release. Tests covered rollback during allocation, competing receipts and collection. See NBBH-Progress-8.1.5.md and evidence/verify-815.txt. Cancellations, overdue escalation, incoming supply integration and device coverage remain open.

## Contract 8.1.6 · Review deadlines

A07 now includes an administrator queue ordered by deadline, cashier status, append-only review notes and workbook history. Migration 009 preserved 147 invoices and scheduled all eight historical pickups. Concurrent reviewers, stale revisions, replay and post-escalation issue passed. The 55 automated tests and 12 browser checks are recorded in evidence/verify-816.txt. Policy approval, native coverage, cancellation, the wider fraud inbox and all live release gates remain open.
