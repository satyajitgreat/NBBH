# V9.37.0 post-merge gap assessment

Baseline a76eb82. This is a focused review of the family bookshop, pickup desk, payments, reconciliation and release evidence. Earlier module progress tables include historical limitations. They do not establish which features work together today.

## Corrected locally

| Workflow | Failure found | Verification |
|---|---|---|
| Combined orders | The first child's list determined approval eligibility and search results for everyone. A quote could be stale for another child. | Curriculum tests replace only the second list, block approval and refresh both sets on the original order. |
| Payment exceptions | The cashier's ready count included reservations blocked by digital evidence. | Guest service tests check ready and all scopes before capture, during review and after verified reversal. |
| Collection | The main bookshop could offer a code during a dispute, show too many pending copies or offer single-list editing on a combined draft. | Service browser checks navigate between both family pages, including the dispute and completed refund states. |
| Stock and money | The report missed sealed stock, partial quantities and refunds posted under case references. | Guest service tests compare stock, sales, advances and refunds for repeated payouts and mixed allocations. |
| Cross-shift refunds | A signed selling shift could hide an unsigned refund drawer. | Family report test requires independent sign-off of both shifts before reconciliation. |
| Merchandise returns | The report gave a generic warning without showing which request needed attention. | Guest service tests check review, decline and exchange states, original ledger preservation and omission of private payout fields. |

## Financial follow-up

The family report follows returns through replacement invoices. Pending inspection, unsigned shifts and missing evidence are distinguished from fully matched entries. The original pickup totals and the net effect after returns are shown separately. See [family reconciliation](ops/family-bookshop.md).

[Party statements](ops/party-statements.md) now cover customer balances, supplier postings, split routed costs and setoffs, reversals, credit notes, approved directory revisions and supplier activity. Admin users can save a printable statement. Current closing balances are checked against open documents and advances.

All 14 local cold-copy fixtures matched their source reconciliation digests at migration 124. The controls fixture also restores an incomplete historical edition comparison and its independent rejection. This includes approved and rejected statement snapshots. See the postMergeRecovery section of the [local results](../evidence/v9-local-summary-9.37.0.json). These checks used disposable PostgreSQL databases and included recovery of the routed supply documents.

Historical copies now retain the statement, directory revisions and operational entries reviewed. The reviewer must use an independent register. The server checks both balances and the reconstructed detail before a historical copy becomes printable. The collection tests also interrupted replies after successful quote and submission writes, rejected obsolete consent from a second tab and recovered the submitted order from the main bookshop in Hindi and Bengali.

## Printing, exceptions and catalogue

[Printing and exceptions](ops/printing.md) covers Hindi and Bengali receipts, invoices, cash returns, exchanges and party statements. Dismissing a dispute or refund request leaves the funded order intact. The independent recovery rehearsal checks offline conflict filtering, unsent notes, closure, and an offline payment report without a second payment. Import browser cases exercised XLSX, JSON, XML, dBASE, DOCX, ODS, tab-delimited values and invoice correction.

SKU history now links current and replaced school lists to their published prices, editions and quantities. It distinguishes a removed SKU from one whose earlier edition is unknown. This does not create physical copy provenance.

## Additional local coverage

* The staff language selector covers all seven PDF and twelve Excel operations, class manifests and labels, family and shortage reports and human-readable CSV headings. The tests compare worksheet values, document permissions, original IDs, PDF text and disclosure of rates or seal data. See [printing](ops/printing.md).
* Statement tests freeze and independently verify 10,000 postings with the same timestamp, reject 10,001 without truncation and compare the retained rows against the original snapshot.
* The combined order rehearsal now replaces the second list and then the first while editing, rejects submission from the previous revision and checks that the two selection changes remain separate.
* Guest service tests exchange one collected item three times, retry each replacement and refund the last copy. The chain links invoice numbers without duplicating IDs or changing the original ledger.
* Catalogue imports accept declared delimiters, Hindi and Bengali headings and individual Indic price formats. Tests reject ambiguous headers, mixed digit systems in a single price and conflicting delimiters.

## Evidence and escalations

[Operator steps](ops/evidence-review.md) cover offline escalation, independent review of original school lists and marked copies, JSON Lines and legacy Excel XML. Escalation preserves receipt and stock restrictions. An observed edition can never fill in a missing publication record. Earlier migration 123 load results remain observations from that build.

## Local work still requiring coverage

1. Migration 123 preserves verified copies. For dates before the first saved copy, verify reconstructed totals and publisher corrections against original registers. Compare statement exports to representative accounting data.
2. Hindi and Bengali collection tests cover an unavailable update feed and failed order retrieval on reload. Review wording with native speakers, exercise long mixed-script records with the intended printer settings and confirm staff acceptance.
3. The two-hour synthetic run passed all latency targets and reconciliation. Repeat with representative records, durable storage, site networking and the intended peak mix before sizing production. The comparison and restart results are in [performance measurements](V9_PERFORMANCE_REPORT.md).
4. Confirm the supported formats with actual supplier exports and review escalated cases with staff. Check catalogue evidence against original pages and marked copies before accepting historical provenance.

## Acceptance still required

Production remains on hold. The [release gates](V9_PRODUCTION_READINESS.md) require hosted deployment and restore evidence, real payment and notification delivery, independent audit retention, physical device and peripheral trials, approved opening records, realistic OCR and seasonal data, and accounting and business sign-off. Local fixtures cannot establish these outcomes.
