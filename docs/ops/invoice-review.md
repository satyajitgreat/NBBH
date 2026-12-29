# Local invoice checks

The supported template is an upright NBBH A4 invoice with eight printed item lines, fixed columns, whole-rupee amounts and a final total. Other layouts, handwritten forms and blank registers need separate review. Do not post OCR results.

## Prepare a page

Use Windows PowerShell 5.1, Windows OCR, Python with pdfplumber and Pillow, and Poppler pdftoppm on PATH. Work on approved local copies and use a new private output directory outside Git. Keep the input unchanged while running. For unfamiliar documents use an isolated workstation.

```powershell
python -B scripts/invoice_pdf.py input.pdf private-review
python -B scripts/invoice_pdf.py input.pdf private-image-review --force-ocr
python -B scripts/invoice_ocr.py page.png review.json
python -B scripts/benchmark-pdf.py input.pdf 2400
```

PDF preparation uses the embedded text when the layout and numeric checks succeed. A page that fails those checks is rendered for Windows OCR. Each page has one transcript source. Image-only mode always renders and does not read reference values to infer figures. Direct PNG or JPEG input needs the 2400-pixel tall template. Check the reported page count against the original. Abandon any partial output after a failed run. Never assume an unsupported page is empty.

The second image pass segments the amount column, repeats each digit strip and checks that both halves agree. This checks recognition consistency on the same pixels. It does not provide independent samples. A missing percentage can be proposed only when three repeated crops agree, the printed quantity, rate and primary amount agree with that percentage, and the first pass saw an empty discount column. Check every SECOND_PASS_DISCOUNT and DISCOUNT_CONFLICT warning against the original. A separate crop checks an ambiguous identifier prefix. The proposed transcript retains warnings about disagreements. The original reading remains available. Arithmetic can select between observed amounts and never fills a missing amount by calculation.

## Review in Administration

Open **Review invoice OCR** and choose one UTF-8 page JSON. Duplicate field names and fractional readings are refused. Use the original scanner output and correct individual fields in the review screen. Compare the source document, both transcripts, the identifier, all serials, quantities, rates, discounts, amounts and totals. Differences below one rupee are flagged for review. No rounding rule changes the ledger. Re-scan or review manually if serials or printed totals are unreadable. Enter corrections and verification notes. Download review notes saves the original fields and edits locally when sums match. Files contain private invoice information. Clear the tab when finished. This export has no approval authority.

## Score new samples

Run `python -B scripts/score-invoices.py cases.json`. Each entry of the JSON array contains scan (the prepared page), label (independently transcribed values) and optionally notes (downloaded review JSON). The label needs the corresponding sha256, eight rows with integer quantity, rateRupees, discountPercent and amountRupees, and total with quantity and amountRupees. Output separates matches, errors, abstentions and manual changes. Exit 2 indicates imperfect numeric pages or newly introduced errors. Preserve the original scans and independent sign-off separately.

## Operator reports

For a local, recovery or test database configured using APP_ENV and DATABASE_URL, run the following with a read-only operator account.

```powershell
node scripts/operating-review.mjs weeks weekly.csv 2026-01-01 shop
python -B scripts/validate-samples.py seasonal weekly.csv review.json
node scripts/operating-review.mjs bank exceptions.json bank.json
```

Replace the cutoff and location with verified values. The cutoff is exclusive in Kolkata time. The 104 seven-day windows include positive cost-history issues only. Missing activity is zero. Confirm coverage and stockouts before forecasting. Files with nonstandard identifiers are refused.

The bank input is a JSON array with one record per settlement containing settlement, bankReference, feePaise, netPaise and paymentIds. Use the full payment evidence scope. Compare confirmed gross to the bank net plus fees. Duplicate references and payment IDs are refused. Use the same conflict and expiry checks as the payment desk. Missing payments, disputed captures, unsettled attempts other than failed-only payments, reversals and differences keep review open. This report reads the local simulator's evidence and never funds orders, maps bank accounts or posts fees.
