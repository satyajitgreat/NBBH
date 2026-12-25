# Navin Bharati Book House · V9 work in progress

Continues the V8.1.6 pickup review build. See [baseline](docs/V9_INFRASTRUCTURE_AUDIT.md), [gate decisions](docs/V9_PRODUCTION_READINESS.md) and [all business gaps](docs/backend/progress.md).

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
