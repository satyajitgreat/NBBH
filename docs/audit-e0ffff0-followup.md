# ERP audit follow-up

Base revision e0ffff0. Local validation only. Keep production on HOLD.

## Findings and regression checks

| ID | Change | Local checks |
| --- | --- | --- |
| 1 | Recovery v2 hashed 52 ordered tables during the audit. The merged 9.38.0 build includes the school quotation archive for 53 tables. Added credit limits, supplier identities and profiles, party history, control proposals and decisions, and service gate state and actions. | tests/cutover-db.mjs checks a one-paise change, reversion and service stop. The controls fixture was restored into a second PostgreSQL cluster and its complete reconciliation output matched. |
| 2 | Lightsail production deployment and rollback acquire an exclusive directory lock, stop ingress and writers, check stopped services around the close comparison and retain the lock through activation checks. Failure triggers another stop and retains the lock. Production strict close refuses connected application or migration roles. | tests/cutover.mjs exercises sequencing and failures. scripts/hosted-auth-test.sh proved rejection with each writer role connected and successful close after disconnect on an isolated TLS database. |
| 3 | Mobile checkout reuses the original command key, checks for a receipt again after a definite refusal and retains uncertain requests. A cashier confirms returned cash and custody of goods before starting a fresh quote. The encrypted device ledger records the return in the same transaction that removes the pending request. | tests/mobile-checkout-recovery.mjs, tests/checkout-recovery.mjs and tests/native-restart.mjs cover expiring quotes, interrupted responses, post-commit replay and SQLCipher process death during cash return. |
| 4 | Guest collection retains the order, secret and proof in component memory before optional storage. Failed storage access displays a translated warning. | tests/storage-denied.mjs covers Chromium normal use, denied reads, denied writes and switching to another child. |
| 5 | Statements resolve the last approved name through the Kolkata cutoff, independent of the report start. Earlier dates fall back to the party code. | tests/controls.mjs freezes a report, renames the customer and verifies the earlier report with a separate administrator. |
| 6 | A required previewDigest binds freezeStatement to the server-generated preview, including detail and scope. Existing saved documents keep their original schema and full verification. | tests/controls.mjs exercises equal-balance corrections, stale previews and 10,000 entries. tests/finance-ui.mjs exercises the independent reviewer journey. |
| 7 | Preview and server use shared SKU and text checks. Duplicate errors identify the first record. | tests/intake.mjs exercises differing case, normalized formula prefixes and control characters. |
| 8 | The standalone server tarball includes the runtime print fonts and licenses. The packaging step extracts it and checks both embedded fonts in generated documents. | scripts/package-server.sh and scripts/check-archive.mjs cover Hindi, Bengali and mixed text. |

## Deployment and compatibility

Deploy matching API and admin assets together. Reload previously opened statement previews. Older clients without previewDigest must refresh before saving. Existing archives remain untouched. A pending archive created under the earlier label logic may require rejection and recapture. Preserve already verified records. A legacy pending mobile request without a stored basket may require re-entry after cash return.

Follow [the cutover runbook](ops/cutover-9.38.md). Regenerate source and recovery evidence under v2. The lock coordinates one Compose project on one host. Other writers and independent hosts must remain stopped separately. The isolated profile used no cloud connection. Physical biometric prompts, on-device printing and a live deployment remain unverified.

## Review scope

Manual review traced the following paths. Ranges identify areas examined, including their call sites, and do not represent exhaustive coverage of surrounding files.

- Close and deployment logic in scripts/recovery-controls.mjs, scripts/cutover.mjs, scripts/lightsail.mjs, scripts/reconcile.mjs around lines 1–20, 630–649 and 883–920, and database/105.sql.
- Online checkout and offline recovery in apps/api/main.ts around 346–375 and 449–520, apps/api/sales.ts around 604–808 and 853–864, apps/mobile/App.tsx around 31–57, 168–370 and 410–465, packages/checkout-recovery.ts, packages/counter-store.ts and packages/offline.ts.
- Guest collection initialization, polling and recovery in apps/customer/pages/collection.tsx around 15–195, 238–300, 425–460 and 650–670.
- Statement reconstruction, archive and export in apps/api/partyStatement.ts, packages/contracts/partyStatement.ts and apps/admin/PartyStatement.tsx. Catalogue mapping and publication in packages/intake.ts, packages/sku.ts and apps/api/catalogue.ts.
- Receipt packaging and font selection in scripts/build.sh, scripts/package-server.sh, scripts/check-archive.mjs and apps/api/printSale.ts around 77–115.

The repository-wide file inventory and parser pass are automated. Manual semantic review of every line remains incomplete. The targeted tests and full workflow overlap and should be reported separately.
