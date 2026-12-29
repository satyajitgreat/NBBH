# V9.38.0 customer credits, disputes and conversion history

This continues the [accounting review](audit-v938-accounting.md) on the working tree based on 34cc1e4. Production remains on hold.

## Findings and changes

- A customer settlement could reduce a routed invoice during an active dispute. The application now locks the target invoices and checks for an open dispute on submission and approval. This applies to receipt allocations, balance applications, credit notes and physical returns. A rejection remains available. A different staff member must record the dispute outcome. Resolving a dispute makes no accounting entry.
- Credit-note inputs show the remaining amount per title after posted credits. A reversal frees that capacity. A selected invoice disappearing from the eligible set stops submission of the remaining allocations until the operator clears the draft. The server checks the current amounts again.
- The forms reuse the command key after a lost response to an unchanged request while mounted. Missing submit buttons no longer default to declining an action or cancelling a payout. After a reload, check the register and bank evidence before repeating any action.
- UUIDs are normalized before journal posting, reversal, resolution and workbook lookup. Commercial references and SKU identities keep their own existing rules. Previously posted records are unchanged.
- Ordinary reconciliation checks dispute eligibility and independent resolution, credit-note evidence, refund authorization, original receipt references and offsets against the original invoice splits. Strict cutover additionally blocks pending customer documents and actions, uncompleted authorized refunds, unresolved routed disputes and rejected supplier quantities still awaiting a parcel or disposal decision.
- The restore comparison includes 205 tables. New coverage includes customer notes, receipts, reversals, policies, supplier cost adjustments, quotations, reservations, credit deliveries and carton records. Capture both sides of a comparison with the same build.

## Historical SQL checks

Existing SQL files were left unchanged. The test harness uses a fresh schema for each history and runs the upgrade twice. It checks the original table identity and all 125 migration hashes.

| Source boundary | Populated fixture and verified result |
| --- | --- |
| 025 | An old full supplier credit covers two units, preserves the invoice fiscal year and leaves 12,000 paise payable. |
| 032 | The original single returned parcel remains linked to the rejected claim with zero outstanding units. |
| 041 | The original proof becomes the delivery key with no fabricated credit hold. |
| 042 | The old shop hold becomes a two-unit allocation. The direct routed hold reserves credit without creating a physical pick. |
| 050 | Reversing the 3,011 paise credit preserves six journal entries. Only the 2,500 paise live note reduces the 20,000 paise invoice and its return capacity. |
| 057 | A missing supplier offset stops the upgrade and rolls back the new table. The balanced replacement keeps both purchase histories and their zero net adjustments. |

## Local verification

All 18 migration histories ran twice. The isolated runs passed 129 unit and tooling tests, 54 database integration tests and seven Chromium scenarios. The browser tests dropped the server response after credit-note submission and refund completion, then verified that each unchanged retry used its original command key. Six independent restores reproduced their reconciliation controls. The strict closing drill and local production-profile role checks passed.

These fixtures test specific upgrade contracts. They do not certify the completeness of real business records or replace accountant approval. Remaining manual coverage includes older warehouse movement and packing conversions, offline grant recovery and guest-payment history. No AWS resources or physical devices were used.
