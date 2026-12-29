# V9.38.0 staff screens and migration review

This continues the [supplier review](audit-v938-supplier.md) on the working tree based on 34cc1e4. Production remains on hold.

## Staff workflows

- Stock control now keeps a separate billing method for each purchase. Selecting split billing on another order previously discarded the first order's unfinished form.
- Supplier ledger clears a stale purchase selection on refresh when invoices, outstanding balance or return status change. Switching transaction type clears amounts and bank details. Reviewers see a warning when a pending payment refers to earlier invoices.
- Approval locks the purchase before checking supplier balances. The original payment document must exist. If later split invoices matched, the original list must still be identifiable and cover the requested amount after credits and payments. This uses a conservative order-level deduction because the ledger has no per-invoice allocation of every previous payment. Investigate a blocked payment against the bank record. Never create a second debit to get around a hold.
- Bank reconciliation clears attestations after changes to the source extract, reference or decision. A valid uppercase entry UUID now matches the same posting. The CSV accepts the same maximum amount as the supplier API. The browser test checks a changed decision, a different posting date and the final independent match.
- School receiving points keep paused schools visible while their first proposal awaits review. Route decisions normalize UUIDs, while school and destination codes retain their case. The form reuses the command key for an unchanged retry after a lost confirmation.

## Database and recovery

- Migration generation, release validation and the database runner use the same ordered SQL manifest in `database/schema.json`. The runner verifies all 125 sources, including pending SQL, and applies the same SQL it validated. This checks consistency with a packaged build. Independent release approval and artifact provenance are still required. No historical SQL file was edited.
- Seven upgrade histories are exercised twice in separate PostgreSQL schemas. A populated migration 109 fixture tests the invoice list captured by migration 110. A synthetic table collision near the end of an upgrade tests rollback of both receipt moves and schema changes.
- Strict closing blocks pending supplier entries, supplier changes and invoice corrections. Ordinary reconciliation flags self-reviewed invoice corrections and missing payment documents for active payments.
- Recovery compares 132 tables, including supplier ledger evidence, reviewed invoices, school route approvals, physical seal observations and the migration ledger. Deployment comparison excludes the migration ledger because approved schema changes add receipts. A stock change must alter both comparisons.

## Local checks and remaining coverage

Use a fresh disposable test database for each integration suite. The warehouse browser flow starts with `tests/warehouse.mjs` to establish physical balances, then exercises `tests/staff-purchasing-ui.mjs` and `tests/warehouse-ui.mjs` against local admin and customer builds. The focused purchasing browser test also runs on an untouched seed. The school routes, procurement and supplier bank suites use separate seeds.

Manual work included Suppliers, BankReconciliation, the purchase and approval sections of StockDesk, ReceivingPoints, the related API paths, migration planning and selected SQL definitions from 022 through 125. Running all 125 SQL files does not establish a line-by-line review of every migration or staff component. Remaining manual work includes the wider staff finance screens, older SQL definitions and their historical data conversions. No hosted environment, live bank, scanner or physical Android device was used.
