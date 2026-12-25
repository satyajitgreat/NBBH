# School packing, dispatch and receiving

Open the staff web app. Select **Packing & dispatch** at the packing station or **School receiving** at the delivery point. Search by school, class, academic year, language, title or bin. Open **View class** to work with one published booklist version. Check the school ID when names are similar.

## Access and setup

- A warehouse operator uses the existing WAREHOUSE account assigned to the relevant location. A separate WAREHOUSE user must be active at the receiving location. Use an approved staff account at the school receiving point. There is no public QR login or new school role.
- Managers can review their location. Administrators can filter across locations. Their dashboard views are read only. The existing **Stock control → Independent sample openings** screen handles checks by an eligible independent manager or administrator.
- Publish the school booklist and post the loose stock to its packing location first. A sorting bin is a physical placement record. Its target does not generate stock or a packing order. If the sort location differs from the school event, complete and acknowledge the loose stock transfer in Stock control before packing.
- The school comes from the booklist. The destination is a separately selected ERP location. Confirm the delivery point against the order before requesting the dispatch check. A school name alone does not determine the route.

## At the warehouse

1. Open the class and compare the listed titles, editions, quantities and languages with the books on the bench. The number of buildable sets uses free stock at this station. Two classes can draw from the same title, so avoid adding their potential counts together.
2. Enter up to 50 sets per batch, record the reason or batch reference and confirm the check. Each set gets a unique bag ID. **Print class labels** prints the bags currently at the station for that class, including earlier batches still there. Attach one matching label per bag. Keep the QR and printed ID legible.
3. Have the independent checker inspect the selected packing sample in **Stock control**. Hold the batch until it passes. Investigate any mismatch. Reserved bags must remain with their assigned order.
4. Scan the outgoing bag, select the verified receiving location and request the dispatch check. The independent checker opens, checks and reseals the bag, recording the new seal in Stock control. The original requester then refreshes the class, scans the same bag, enters its physical seal ID, a unique dispatch reference and the expected arrival in IST. Confirm once. A passed dispatch check is valid for 24 hours. Cancel an expired opening and arrange another check.
5. Repeat for each bag. Print the class manifest and compare the bag IDs with the load. It covers the class history in the selected scope and can include earlier runs. Match the dispatch references to this load.

## At the receiving point

1. Open **School receiving**. Select the school and class to restrict scans, or use all incoming deliveries at the location. Scan the bag QR with a supported camera or enter the printed ID.
2. Check the displayed school, class, contents, route and dispatch reference. Inspect the seal before opening. Set damaged or mismatched bags aside, leave them pending and notify the supervisor. The screen does not display the expected seal for an outstanding transfer.
3. If intact, enter the physical seal ID, check the receipt reference and acknowledge that bag. The ERP compares it with the dispatch evidence and records the receiver, time and reference. A mismatch leaves the transfer open. Scanning a received bag shows its prior receipt. Legacy transfers without dispatch seal evidence cannot count as matched.
4. Compare acknowledged and seal-matched totals with the manifest for each class. Use **Print class receipts** for acknowledged transfers. Outstanding and overdue bags stay visible. Resolve any discrepancies before closing the delivery.

## Records and verification

The dashboards reload from the ERP every 20 seconds while visible, after successful commands and on manual refresh. If a connection fails, refresh and confirm the bag or batch status before retrying. Acknowledgements move custody through the existing sealed transfer ledger. Each onward trip has its own dispatch and receipt, so counts represent transfers in the selected scope. **Replay transfers** reconstructs the recorded dispatch and receipt order without submitting commands. **Export CSV** applies the current filters. Protect exports and printed records as staff data.

Rebuild the API and admin client together. This change uses the existing schema through migration 039. It adds a scoped read operation and reuses the packing, independent check, dispatch and receipt commands. No demo identities or fixed quantities are needed. With the synthetic test stack running, use `node --test tests/fulfilment.mjs`. The full integration run also sets `NBBH_FULFILMENT_BROWSER=yes` to exercise both pages in Chromium with entered bag IDs.

The pilot release hold remains in place. Rehearse staff permissions, the physical printer and scanner, label placement, seal inspection and the exception process before live use.
