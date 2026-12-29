# Customer statements and supplier history

An administrator can open **Trade → Customer statements and supplier history**, select the account type and enter the exact directory code. Dates use complete calendar days in India. The report includes approved postings only. Leave both dates blank for the full history or enter a start date to carry earlier postings into the opening balance.

- For customers, a positive balance means the customer owes the book house. A negative balance means a credit or unapplied payment.
- For suppliers, a positive balance means the book house owes the supplier. A negative balance means a supplier credit or advance.
- **Amount** shows the posted amount. **Net change** is its effect on the party balance. Allocating an advance or applying a credit already recognised against an invoice has zero net effect. Use the net change, not the sum of displayed amounts, to check the balance.
- Each financial row corresponds to one journal entry for the party. Reversing and reissuing a whole purchase invoice preserves the original invoice reference on its posted rows. A negotiated supplier credit can have a base entry and a variance entry. A routed supply or setoff shared by several publishers contributes only the amount allocated to the selected publisher. A publisher correction applies to earlier transactions when its approval falls within or before the report cutoff.
- **Supplier activity** includes purchase references, approvals, goods receipts, rate changes and review decisions. Use the inspection reference to trace publisher dispatches, refused copies received, replacement parcels, review outcomes and parcels sent back. These events explain the journal. Receipt of goods alone does not establish a matched supplier invoice.
- **Approved directory history** shows revisions within the selected dates. The heading shows the last approved label at the end of the selected period, falling back to the account code.

Older saved reports retain their captured activity. If a pending snapshot no longer matches after the additional parcel history becomes available, preserve it, review the differences and capture a fresh preview for independent verification.

## Checks before issue

If reconciliation flags `statement_drift`, compare the saved journal identifiers, dates, entry amounts, running balances, increases and decreases with the independent register. A correct closing figure can conceal offsetting errors. Preserve the original snapshot during investigation.

When the end date is blank, today or later, the closing balance is checked against open documents and unapplied balances. For customers the calculation includes authorised refunds still awaiting payment. For suppliers it includes direct routed supply balances and unapplied advances. A discrepancy blocks the printable download. Compare invoice, payment, allocation and reversal references with Financial books and the underlying order before resolving it. Never add a balancing entry just to remove a difference.

## Historical cutoff and independent review

1. Enter an end date before today in India. Use the same start date as the independent register. The report uses the most recent publisher mapping approved by the end of that day in India. It falls back to the original supplier when no correction had been approved. The directory heading uses the current label.
2. Select **Save historical snapshot**. The server reads the statement again in a consistent database transaction. It checks the entire report against the preview digest and compares both balances against the displayed figures and stores the complete result. This action creates no journal entry.
3. A different administrator selects the same account and **View saved statements for all dates**. Open the pending copy by its capture time. Check the entries against the independent register. Supply both signed balances as whole paise, including a minus sign for credit, and the register reference. For example, a customer credit of ₹12.50 is -1250.
4. Use **Verify cutoff** only if both records agree. The server checks the numbers and reconstructs the report again, including posting IDs, running balances, supplier activity and directory changes. Even offsetting changes block verification. If records differ, reject the snapshot, investigate and capture a new one. A rejection preserves the discrepancy and cannot be reopened.
5. Only verified historical copies have an enabled download. The printed record includes its snapshot ID, capture and review times in UTC. Internal evidence references stay private. A previously verified copy is a record of that review. Later corrections require a new snapshot.

The check relies on the reviewer using a genuinely independent register. The ERP cannot authenticate the source of manually entered balances. Snapshots are append-only database records. Independent off-site archival is a separate release requirement.

The admin API uses GET and POST at `/api/v1/reports/statement-archive` and POST at `/api/v1/reports/statement-verification`. Use the same idempotency key for a retry of the same command. If a save response is lost, check the archive before saving another copy.

## Download and report limits

Choose **Download printable statement** to save a standalone HTML file containing all financial entries for the loaded period. Open it locally to print or save as PDF. Contact details, directory revisions, internal decisions and payment evidence are excluded. No message is sent. Keep downloaded statements private.

The read-only `GET /api/v1/reports/party-statement` accepts `kind` (CUSTOMER or SUPPLIER), `code`, and optional `start` and `end` in YYYY-MM-DD. Amounts in JSON use integer paise. Results are limited to 10,000 financial entries and 10,000 operational events per query. Narrow the period if the server rejects a larger request.
