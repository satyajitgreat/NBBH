# External acceptance for 9.38.0 through migration 126

For 9.38.0 apply through 126. The receiver must handle high priority payment conflicts and sign mismatches. Refer to [current procedures](service-9.37.md).

Release remains on HOLD. The current API contract is 9.38.0. Keep business data and credentials outside Git. See [prior controls](controls-9.36.md) for the opening templates and review workflow.

## Payment evidence

The selected provider and merchant contract are still unknown. Use only a disposable test database with all migrations for the running version. Set APP_ENV=test, DATABASE_URL to the isolated test database and CALLBACK_KEY_FILE to a private file of at least 32 random bytes. Run `node scripts/payment-inbox.mjs` on the same host. It listens on loopback port 4194. Never publish this simulator.

POST /callbacks with application/json. Supply x-signed-at as Unix seconds and x-signature as the lowercase hex HMAC-SHA256 of the timestamp, a period and the unmodified request bytes. The timestamp must be within five minutes. Required fields are eventId, paymentId, orderId (UUID), currency (INR), amountPaise (positive integer), occurred (ISO timestamp with offset) and kind. Use PENDING, CAPTURED, FAILED, REVERSED or SETTLED. Supply the settlement reference only for SETTLED. The maximum body is 8,192 bytes of UTF-8 JSON without a byte order mark. Use unique field names and exact integer paise without exponent notation. Use a calendar year above zero and a UTC offset below 16 hours. Use a new signed timestamp for a delayed retry and preserve the original body.

A 204 acknowledges stored evidence. A changed body under a reused event ID produces 409 and requires investigation. A 503 warrants retry with the original event ID. Inspect `select * from payment_status order by payment_id` for event conflicts and `select * from payment_review order by payment_id` for underlying attempts and compare each payment to provider and bank statements. BANK_REVIEW requires confirmation. No callback here issues stock, funds an order or posts a journal. Commissioning requires the actual provider signature protocol, merchant and order binding, authoritative transaction lookup, settlement and fee totals, reversal, timeout and duplicate tests with a sandbox merchant and finance approval.

## Migration rehearsal

Run `node scripts/cutover-review.mjs controls.json historical.json result.json stock.csv dues.csv` against copied exports. The controls JSON contains statement (the opening-review manifest), aliases (objects with school and location) and controls (objects with location, date, cashPaise and unverifiedUpiPaise). Use independent daily control totals. An Indian calendar day starting at or after the opening cutoff raises `OUTSIDE_ARCHIVE_PERIOD`. A day straddling an intraday cutoff raises `PARTIAL_ARCHIVE_DAY`. Reconcile it against timed transactions separately. Supply amounts as decimal rupees without exponent notation. Historical JSON follows demo/legacy.json. Run twice to different output paths and compare the reports. Check every exception, verify source files against their digests, and investigate records with changed IDs separately. No journal or SKU history is inferred. Require an accountant to sign the specific cutover package and reconcile posted balances before use.

## Mail and backups

The SES transport test runs only on loopback. Verify invitation receipt, expiry, bounce and revocation with authorized staging recipients. The backup script downloads the encrypted upload for byte comparison before reporting a key. Allow temporary disk space for two copies and read access to that key. The restore script rejects a mismatched digest before database creation. Use a separate recovery host and a clean, disposable PostgreSQL cluster. Retain independent backup logs and test live-write recovery, documents, point-in-time recovery and application restart before sign-off.

## Android

Use an approved test handset and preview APK with synthetic data only. While offline, record pending IDs and quantities. Run `node scripts/device-preview.mjs USB_SERIAL evidence.json --restart-preview` with adb on PATH. This stops and relaunches the preview process. It leaves app data intact. Confirm the lock survives cancellation, biometric unlock restores the SQLCipher ledger, queued quantities match, reconnect twice posts once, and duplicate scanner input and receipt reprints match the original. Check device reboot, key invalidation, replacement and physical print quality separately. The evidence file records process restart only.

## Document and forecast checks

See [invoice review and operator reports](invoice-review.md) for the supported template, multi-page extraction, field checks, bank comparison and seasonal export.

Run `python scripts/benchmark-pdf.py input.pdf 2400` on Windows with pdfplumber, Poppler pdftoppm and Windows OCR. It compares page images with embedded text, prints aggregate discrepancies and exits 2 on any numeric sequence mismatch. A document's text layer is a proxy. Manually check visually labelled scans for field-level acceptance. Whole-page character errors include reading order differences. Matching numbers can still be assigned to the wrong field.

For independently labelled images run `python scripts/validate-samples.py ocr labels.json result.json` with an array containing sha256, truth and scan (the read-scan.ps1 JSON) for each image. For two years of verified demand use `python scripts/validate-samples.py seasonal weeks.csv result.json`. Supply location,sku,w1 through w104 oldest first, one row per series. Review missing weeks, stockouts and school calendar shifts. Selection compares lags 1 and 52 over weeks 53–91. Weeks 92–104 are reserved for rolling one-week evaluation. Sparse series and seasonal regressions suppress suggestions.

## Independent audit and notifications

The staging operator runs `node scripts/audit-relay.mjs` once per batch using the staging app database configuration and /run/secrets/audit_receivers containing alert and archive objects with separate HTTPS origins and distinct token values. Give the archive endpoint an independent custodian, approved retention, immutable storage and restore tests. It receives full audit rows. The event ID is a decimal string. The archived row ID remains numeric for safe integers and is a decimal string above 9007199254740991. Preserve it exactly. The relay checks stored retries before transmission and rejects unexpected alert fields and changed archive contents. The alert endpoint receives only event ID, time, operation, outcome, attempts and priority. Five denials for one actor and operation in ten minutes trigger HIGH.

Each endpoint must deduplicate by Idempotency-Key and return 204 with X-Accepted-Digest equal to that SHA-256 hex key after durable acceptance. A failure stops that channel until the next run. Monitor exit status, unacknowledged rows and age independently. Repeat until both channels are drained (100 each per invocation). Confirm actual notification delivery and verify archive retrieval independently. A local receipt alone cannot establish retention.

### Staging receiver rehearsal

On separate Linux staging hosts provision a mode 0700 directory owned by the receiving account and a private /run/secrets/inbox_token matching only that channel. Use a local filesystem supporting hard links and directory sync. Terminate HTTPS on the corresponding host, forward only the exact POST route and keep authorization headers and bodies out of access logs. Use separate origins and credentials. The alert instance accepts /alert on loopback port 4196 and the archive accepts /archive on loopback port 4197.

```sh
node scripts/audit-inbox.mjs alert /srv/nbbh/alerts
node scripts/audit-inbox.mjs archive /srv/nbbh/archive
```

Run each command on its assigned host. Append `verify` to inspect a quiescent directory. Reconcile accepted IDs against audit_receipts independently. Investigate incomplete, unexpected or mismatched files before resuming. The service validates staging envelopes, syncs a private body, pins the event ID and acknowledges the exact digest only after directory sync. A repeated identical envelope is safe. Conflicting bodies require investigation. This filesystem demonstration still requires independent retention, deletion detection, notification routing, on-call acknowledgement and recovery acceptance.

### Checkout process interruption

In a fresh offline Linux test workspace with the embedded PostgreSQL tools run `APP_ENV=test NBBH_DRILL=disposable bash scripts/checkout-recovery.sh`. It launches and terminates only its own API and worker children. Check the rollback, committed replay, recovery limiter and worker results, then inspect reconciliation. A production container, external terminal and managed database were outside this test.

### Concurrent local recovery

In a fresh disconnected test workspace with the matching PostgreSQL 17 client tools, run `APP_ENV=test NBBH_DRILL=disposable bash scripts/live-drill.sh`. The drill requires both database directories to be absent. It posts three synthetic sales, drains the worker, exports a repeatable-read snapshot and runs pg_dump while posting five more sales. A separate cluster restores the dump in one transaction. Compare every reconciliation field and the exact invoice, intent and receipt list. The later sales are deliberately outside the snapshot. The physical rehearsal starts from a stopped baseline and replays locally archived WAL to a named restore point. It requires all eight receipts, identical live reconciliation and exclusion of a later marker table. Establish protected off-host log retention, encryption, monitoring and timed recovery before live cutover. Never re-enter the five simulated sales in a business database.

### Encrypted recovery rehearsal

Use disposable Linux workspaces with PostgreSQL 17 client tools, age, Python 3 and matching project dependencies. Never run these fixtures against a live database. The tests use only loopback, temporary identities, synthetic records and a local object store fixture.

- In the same workspace immediately after the concurrent recovery drill run `APP_ENV=test NBBH_DRILL=disposable bash tests/archive-restore.sh`. The test loads the early snapshot, encrypts the backup over verified local database TLS, rejects a different identity, restores to a new database and refuses controls from the later point.
- In a fresh workspace run `APP_ENV=test NBBH_DRILL=disposable NBBH_ENCRYPT_DOCUMENTS=1 bash scripts/test-fulfilment-recovery.sh routing`. Check both the archive and document manifest assertions, including substitutions and occupied destinations.
- In another fresh workspace run `APP_ENV=test bash scripts/test-fulfilment-recovery.sh guest-service`. Require restored callbacks, external repayment evidence, refund payouts, even exchanges, returned change and a matching ledger comparison.

Preserve the original source summary separately. These rehearsals cannot establish real cloud permissions, live backup retention or business recovery time.
