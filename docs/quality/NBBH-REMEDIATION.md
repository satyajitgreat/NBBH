# NBBH ERP 9.38.0 follow-up

These changes follow the [28 December audit](NBBH-REVIEW.md). They keep the release on hold. No schema update is required.

## Returns at the counter

Open **Trade → Customer receipts and credit notes → Returns, refunds and reversals**. **All accounts** shows the review queue without requesting eligible books. Choose a school or bookseller to start a return. For more than twenty eligible invoices, search by reference or SKU. Use the page buttons to browse.

The form keeps the original invoice visible while staff search. A change to the eligible units, value or return terms requires a fresh count. Changing accounts clears the draft. The server still checks the invoice, quantities, return policy and independent review.

The portal requests the selected account for customer actions and settlement documents. The API matches the debtor exactly on both reads. Older clients that omit the filter still receive global review results. Large accounts can still return many eligible lines. Measure response sizes with seasonal data before setting per-account capacity limits. See [ADR 097](ADR-097.md) and [ADR 100](ADR-100.md).

## Integrated controls

The combined release keeps the statement preview tied to the exact saved report. On the mobile counter, a declined checkout survives a restart until staff verify the status and record the cash return. An uncertain checkout retains the original instruction for retry. The banking rehearsal runs only in the disposable test workspace.

The [family review report](../ops/family-bookshop.md#reviewing-historical-pickups) identifies inconsistent access history and incomplete sibling pickup evidence. Strict reconciliation blocks unresolved cases. No data repair runs automatically. The current recovery comparison covers 280 tables, including child handovers. The 77-table and 86-table results refer to earlier snapshots. See [ADR 098](ADR-098.md) and [ADR 099](ADR-099.md).

## Recovery evidence

Run `./ops verify --env test` in a dedicated, disposable Linux checkout before `./ops restore-drill --env recovery --release <id>`. Keep the demo and working records separate. The first command records the source digest after the worker drains. The second requires that evidence and compares the restored rows as well as the full report. Run verification again if a pre-change report has only totals. Keep earlier evidence paired with its original verifier. See [ADR 096](ADR-096.md).

The drill uses the same local workspace lock as verification. A match establishes agreement for the covered synthetic records. Financial clearance separately requires the real statement and supplier evidence and strict reconciliation.

## Local verification on 28 December 2026

| Check | Result |
| --- | --- |
| Windows regression suite | All 214 tests passed on Node 24.18.0, including 17 Eastern Carrier checkpoints and 115 acknowledgement receipts. The server, worker and staff portal passed TypeScript checks. Generation, handoff and Git whitespace checks passed. These local results do not replace the hosted workflow. |
| Ubuntu checks | All 15 tests in `tests/audit-inbox.mjs`, `tests/guide.mjs` and `tests/cutover.mjs` passed on Node 24.24.0. They include the durable alert, archive and private socket cases skipped on Windows. The seven cutover tests overlap the Windows run. Bash syntax checks passed for `ops` and `scripts/restore.sh`. |
| Two-school PostgreSQL fixture | The first account returned all 65 confirmed invoices. The second returned one. The unconfirmed invoice was excluded. A pending return appeared for its own account and the all-school reviewer. The transaction rolled back. |
| Staff form in Chrome, 390 pixels | The actual settlement component with simulated network responses handled 121 invoices, changing pages, filtering by SKU, a hidden change, a closed return window and clearing the draft on an account switch. The original invoice remained A-121 even with a search for A-001. Uncertain payment retries reused their original instruction. |
| PostgreSQL 18.4 logical recovery | A fresh custom dump of the isolated test database restored into a separate loopback cluster. All 284 public tables matched by row count, totalling 13,102 rows. The full reconciliation report and record digest across 77 tables matched. A wrong digest and a changed receipt operator in a temporary copy with unchanged count and amount both failed verification. The extra cluster was stopped. |
| Financial status | No pending outbox events. The fixture still has 61 unmatched bank entries and five unreconciled supplier payments. These are synthetic test cases. They say nothing about the shop's actual balances. |

The logical restore tests the verifier with a fresh database. The stopped-cluster shell rehearsal and production backup procedure still require separate runs. The component check does not cover sign-in or the full portal integration. Complete the [release checks](NBBH-REVIEW.md#release-conditions) on the exact candidate before rollout.
