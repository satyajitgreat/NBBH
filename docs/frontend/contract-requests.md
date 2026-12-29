# Frontend integration review for 9.38.0

The [current contract](../backend/handoff.md) includes staff invitations, offline allocations, family pickup, supplier workflows and trade credit. Check [frontend progress](progress.md) and exercise each actual screen with its assigned role before closing a request. API availability alone does not establish browser or native coverage.

Use the [cutover checklist](../ops/cutover-9.38.md) and [external validation plan](../ops/external-validation.md) for provider, device and release evidence. Keep production on hold.

## Original V8 requests for traceability

The list below records the earlier backlog. Some requests have since been implemented in whole or in part.

- Identity and readiness need invitation, MFA, device revocation and enrolment, scope expiry and refusal reasons. Validate scope on every resume.
- Cashier needs held carts, allocation leases, fiscal receipt ranges, partial tender attempts, prepaid POS cancellations, stock alternatives and conflict resolution. A revoked grant must quarantine uploads.
- Guest needs additive edits, broader revision choices, expiry warnings, separate assisted recovery, issue cases and refund documents. Do not automatically retry financial actions.
- Warehouse needs assignments, bag transfers, variance resolution and numbered document APIs. Stockouts require source allocations, deadlines, approvals and exports.
- Finance needs trade credit, custody, commission settings, settlements, full shift review and agreement provenance. Support filters, paging and downloadable reports with the same watermark.
- Imports require resumable files, evidence, mapping and corrections. Keep AI, OCR and UPI disabled until provider approval and verification.
- Frontend-only work includes camera and permission fallback testing, language translations, accessibility review, guest draft preservation across offline refreshes, encrypted web recovery records, richer finance drill-downs, native warehouse and guest queue tools, and release signing.
