# V9.38.0 accounting, amendments and cancellation review

This follows the [finance review](audit-v938-finance.md) on the working tree based on 34cc1e4. Production remains on hold.

## Accounting and posting

- Accounting, bank corrections, mapping, costing and commission forms retain an unchanged command's key after a lost response while mounted. An absent review decision no longer defaults to decline. A changed request or version uses a new key.
- Refreshing the bank desk checks selected journals against their original available amounts. A changed or missing journal prevents submission. Removing a journal clears the portion typed for it. The server still checks allocations against live balances under the bank lock.
- Switching a voucher between payout correction and recovery clears the previous draft. The posting path rechecks that the submitted revision points to the same active payment or receipt. Reconciliation checks the chain of approved replacements, original transfer authorization and proof.
- Financial books use exact intermediate arithmetic for opening and closing balances and aggregate totals. The regression fixture posts two offsetting entries over a large opening. The visible balance and workbook preserve paise. Workbook amounts of 15 or fewer paise digits stay numeric. Larger amounts are decimal INR text to avoid spreadsheet precision loss.

## Historical evidence

The review traced pickup cancellations through SQL 011, 012 and 102, bank claims and changes through 046–051 and the later bank views, and commission payments and recoveries through 054–056. Existing SQL files remain unchanged.

- The 011 fixture keeps a cancellation with no approval request, its zero outstanding balance and its cash refund. Such a record with the historical marker is reported separately as `legacy_cancellations`. It blocks strict cutover. Staff must preserve the evidence and escalate for accountant review. No approval is inferred.
- The 046 fixture verifies that the pre-allocation bank match retains the full 7,301 paise, its legacy link, original account and rail, zero fee and zero unclaimed balance.
- The 054 fixture preserves the original case of the payment proof, its uppercase reservation for duplicate detection, the original journal and the paid amount.
- Ordinary reconciliation now detects broken bank mapping approvals and revision history, incorrect claim membership or portions, invalid match reversals, and detached or duplicate cancellation journals. Strict cutover additionally requires clearance of open bank rows and journals, mappings and corrections, deposit decisions, accounting requests, commission payments and amendments. The existing supplier-specific bank comparison remains separate.
- Recovery comparison expanded from 157 to 185 tables. Use the same build for both snapshots and refresh comparison evidence.

## Local checks

The local run used synthetic PostgreSQL records and loopback Chromium sessions. It covered 129 unit and tooling tests, 10 accounting tests, 11 bank amendment tests, 29 profitability tests, eight pickup tests, seven supplier settlement tests, ten accounting browser scenarios and 18 profitability browser scenarios. All 12 upgrade histories ran twice and retained the 125 migration hashes. The strict closing drill caught pending decisions and synthetic broken histories, including a declined mapping and skipped revision. Five database restores reproduced their controls. Local production-profile role and TLS checks also passed.

The review is scoped to these paths. Remaining manual coverage includes the customer document reversal and credit note conversions, supplier dispute histories and other older SQL branches. Real records, accountant approval, external services and physical hardware remain outside this evidence.
