# Navin Bharati Book House • Carton sorting

NBBH staff web app · V9.38.0 · synthetic records only · production remains on hold. Use the complete schema through migration 125 with matching services.

## Pilot at one receiving site

Keep the entrance clear. Mark an **unchecked** area by carrier and LR, one **counting table**, a separate **review** shelf, a **general stock** shelf and numbered school bins within easy reach. Put the school, class, language choice and bin code on the front of each bin. Use a trolley for shelf runs. Keep at most one open carton per counting table. Keep the label with its books until every piece has been placed or isolated.

Start with one school, two classes and a shared title. Use a mock delivery of the same size and contents for manual and guided trials. Record labour minutes from unloading to the last placement, total touches, time to locate one title, incorrect placements, unexplained copies and unreceived cartons. Compare the results before expanding. Rehearse a missing carton, a wrong edition and a duplicate scan. Stop the trial and recount if the physical counts and the application disagree.

## Before the truck arrives

1. Publish the correct school booklists in **Booklists**. Check the academic year, edition, language combination and number of copies in each set. Give distinct editions distinct SKUs. The app matches the catalogue SKU. Warehouse staff must also check the printed edition.
2. As administrator, open **Carton sorting → School bins** and choose the receiving site. Enter the number of *additional* sets needed after accounting for stock already with the school, usable packed sets and prior commitments. Give each booklist a separate label and pack-by date. For example, A-05-H is School A, Class 5, Hindi. Reuse one bin for the same variant across publishers. The pilot has one fixed target per booklist version and receiving site. Include any optional items on that approved list when planning full sets.
3. Check **Shortages → By school and class**. Quantities reflect the booklist multiplier. The system assigns every shared copy only once. It uses staged copies and then available loose copies, and subtracts only incoming balances dated from today through each deadline. Late and extra supply remains visible for follow-up. Check the PO and carrier dates before planning. Open **By publisher** for site-wide demand. Compare this with Restock before you buy. An administrator can prepare a draft for eligible lines here and another administrator must review the terms in **Stock control**. See [the pilot guide](nbbh-shop.md).
4. Ask the publisher to quote your PO, number each carton and enclose an itemised slip when possible. Once they dispatch, use **Deliveries** to record the transporter, lorry receipt (LR) or consignment number, PO, expected arrival, carton count and depot pickup or delivery. For an Eastern Carrier pickup, compare the LR and physical count at the depot and keep each LR together in transit. Record the carton receipt in the app only after counting at your warehouse. No carrier account is connected.
5. Open **Labels** to print QR labels for bins and unchecked cartons. If the publisher supplied no carton numbers, label each carton once on arrival. One LR can cover multiple POs. Register the count for each PO separately. One carton in this pilot belongs to one PO and may contain many different titles. Put cartons mixing purchase orders aside for a supervisor. Never invent a PO, carton or receipt to force a match.

## When a carrier changes the date

Open **Deliveries → Update carrier arrival** on the correct LR and PO. Record the revised future time in IST and the source. Read the updated forecast in **Shortages**. You can replay changes under **Live workflow**. Only unchecked consignments can be rescheduled.

Without a title-by-carton manifest the system conservatively uses the later of the PO date and the latest unchecked carrier arrival for that PO. It counts the outstanding PO quantity once even when several LRs or cartons are open. When a load is fully checked its date stops affecting the remaining balance. An overdue PO or a delay beyond the packing deadline still needs a buyer to follow up.

## At the counting table

1. Sign in as a warehouse worker assigned to the receiving site. Compare the LR, PO and carton number. Choose the carton under **Deliveries** or scan its QR. This step alone does not receive any stock.
2. Group identical copies within the carton. Scan one barcode per stack or type its SKU and enter the combined usable count. Review the title and edition. Re-entering a line replaces the draft count. Leave missing titles blank.
3. Physically isolate damaged copies, wrong editions and excess quantities on the review shelf. Enter an identifying note and total excluded pieces. A carton with exceptions only can be checked with no stock receipt. Record the claim separately with the supervisor. Exceptions are a record of excluded pieces, without automatic return or credit. The count of unchecked cartons is not proof of a loss.
4. Check the counts before confirming. A confirmation posts the usable lines through the existing goods receipt and places available copies on hold. Existing prepaid obligations take priority. Never use the ordinary receipt screen for the same goods. On a lost connection, keep the form open. Refresh the desk and inspect the carton and receipt reference before retrying.
5. In **Sort stacks**, move the exact quantity shown into the indicated school bin, verify the edition, and scan or type the physical label to confirm. Smaller partial moves are allowed. Earliest packing date wins, then bin code. Place unused surplus on the general shelf and confirm it. A wrong bin or stale allocation is rejected. Check the physical position before retrying.
6. **School bins** displays the minimum complete sets possible from the components actually in that bin. These are unsealed copies. The same copies cannot be sold or counted again as free stock. Use **Send to school** for a transfer of a staged SKU. A different receiver acknowledges it in **Stock control**. Only then use the existing **Packing bench** at the school location. For a wrong placement or local packing at the same site, use the documented shelf release with a reason and check physical availability again. A replaced booklist blocks new placements and dispatch for its old bin.

## Clearing the review shelf

1. In **Carton exceptions**, match the LR, carton, PO and original description to the pieces on the review shelf. Sign in as the warehouse worker at that site. Keep replacement deliveries on their own receipt and avoid counting them as recovered stock.
2. After a physical return to a carrier or publisher, enter the handback reference and actual quantity. If only part of the lot went back, leave the rest open. Confirmation changes neither inventory nor the supplier account. Record any commercial claim separately.
3. If a recount discovers usable, unreceived copies, choose the exact outstanding edition and record the recount sheet. Finish checking all registered cartons for that PO before approval. The PO must still have sufficient balance. Use the normal return workflow for items that were already received.
4. A manager at the site or an administrator who did not file the original report or the proposed outcome checks the evidence. Declining leaves the issue open. Approving a recount posts one goods receipt, updates stock and applies normal purchasing rules. Check reservations before moving the available copies from the shelf into school bins.
5. Select **Include resolved reports** to inspect decisions. The finance workbook preserves the original count separately from approved returns, recount receipts and open pieces. If the evidence is missing, keep the report open.

## Example

A carton contains 62 copies of a shared maths book, two damaged. The first two bins need 40 and 30 copies, and a later bin needs 15. Send 40 to the first bin, 20 to the second and hold the two damaged copies separately. Of the 25 copies still missing, an on-time balance of 10 covers ten once. Review the remaining 15 for procurement.

## Engineering notes

Migration 062 introduced the carton sorting records. The original feature added eight operations, a generated client and contracts, a shared allocation function, the staff screen and synthetic tests. Registration creates no inventory. A carton uses the approved purchase and its current version. The normal receipt route refuses orders with unchecked cartons. A unique carton check and the existing command key protect replay. All procurement, stock, hold and journal changes share the transaction. A placement moves custody within a hold. The original transfer service consumes held copies when dispatching a bin. Holds on school bins and any still-unplaced carton copies are part of total stock. Pending issues and damaged copies have no purchase receipt.

Install the repository dependencies as documented in the [README](../../README.md). The standard `./ops verify --env test` run includes the carton tests. For a focused run, use a disposable test database and preserve the original database and any offline data. With the repository's test environment and DATABASE_URL set, run the following commands in order.

```sh
node scripts/generate.mjs --check
node node_modules/typescript/bin/tsc
node node_modules/typescript/bin/tsc -p apps/admin --incremental false
node database/run.mjs --seed
```

Start the compiled API and worker in separate test terminals with the same environment using `node dist/apps/api/main.js` and `node dist/apps/worker/main.js`. The test uses the API PORT variable or 4100 and the repository's synthetic test identities. Run `node --test tests/dock.mjs` on Node 24. After the worker drains the queue run `node scripts/reconcile.mjs`. Rebuild the admin client before using the new screen. For rollback, stop the test services and return to the prior checkout with its matching database snapshot. Keep any newer test database separately. Never delete receipt or movement rows to reverse a test.

### Verification and limits

- Verified with synthetic PostgreSQL 18.4 and Node 24.18. Focused checks cover shared demand, loose copies, late supply, site and role restrictions, duplicate LR, excess receipts, retry, mixed-title cartons, competing placements, shelf release, transfer and acknowledgement. Stock and movement balances matched.
- The interactive example and staff component were checked at a width of 390 pixels. The component test used simulated API responses. The separate server test used the real local API and PostgreSQL.
- Verify an actual phone camera, label durability, carrier documentation, staff handover and warehouse throughput in a supervised rehearsal. No physical scanner, production deployment, live carrier tracking, accounting approval or automatic supplier order was tested. The staff web desk requires connectivity. No change was made to the native mobile app.
- The pilot still requires release checksums, cloud grants, signed builds, regression checks, capacity and recovery evidence. Before live use add a reviewed correction and claims process for erroneous closed cartons, bin target revisions and closure, multi-order carton handling, and a retention policy for finished loads.
