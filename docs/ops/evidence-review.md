# Evidence review and file intake

Applies to the 9.38.0 local candidate through migration 124. All review actions below require administrator access.

## Offline conflicts

1. Open **Staff access** and refresh allocations and conflicts. Check the staff member, location, allocation, reported receipt sequence, invoice and drawer. Verify receipt or stock evidence before taking action.
2. If the discrepancy needs independent investigation, enter an escalation reason and choose **Escalate for independent review**. Use an internal evidence reference. Keep passwords, customer details, payment credentials and codes out of the note.
3. Another administrator opens **Escalated and open**. The oldest open escalation appears first. An escalation can also appear under **Awaiting receipt or recovery** or **Ready for reconciliation**. The open count counts each conflict once. Search by the escalating administrator or any original conflict reference.
4. For an unposted sale, verify the original receipt and retry it on the paired device. For a missing device follow supervised recovery. Escalation alone leaves stock, cash, device and grant state unchanged. There is no automatic email or external notification.
5. After a matching invoice exists or the allocation has closed, the second administrator verifies the cash, stock and receipt records and records a resolution. The reporter and the escalating administrator cannot sign off. Resolved cases remain visible for 30 days. Review notes and the escalation remain in the database.

## Historical list and copy checks

1. Open **Stock control → Stock movement history**, enter the exact SKU and choose **Check published editions**. Identify the correct school, year, class, language and version. A superseded list is valid evidence for its own time. Check its successor separately.
2. Choose **Compare original list and physical copy**. Use the actual list page for its reference, title, edition, number of copies required and unit price in **paise**. Enter a separate copy reference and the edition printed on that copy. Keep the original evidence available for the reviewer. The system stores references and transcribed facts. It does not store an image or identify every copy in a bin.
3. The server compares those facts to the selected published line. It preserves the snapshot and flags differences in title, quantity, price, list edition or copy marking. Unicode text uses canonical equivalence. If the saved edition is missing, the record cannot pass verification. A match alone still awaits review.
4. A second administrator opens **Review catalogue evidence**, filters by SKU if needed and loads comparisons. Check the original page and the marked copy independently. Only exact matches may be verified. Decline a discrepancy with the follow-up reference. If the entry was transcribed incorrectly, create a new comparison. Use **All comparisons** to read previous decisions.
5. No observation or decision changes a published list, inventory, accounting, order or price. If a correction is needed, use the normal list approval or stock investigation workflow. An accepted comparison applies only to its referenced copy and page.

## Less common source files

The mapping preview reads files locally. Check the correct sheet, identifier columns, unit and first and last record before copying. Approval and posting are separate.

* **JSON Lines** accepts .jsonl and .ndjson, or multiple newline-separated objects detected in text. Include one flat object per nonblank line. Every row must use identical keys. Field order may change. Decimal strings and leading zeroes in quoted identifiers are retained. Nested values, duplicate fields, scientific notation and malformed final records block the whole preview.
* **Excel XML** accepts literal SpreadsheetML 2003 worksheets with one table per sheet. Explicit cell positions can leave blank columns. Use text for codes, dates and formatted amounts. Unrecognized processing instructions, formulas, hidden or merged cells, links, complex values and invalid cell positions stop import. Binary .xls and macro files require a trusted literal export.
* File limits include 4 MB, 100 columns and 5,000 data rows. Excel XML is limited to 30 worksheets and 100,000 cells including blanks. The preview reads raw data, without evaluating workbook formatting or calculations.
