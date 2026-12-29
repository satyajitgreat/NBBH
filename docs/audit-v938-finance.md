# V9.38.0 finance and historical conversions

This continues the [staff and migration review](audit-v938-staff-migrations.md) on the working tree based on 34cc1e4. Production remains on hold.

## Findings and corrections

- The finance summary and workbook omitted imported supplier dues, routed invoices and unused opening advances. Both now use the same SQL sources. The workbook identifies purchase orders, imported payables and routed supplies, with a separate prepayments tab. Outstanding obligations and unapplied advances are gross amounts. Applying an advance reduces both and a reversal restores both.
- Administration preview and the API share duplicate reference, treasury alias, stock identity and whole-paise unit cost checks. Approval still checks the actual product cost inside the posting transaction. Staff cannot review their own import.
- The import, bank statement and return policy forms retain the command key for unchanged retry attempts while mounted. Edits to a command, including the review version or evidence, require a new key. After leaving the page, check the register before resubmitting.
- The historical preview accepts a leading JSON byte order mark and normalizes surrounding ID whitespace for comparison. It hashes the supplied source independently. Numeric amounts with hidden sub-paise precision or exponent notation require review. Monetary strings convert using decimal digits. The opening review rejects stock that cannot have an integral unit cost.
- Calendar dates represent Indian days. Matching cash and UPI controls cannot clear a day starting at or after the opening instant, or one that straddles it. Resolve partial days against timed source records. Archive tools remain read-only.
- Strict closing now blocks pending balance batches. Ordinary reconciliation checks independent approval for eight types of opening evidence, verifies journals and stock movements and flags detached opening entries. Recovery comparisons include 25 more tables covering the opening records, trade invoices, collections, publisher allocations, routing and cost history. Capture fresh controls with the same build on both sides of the restore.

## Evidence and limits

Reviewed the finance overview, import and decision paths, register and reconciliation queries and selected historical SQL, including the conversions for trade lines and opening settlements. Applied SQL files were left unchanged. Nine migration histories ran twice in isolated PostgreSQL schemas. The populated trade fixture rejects an inexact conversion, verifies rollback and preserves the corrected historical cost. The payable fixture preserves both journals and leaves 9,999 paise outstanding from 13,000 after a 3,001 payment.

Local checks included 129 unit and tooling tests, 16 controls tests, 17 routing tests, six finance and ten accounting browser scenarios, strict closing checks, isolated production-profile permissions and 157-table restore comparisons. Chromium exercised a lost response on both a batch and a bank import. Fixtures were synthetic and the production-profile database was local.

This is a targeted review. Repository inventory and parsing do not certify line-by-line coverage. Further review should trace the remaining accounting screens and SQL branches, especially settlement amendments and cancellation histories, using populated upgrade fixtures. Actual business exports, accountant acceptance, hosted services and physical devices remain outside this evidence.
