# V9.38.0 supplier claims, dock and recovery review

This continues the [returns review](audit-v938-returns.md) on the working tree based on 34cc1e4. Production remains on hold.

## Findings and changes

- First dispatch and resend had separate uniqueness checks. Both now lock the same normalized shipment reference in PostgreSQL and check both histories, including other claims. Reconciliation flags historical reuse. Existing evidence stays intact.
- Mixed-case UUIDs could create inconsistent stock bin or journal source names, or fail to find a replacement receipt. Use database IDs when constructing names and normalize receipt lookup.
- The stock desk could hide open cases after 200 newer inspections. It now includes all pending work at the permitted locations plus recent history. Very large queues can still increase response size.
- Pending supplier approvals and active purchase orders could also disappear behind a 200-row limit. Retain all open work and apply location and approval restrictions before returning orders. Closed drafts now show zero outstanding on each line.
- Mixed-case supplier decision IDs could produce journal references that did not match the database ID. Invoice correction approvals, carton placement, shelving and bin releases could reject valid mixed-case UUIDs. Regression tests cover these paths.
- Closing a line at its received quantity could bypass the full cancellation check. Both submission and review check the order for unchecked cartons and unresolved issues under the purchase lock. Unchecked cartons have no verified SKU breakdown.
- Reconciliation now checks physical receipts from rejected claims, both sides of the transfer, reserved inspection and replacement stock, and dispatch eligibility. It compares posted supplier credits, rejections and disposals with approval evidence.
- Recovery comparison grew from 72 to 108 tables. Stored stock, carrier updates, dock records, purchases, claims and delivery evidence participate. A change in overdue carton count due solely to elapsed time no longer invalidates the comparison. Capture both controls with the same build.

## Coverage

Manual review covered inspection.ts, publisher.ts, adjustments.ts, purchasing.ts and suppliers.ts in apps/api, dock.ts including carton and bin UUID handling, selected paths in returns.ts and dockIssues.ts, and the corresponding SQL views, reconciliation and recovery code. Regression cases are in tests/settlement.mjs, tests/procurement.mjs, tests/dock.mjs, tests/work-orders.mjs and tests/cutover-db.mjs. Synthetic queue rows are rolled back. Corrupted closing fixtures run only in disposable PostgreSQL.

The repository inventory and syntax checks are automated. Outstanding manual work includes tracing invoice corrections and supplier account postings through the remaining staff screens and reviewing the complete set of database migrations. Local drills cannot establish hosted recovery, external custody or physical device acceptance.
