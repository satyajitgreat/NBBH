# Printing and exception handling

## Families

Select English, हिन्दी or বাংলা on the bookshop or collection page. The selection also applies to documents opened from that page. Open the original cash receipt to see the amount tendered, change and net payment. A refund does not rewrite that receipt. The refund PDF shows the subsequent cash payments. Where a bill exists, it follows the refund pages and distinguishes handed-over, waiting and refunded items.

Use **Report a payment or pickup problem** to pause collection for review. Confirming cancels the current pickup code. Dismissing the dialog leaves the order unchanged. An approved refund requires a separate, current refund code. Never give the private recovery secret to a cashier. If the status is uncertain, check the existing order before another payment or submission.

## Staff

Choose **Print language** beside a counter receipt, cash receipt, return voucher, exchange receipt or family reconciliation PDF. English is the default. All seven PDF and twelve Excel downloads accept optional `lang=en`, `lang=hi` or `lang=bn`. Unknown language codes are rejected. Use the original receipt ID and appropriate access rights to reprint. PDFs include their fonts and require no external font service. The selected language changes the document labels. Recorded titles, monetary values, invoice numbers and machine identifiers retain their source values. Times shown on these receipts use India time.

Choose the same selector for requisitions and purchase orders, packing slips, picking lists, quotations, challans, settlement documents, the payment register, financial books, school registers, profitability and shift controls. Warehouse receiving copies still exclude supplier rates, invoice reviews and invoice amounts. Requisitions now print Hindi and Bengali titles and notes inline, including on English copies.

The selector also covers class labels and manifests, school receipts, bag and carton labels, the family reconciliation and shortage reports, and headings in dispatch, inspection and exception CSVs. On the fulfilment desk one choice applies to both the whole register and the selected class. Use English for integrations that read fixed worksheet names or headings. Operational identifiers, ledger account codes, audit evidence, raw status codes and supplied text stay as recorded. CSV import templates, weekly demand data for forecasting and JSON evidence retain their machine-readable keys. Browser printing depends on installed fonts and the printer.

The **Trade** statement download also has a language selector. The standalone HTML file uses the printing device's own fonts. Historical copies must pass independent review in every language. See [statement checks](party-statements.md).

In **Staff access**, filter offline conflicts by stage or search by staff, location, drawer, allocation, issue code, invoice or sale intent. Open totals cover all locations even when filters narrow the results. Resolved cases remain in this view for 30 days. An unresolved receipt without a matching invoice requires recovery or a verified retry before resolution. Unsent notes survive filter changes within the page but are not saved across sign-out or reload.

## Stock history

Look up the exact SKU in **Stock movement history**, then choose **Check published editions**. Each entry records one published list. A replacement shows the next edition, price and quantity or that the SKU was removed. Older records can lack a publication date or edition. Unapproved proposals never appear. Use **Load more list versions** for SKUs on more than 50 lists. Publication history alone cannot identify the edition of physical stock. For copy-specific comparisons and escalation steps see [evidence review](evidence-review.md).

## Local test scope

The service and finance browser suites check document language selection, protected statement downloads and cancellation of Hindi and Bengali dispute and refund prompts. Guest-service tests use a PDF text reader to verify multilingual cash amounts, refund pages, exchange evidence and repeated-page behavior. Test fixtures cannot establish paper width, printer drivers, actual barcode readability or acceptance of wording by native speakers.
