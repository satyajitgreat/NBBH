# Current contract 9.12.0

SHA-256 60fce7c3325a6ba8883c6dc9dd41a23800e9544f49a0e964b8415f7d32dc62c2. The register contains 145 operations on 131 paths. Apply migrations 037 and 038 after 036 before starting the matching worker, API and clients. Preserve recovery and delivery events, biometric preferences, protected device state and the SQLCipher ledger through upgrades. Keep the prior release away from pending recovery and invitation attempts.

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

# Contract 9.0.0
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
