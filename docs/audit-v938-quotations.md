# V9.38.0 quotation and guest order review following merge 34cc1e4

## Findings and corrections

- A reviewer could reject an approved guest order while its payment hold was active. The reviewer identity remained on the order and the payment deadline satisfied the old claim check. Rejection now also requires IN_REVIEW before releasing any inventory. Tests exercise a valid cancellation, replay, unauthorized attempts, and the pending-payment path through independent clearance and collection.
- Equal totals could hide a change of school name, publication or commercial terms between preview and save. The simulator now returns the school name and a preview digest. Saving recomputes the digest from the normalized terms, ordered publication and product inputs and calculation under repeatable read. The digest checks consistency. Administrator authentication and authorization remain separate.
- A failed history request could look like an empty archive. Staff can retry. Editing after an interrupted save or reloading the page could issue a second reference. Pending request identifiers are scoped to the operator, browser tab and exact preview, with memory fallback when session storage is unavailable.
- An otherwise well-formed archived offer could contain inconsistent quantities, discounts or commission. The shared validator recomputes public totals and capped commission before printing or returning history. Reconciliation reads batches of 100 and fails on school_quotation_drift. No comparison with current catalogue prices is required.
- Manual estimates now reject zero prices and excessive monetary inputs before submission. Per-set loss rounding matches the server.

## Compatibility

Deploy the generated client, admin and API together. Older save requests lack expected.previewDigest and must be previewed again. Historical public copies retain their original schema. The report container includes the runtime contracts. The handoff check reconstructs the pre-change contract hash separately from the current contract.

## Review coverage

The manual pass covered apps/api/quotation.ts, schoolCopy.ts and printQuotation.ts, packages/contracts/quotation.ts and schoolCopy.ts, and database/125.sql. It traced simulator input and calculation state, save, history and receipt preview in apps/admin, authentication, transactions and response checks in apps/api/main.ts around lines 145–218, 330–383 and 485–540, and close controls in scripts/reconcile.mjs around 780–920.

The follow-up traced order ownership, versions, reviewer claims, publication checks, cancellation and payment transitions in apps/api/orders.ts around lines 254–335, 390–570 and 658–665. The service tests directly exercise public gate modes, desk permissions, staff invitation fields and rejection. An operation name in a test is an inventory signal. It does not demonstrate coverage of every branch.

Local checks included the quotation suite in disposable PostgreSQL, a malformed archived offer at strict close, a stopped-cluster restore with identical controls, and Chromium checks for administrative access, interrupted saving, phone layout and school PDF privacy. These checks overlap the unit suite. The repository inventory and syntax scans are automated. Manual line-by-line review remains partial. No live infrastructure or device validation was performed.
