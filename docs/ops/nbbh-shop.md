# NBBH pilot for nbbh.shop

Use synthetic records for V9.38.0. Follow the [local setup](../../README.md#run-locally) to install dependencies and start PostgreSQL. The runner applies the full schema through migration 126 before starting the matching API, worker and web apps. Keep the local database, demo credentials and recovery secrets private.

## Register publishers and books

1. In **Administration → Imports**, open **Publisher directory**. Check the code and name. An administrator can download the full CSV template and choose a UTF-8 file or paste CSV. A title list from a non-administrator uses four columns and requires an existing publisher.
2. The full header is `skuId,title,pricePaise,publisher,publisherName,category,costPaise,barcode`. Enter one row per title. Use `books`, `notebooks` or `stationery`. Enter positive whole paise and keep barcodes as text. For a book listed at ₹150 and purchased for ₹95, enter 15000 and 9500. Keep the supplier code consistent with purchase orders and statement entries.
3. Stage the file. Review the proposed publishers, any code collisions, list prices and costs. A second administrator who did not edit the batch must verify the source and publish the current revision. Publisher registration and title publication succeed together. No books enter stock at this step.
4. For titles originally entered with only four columns, submit a separate full file with the same SKU, title, selling price, publisher and category. The completion process only accepts unused records with both cost and barcode missing. It cannot change an existing valuation. A published title needs a cost before staff can add it to a new booklist.
5. Use a published SKU in **Booklists** or a purchase order. Receiving staff can check the printed code against the approved purchase lines before counting cartons.

## Register a school

1. In **Schools → School setup → Add school**, enter the campus name and a unique, permanent location code. Enter the agreed commission percentage on books and the fixed expense in rupees per family order. Enter zero explicitly where applicable. Use a reference the reviewer can check. Avoid recording private personal details.
2. A second administrator checks the code, campus and agreement, then approves or declines. A proposer may withdraw a pending request. Approval adds a school with public intake paused. The terms apply to collections, with the expense posted once on the first collection and commission on each collection of books. A positive initial commission is recorded as a books-only agreement. Use the independent agreement revision process to change terms. Migration 119 carries forward eligible approved school terms without posting historical fees again.
3. Use **Booklists** to propose the class, languages, edition and quantities. Arrange a separate review. Refresh **School setup** after approval. Use **Staff access** to assign staff at the exact school code. An invitation alone does not count as an active staff member.
4. For bulk deliveries assign WAREHOUSE staff at the packing station and at a different receiving site. In **Packing & dispatch → School receiving points**, propose the destination and get independent approval. Use **Carton sorting** to assign a shelf to the published class. Family intake can remain paused throughout.
5. To take family orders, staff the school with a REVIEWER, CASHIER and PACKER and publish at least one list. Enter a reason and open family orders. If a required role loses coverage, the school disappears from new family searches and orders until coverage returns. Choose **Pause family orders** to keep intake closed after coverage returns. Complete existing approved and paid collections with authorised staff.
6. Schools present before this upgrade continue to use **Stock control → School intake** with their existing rules. Before a pilot, check each existing school's assignments, terms and public availability independently.

## Family collection

1. Search the family shop by school, title or language, or filter by school and class. Open **View set** and check the school, year, section and languages. Only current published booklists at open schools are shown. Confirm ambiguous lists with the school.
2. Check the edition and quantity. Optional items start off. Use **Add** for extras or **Remove** for a title you already own. The estimate covers all selected copies. **Review quote** opens the ERP quote. Save your order reference and private restore secret separately. A quote does not reserve stock.
3. Submit the reviewed quote. A school reviewer may request changes. Read the difference and consent again before approval. After approval, the order shows the hold deadline. Choose cash at pickup and pay the cashier at the school.
4. Collect packed items with a pickup code. For a partial collection, generate a new code for the remaining lines. Print the collection summary if needed. The summary omits private codes.
5. To reopen an order on another device, choose **Find my order** and supply the reference and secret. Recovery replaces the secret and cancels the old pickup code. Save the new secret. If you still have the order open in an authenticated session, **Need a new restore secret?** can issue a replacement. Clearing the device signs out the current family session for all its orders. Without either a saved secret or an active session, there is no self-service reset.
6. To combine up to five sets at the same school, open **Combined child orders, receipts and refund help**. Select each set and choose **Include this set and choose another child** until the last set. Choose optional items separately for each child. Review the combined quote and each subtotal. For a separate order, select **Switch or add order**. Save the current reference and secret, then select **Start another order**. Use the school, class, languages and last eight characters of the reference to pick the right order. A family can create up to three open requests before payment. Only paid orders can produce pickup codes.
7. **Find my order** shows open and recently finished orders on this device. Recovery from the main shop adds one selected order to the current family session. On the separate collection page, **Recover order** starts a new session. Save every restore secret first. Siblings’ orders stay on their original devices. Use **Clear family session** before sharing a phone. This removes access in every tab for the current session.

### Staff pickup queue

Administrators can publish pickup details and share QR links in **Schools → Family bookshop**. See [the family bookshop guide](family-bookshop.md) for access, language support, checkout simulation and reconciliation.

Choose **Sales → Orders** at the school. **Ready for my desk** shows the work your role can perform. Search using the last eight characters of an order reference, a language, section or year. Filter by class and check the full reference before acting. The counts apply to the current filters. The queue displays up to 20 orders per page. Switch to **All open orders** to see why a family is waiting.

The reviewer claims a submitted request, then checks the items. Only the assigned reviewer can approve it. Cashiers see a payment task after the family chooses cash during a valid hold. Packers see paid sets first. After packing, ask the family to generate their pickup code. Enter it only in the pickup code field. Tick the titles being released, checking all copies and editions. The next partial collection requires another code.

### When the school changes a list

Publishing a replacement stops approval of earlier quotes, even if the amount is unchanged. In the family order, select **Choose updated booklist**. Check the class, section, languages and each edition again. Review any optional titles again before submitting. Your reference and saved restore secret remain valid. The earlier consent stays in the order history.

The review desk flags affected orders in **Pickup queue**. Wait for renewed family consent before claiming the new request. An existing approved hold keeps its original deadline and editions. Confirm these with the family before payment. To switch to a different list before paying, withdraw the reservation and create a new order. A paid collection follows its recorded items.

## Receiving and short supply

Follow [Carton sorting](carton-sorting.md) for LR registration, counting and bin scans. A bin is an additional packing target. It must already account for stock held at the school.

**Deliveries → Update carrier arrival** accepts revised arrival times for unchecked loads. The forecast uses the latest open LR estimate when it is later than the original PO date. Check the **Carrier arrivals** tab for the original estimate, current estimate, reason, and unchecked carton count. Strict dock clearance also requires every carton to be checked and all accepted stacks to be placed.

**Carton exceptions** tracks excluded copies from the initial count through a signed handback or a verified recount. Review the open pieces and decision history in the two carton tabs in the finance workbook. Run `node scripts/reconcile.mjs --require-dock-clear --require-bank-match` to require both physical clearance and a bank match. A balanced account can still have damaged copies on the review shelf.

**Shortages → By school and class** shows what can be covered for each bin. A single copy goes to one target, prioritising the earliest pack date and then the bin code. Assigned copies include items sent onwards. Coverage adds the available carton and shelf copies. The forecast then adds approved purchase and transfer quantities due by the packing date, using India calendar days. It uses the earliest shortage across the required titles to determine how many complete sets are possible. If 10 of 30 pupils lack maths and 5 also lack a reader, the bin has 10 sets at risk. Check actual seals and receipts under **Packing & dispatch** and **School receiving**.

**By publisher** always covers the entire receiving site. Compare late deliveries and pending orders before creating a draft. The server recomputes each shortage, subtracts other inbound copies and unexpired drafts, and enforces the proposed arrival date. Reduce a quantity or set it to zero to skip a title. A different administrator approves the draft in **Stock control**. No order is emailed or sent automatically. Confirm carrier dates and physically isolate damaged copies.

**Stock control → Purchase orders** checks school demand again at approval. If new arrivals, booklist changes or other requests reduce the need, review the quantities in Shortages. The creator can withdraw an obsolete draft and another administrator can decline it. Use **Close unapproved draft**, record the reason and verify the updated quantities. Each closed reference stays in the history and cannot be approved. Create any replacement with a new reference. This applies only before approval.

## Authorise each school's receiving points

In **Packing & dispatch → School receiving points**, propose the staffed locations for one school. Have another administrator check the instructions and approve the list. In the 115-set training exercise, choose only LV-CAMPUS for Lakeview School and RV-CAMPUS for Riverside Academy. The migration leaves every school unconfigured. Enter and verify mappings before dispatch. See [school fulfilment](school-fulfilment.md) for route changes, pauses and open replacements.

## Android counter returns

At the warehouse use [independent physical counts](booklists-and-packing.md#blind-physical-seal-counts) under **Stock control**. Each observer scans bag labels and separate security serials. The final result identifies bags to inspect without disclosing the recorded serials. Reconciliation checks `blind_count_drift` and requires a fresh matched count after a discrepancy or seal change during counting.

Update the phone and server together. A phone with an older build must finish synchronising any outstanding receipts before upgrading. Preserve its app data. Old builds cannot confirm a new return of an unopened bag.

1. Check each offline sale before confirming cash and handover. Changing quantities or scanning an allocated title or bag clears the previous tender. Enter the cash again. Check copies, set savings and change before confirming. Wait for the saved receipt. If the allocation is paused, set the books aside and check the queue before trying again. Sync every receipt and compare the physical count to the remaining allocation.
2. Count each loose line and each leftover line from an opened bag, including zeros. For an unopened bag, enter the physical bag ID once and check the seal is intact. Enter its separate serial when one was issued. Only the most recent independently recorded serial matches. A batch can contain a sampled bag and other bags without a recorded serial.
3. Keep a damaged bag aside for inspection. A rejected return leaves the allocation reserved. If the phone loses the response, choose **Retry stock return** to replay the saved request. A definitive count or seal rejection allows fresh entry.
4. If an account is revoked, open **Staff access**. Reconstruct the unsynced receipts first. Enter ID and seal observations only for bags remaining intact after all those sales. Another administrator checks the cash, copies, receipts and observations before closing the allocation. If older pending evidence lacks a required observation, decline it and resubmit after a physical check.
5. In reconciliation, `offline_seal_matches` counts confirmed serials. `offline_bag_only` counts physical bag ID observations without serials on file. `offline_return_drift` must be zero. Closed allocations from before migration 112 are excluded from these new requirements.

## Check school receipts, returns and incoming stock

Open **Finance → School deliveries and stock**. The figures cover recorded dispatches across all locations. They start when a bag leaves its school packing station. Compare the result with the planned quantities under **Live workflow** before declaring that an entire order has shipped. A school can acknowledge every dispatched set while some planned sets have yet to leave.

- **School handover** counts one original set per first dispatch. A rejected bag still needs a return and replacement. In the 115-set rehearsal there are 119 attempts, 4 rejections, 115 acknowledged sets and 115 verified seals. The 4 replacement receipts are included in the 115. Follow **Receipts by school and class** for the breakdown.
- **Returned books** tracks physical copies still in quarantine, missing or under inspection. Any linked publisher claim stays open until its decision is complete. These controls stay separate from the school receipt.
- **Incoming cartons** tracks unchecked cartons, pieces awaiting placement and exceptions. In the exercise, two extra torn copies on carton 2 of LR EC-KOL-2048 still need independent review. Record a handback or recount only when staff have the corresponding evidence.

The workbook's **Control** tab includes the same totals under `physical.`. Use **Transfer history** for onward movements between sites. Use the command below to require verified school handovers, resolution of linked returns and a supplier bank match. Add `--require-dock-clear` to require a clear receiving dock as well. Each requirement applies to the entire database. A mismatched report fails even without optional flags. A bank match alone does not settle a separate payable.

```sh
node scripts/reconcile.mjs --require-school-clear --require-bank-match
```

## Supplier settlement

**Finance → Download Excel** keeps the physical delivery register separate from sales. In **Delivery by class**, dispatch attempts equal rejections plus sets in transit plus acknowledgements. Verified seals and acknowledged replacements are subsets of acknowledgements. **Transfer history** links a replacement to the rejected reference, records the class actually sent and shows any expected class separately. Only the seal check result is exported. Weekly school sales append extra class labels after the existing columns.

1. Check the purchase invoice, publisher credit or replacement and remaining balance in **Supplier ledger**. For the example below, the ledger defaults to rupees. Enter `190.00` and verify that the preview shows ₹190.00 and 19,000 paise. The CSV uses `19000`. Follow the [supplier balance procedure](purchasing-and-counts.md#supplier-balances). Reviewers must use a different account from the proposer. Record payments only against evidence. This ERP does not instruct a bank to transfer funds.
2. In **Bank reconciliation**, import an INR debit extract in the exact column order below. Use a unique statement reference. Do not upload a complete bank statement or any account credentials. Use up to 200 rows. Dates are YYYY-MM-DD in IST and amounts are whole paise. Enter the ERP publisher ID. For a payment, include the matching invoice reference. Quote a list of invoices containing commas. Leave the final column empty for an advance.

```csv
date_ist,reference,counterparty,direction,amount_paise,currency,invoice
2026-12-26,DEMO-SUN-0190,SUNRISE,DEBIT,19000,INR,INV-SUN-101
```

3. An administrator other than the importer and payment proposer checks the journal, amount, supplier, invoice and reference. If dates differ, verify the reason. A decision records evidence. It cannot create another payment. An incorrect unreviewed line can be voided independently, then reimported under a new statement reference. Reviewed lines and review notes are retained.
4. Search the statement history with **Include reviewed lines**. Global totals stay independent of the search. **Finance → Download Excel** includes supplier balances, statement evidence and unmatched payments. Monetary columns labelled INR use rupees. Fields ending in Paise on the Control sheet use integer paise.
5. With the environment configured for the intended isolated database, run `node scripts/reconcile.mjs --require-bank-match`. Require zero differences, no open bank or UPI statement rows, no unmatched journal balances (including partial allocations), no unmatched payments, no unresolved debits and a valid ERP reconciliation. Ordinary reconciliation reports unmatched bank items without requiring the bank statement to be complete.

For a split purchase, use the exact **Payment invoices** shown on the supplier entry. Additional matched invoices can change the purchase balance without changing an earlier payment. In the workbook, **PROPOSAL** means the invoice list was saved at entry. **REVIEW** means an earlier bank decision agrees with the ERP invoice history. **MIGRATION** means the invoice list was captured during upgrade and needs checking against the original voucher. The system never uses the bank description alone as invoice evidence.

## Host configuration and release

### Verify an empty installation

In a clean disposable Linux test image, run `APP_ENV=test bash scripts/identity-test.sh empty-shop` to build and start the unseeded rehearsal. For manual setup, use a separate, disposable `nbbh_test` database, with no fixtures or existing staff. The test refuses an occupied database. Set `APP_ENV=test` and a random 32-byte hex `NBBH_TEST_MFA_KEY` for both the test and API. Use the normal build, run migrations without `--seed`, then start the test API and worker. Run `node --test tests/empty-shop.mjs`. This standalone check uses an in-memory mailbox and creates temporary users with two-factor authentication. It exercises school and publisher registration, a class list, a two-copy carton, one sealed school handover, one family collection and a simulated ₹190 supplier settlement. It requires a clear dock, school acknowledgement and a bank match at completion. Keep the regular seeded test environment separate.

### Booklists and returning bags

Use a current booklist for ordinary packing. A replacement for a rejected bag follows its recorded edition, even when the school has since changed its list. Verify the original claim and seal before dispatch. Count the replacement once on final acceptance. Keep unresolved torn copies at the receiving dock out of available stock.

### Moving between Windows and Linux

Run `node database/run.mjs` with the correct environment and an isolated copy of the database first. The runner checks every applied filename and checksum before executing any pending migration. SQL uses canonical LF line endings. The runner recognises specific historical Windows checksums for 001–073 and 106–113. It validates complete applied prefixes before moving receipts, preserving the recorded hashes. On the warehouse branch, 039–042 move to 062–065 and 043–054 move to 106–117. On the parallel bookshop branch, 066–082 move to 106–122. Migration 118 corrects incoming quantities and dates. Migration 119 carries approved school commissions into accounting. Investigate any missing or changed file against the exact source revision before proceeding. Never edit the migration history to clear an error.

The source manifest includes a migration digest of the ordered filename and canonical checksum pairs. Use `node scripts/generate.mjs --check` to check the API client, contracts and screen list. For reconciliation set both `APP_ENV` and the matching database target. A logical restore into `nbbh_recovery` uses `APP_ENV=recovery`. A physical copy of the isolated `nbbh_test` cluster still uses `APP_ENV=test`.

### Web hosts

Only nbbh.shop is in scope. The planned customer host is `nbbh.shop`. The staff site uses `staff.nbbh.shop` to keep staff access separate. The staging names are `staging.nbbh.shop` and `staff.staging.nbbh.shop`. The deployment tools and hosted database startup validate this pairing. Counter preview builds use the staging staff host. Production builds use the production staff host. The disconnected container test uses reserved .invalid fixture names and a loopback database. These settings do not configure live DNS.

Use the [Compute Engine guide](gce.md) for the proposed single-server deployment. It uses separate database roles over a local socket and a private staff invitation handoff. The older AWS workflows are separate and should remain disabled for this rollout.

Production stays on hold. Complete the [readiness checks](../V9_PRODUCTION_READINESS.md), including independent staging and recovery evidence, staff authentication, TLS and physical scan testing. Do not use test logins, local bridges or training statements for a real deployment.
