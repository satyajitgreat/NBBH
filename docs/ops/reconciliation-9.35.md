# Offline reconciliation and customer billing

These instructions describe the historical 9.35 release. See [current cutover controls](cutover-9.38.md) and [guest service](service-9.37.md#guest-service) for the current schema and sibling pickups.

## Before upgrading

Back up the database and preserve all device ledgers. Apply migration 066 using the normal runner before switching the API, worker and clients together. Rehearse with synthetic records first. The release remains unsigned and blocked for production.

## Investigate an offline receipt

1. Open **Staff access** and refresh allocations and conflicts. Match the cashier, location, shift, allocation, sequence and sale intent against the device or paper records.
2. Check any matched invoice and compare quantities and cash. A sequence match alone does not identify a sale. A failed submission creates no payment or invoice.
3. For an open allocation, correct the cause on the paired device and retry the original entry. Keep the original intent and command key. Never bill the same receipt again.
4. For a lost device, revoke access, secure the device or wait for allocation expiry, then follow the existing two-person recovery process. Preserve all evidence.
5. After an exact sequence and intent match or allocation closure, record how the cash and physical stock were reconciled. Recording a resolution does not change inventory or money. Unresolved conflicts prevent final drawer sign-off.

The inbox shows unresolved cases and 30 days of resolutions. Older evidence stays in PostgreSQL. Matching repeated failures share one record. The inbox covers validated allocation, count, clock, sequence, cash and bag errors. Authentication failures, network outages and invalid request formats need separate investigation. A failure to write evidence raises CONFLICT_RECORD_FAILED in the API log. Check service health before relying on an empty inbox.

## Counter and guest orders

Use **Check stock or find a receipt** for an exact SKU, invoice ID or sale intent ID. Reprinting leaves the cart and payment unchanged. Treat a failed lookup as an investigation, never as proof that a payment failed.

For siblings, save the private restore secret for each order before switching. **Add another child** keeps the family session and starts a separate quote. Each order has its own approval, payment and pickup code. The existing limit is three active drafts or orders awaiting payment per family. Only references are kept in tab storage. Recovery starts a new session for the recovered order.

The guest **Print bill (PDF)** link becomes available on first handover. Partial handovers reuse the same original invoice. Check remaining items in the order, and keep the pickup code private. The synthetic bill still needs tax and numbering approval.

## Local verification

Run `./ops verify --env test` for browser journeys, ledger checks and the distinct cashier outage test. The separate mixed-load script requires a fresh disposable database and a running worker. The isolated-ledgers workflow runs the twelve financial and fulfilment recovery suites, both migration histories and the two-administrator browser rehearsal on fresh databases.
