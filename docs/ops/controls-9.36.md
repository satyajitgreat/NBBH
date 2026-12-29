# Family billing and administration · 9.36.0

These are historical 9.36 instructions. For the current sibling pickup, separate bag and refund rules use [guest service](service-9.37.md#guest-service).

## School orders

Choose a class and language, then **Include this set and choose another child** for up to five children at the same school event. **Review quote** shows each selection and the combined total. Matching editions and prices share an inventory line. A loose handover releases the selected SKU for every child on the order. Use separate orders for independent pickups. Withdraw and re-quote a combined set when its contents change.

A reviewer can choose **Approve with sealed bags** and enter one inspected bag per child in order. Each bag must belong to the event and match the approved recipe, edition and quantities. A sealed order requires the entire set of scans and all lines in one handover. Withdrawal, expiry and an approved disbursement release the applicable reservations. The order uses one payment and one invoice at first handover.

## Cash exceptions

The guest can request repayment for every uncollected item after payment. This invalidates the existing proof and pauses dispatch. The reviewer checks the original receipt and remaining items. Declining the request allows a new pickup code. After authorization a cashier verifies the recipient and receipt, records a unique disbursement reference and pays the exact outstanding amount. Refresh after an interrupted response. Check the case and journal before repeating a disbursement.

The refund debits Advances and credits Cash. It is included in the paying drawer's payout total and reduces school cash on the date paid. The guest can print the refund record. An original invoice, if one exists, remains attached. This workflow does not refund already released goods. Online provider cases and statutory tax documents still require separate acceptance.

## Administration

Use **Administration** with two independent administrator identities. The maker prepares one batch and another administrator compares it with source documents before approval. Approval posts the entire batch atomically. A rejected batch remains available as evidence. Make corrections to rejected inputs using a new reference.

* Directory edits retain the account code. Start with the current revision and keep the existing customer segment. Enter amounts as integer paise.
* Opening inventory requires a known SKU with an approved cost, no previous stock record or movement at that location and an exact quantity-times-cost total. Do not split an opening for a SKU across files.
* AR and AP require an existing customer or supplier. Use a globally unique source reference for each opening. Keep a source-to-reference mapping across all exports. The service cannot detect a duplicate given a new reference. These historical balances are kept separately from live invoices. Customer openings use available credit. Bank settlement rows must reference the opening item and cannot overpay it.
* Posting uses the current business ledger time. Use the controlled cutover date and independently reconcile the original trial balance, stock quantities, outstanding items and journal totals. Do not replay historical sales. The import covers stock, AR and AP, not a complete replacement for legacy database migration. There is no automatic undo for an approved opening.
* Use the current template for each CSV. Review invalid rows in the text editor before submitting. Limit each file to 500 entries. Save unfinished source worksheets privately. A reviewer should check all proposed changes and supporting documents.

**Access alerts** shows up to 200 unresolved denied operations. Five attempts for the same actor and operation in ten minutes raise priority. Unknown actors are grouped together. Reviewers cannot clear their own attributed alert. Findings are append-only. Server log failures, incident escalation, external notifications and independent archive retention require separate monitoring.

### Verify the source totals

Before submitting opening batches, run `node scripts/opening-review.mjs statement.json review.json stock.csv balances.csv` with Node 24. The statement must come from an independent trial balance. The following example uses synthetic paise amounts.

```json
{"source":"example-export","cutoff":"2030-01-01T00:00:00+05:30","locations":[{"location":"shop","stockUnits":2,"stockPaise":14000,"arPaise":4321,"apPaise":900}]}
```

The tool checks duplicates across files and per-location totals. It refuses to overwrite a report. A mismatch exits with an error. A balanced result is still a preview. Compare the input hashes with the retained export, verify each party and cost and run the actual migration rehearsal separately.

## Local tools

Run from the repository root with synthetic or approved local inputs. The tools never post transactions. Keep sensitive exports outside source control.

```powershell
python -B scripts/prepare-data.py sheet input.xlsx reviewed.csv
python -B scripts/prepare-data.py forecast weekly-demand.csv demand-review.json
powershell.exe -NoProfile -File scripts/read-scan.ps1 -ImagePath .local/scan.png
```

The converter accepts one plain worksheet with literal text and whole numbers. Optional `--mapping` accepts a JSON dictionary of source to destination headings. Use the resulting CSV in Administration or the catalogue staging screen after checking headers and values. Formula cells, merged cells and external workbook relationships are refused. This parser is not a malware scanner.

Windows OCR requires an installed recognizer language. It produces a review-only transcript and image checksum. Check each title, edition, quantity and amount against the scan. No OCR output goes directly into stock.

The dashboard shows gross issues recorded in cost history over three 28-day windows, weighted 3, 2 and 1. It excludes today and shows up to 500 series. The weekly export contains 24 consecutive seven-day windows, oldest first. Check stock-outs, missing cost history, holidays and changing booklists before relying on it. Missing activity is zero. Zero does not distinguish missing records from zero demand.

The optional offline forecast requires Python and scikit-learn (tested with 1.7.2). It compares a random forest with the last observed week using four held-out weeks, uses the lower mean absolute error and suppresses estimates below eight active weeks in the first 20 training weeks. The next-week suggestion never creates a purchase. Validate against real seasonal history before operational use.

## Acceptance still required

The local checks do not authorize a production start. Keep the API and database production guards. Obtain real migration dry runs, independent accounting approval, hosted identity and mail validation, protected backups and in-flight recovery, payment-provider commissioning or explicit exclusion, physical device and print checks, independent security review and a controlled pilot. See [release gates](../V9_PRODUCTION_READINESS.md).
