# School packing, dispatch and receiving

Open the staff web app. Select **Packing & dispatch** at the packing station or **School receiving** at the delivery point. Search by school, class, academic year, language, title or bin. Open **View class** to work with one published booklist version. Check the school ID when names are similar.

## Access and setup

- A warehouse operator uses the existing WAREHOUSE account assigned to the relevant location. A separate WAREHOUSE user must be active at the receiving location. Use an approved staff account at the school receiving point. There is no public QR login or new school role.
- Managers can review their location. Administrators can filter across locations. Their dashboard views are read only. The existing **Stock control → Independent sample openings** screen handles checks by an eligible independent manager or administrator.
- Publish the school booklist and post the loose stock to its packing location first. A sorting bin is a physical placement record. Its target does not generate stock or a packing order. If the sort location differs from the school event, complete and acknowledge the loose stock transfer in Stock control before packing.
- The school comes from the booklist. The destination is a separately selected ERP location. Confirm the delivery point against the order before requesting the dispatch check. A school name alone does not determine the route.

## Set up receiving points before dispatch

1. In **Packing & dispatch → School receiving points**, an administrator chooses the school packing station. Compare each staffed ERP location with the school's written instructions. Select the permitted receiving points, enter the reason and submit for review. To pause all new school dispatches, propose an empty list.
2. A different administrator opens the pending proposal, checks the school, locations and reason, then approves or declines with a note. The proposer can withdraw it. Until approval, the existing list remains in force. Refresh the screen after any staffing change.
3. The school must keep each receiving point with an outstanding delivery or replacement until acknowledgement. A removed destination also invalidates an earlier dispatch check for that route. Keep the bag at the station, cancel the outdated check under **Stock control** and request a fresh one.
4. Hosted school dispatch is blocked until an approved list exists. Local training can use other staffed locations until the first approval. A pause stays in force on both. These controls apply to bags leaving their booklist's school packing station. Later inventory transfers from other locations retain separate custody records.
5. The API checks the list when requesting a physical opening and again when sending the bag. Reconciliation reports any inconsistent recorded approvals as `school_route_drift`. Earlier shipments keep their original history without a retroactive approval.

## Mobile handover

On a phone, open the staff web portal over HTTPS and sign in with the account for your location. Choose **Mobile handover**. Each person signs in separately. The phone needs a connection to the ERP. A local address such as `127.0.0.1` on a laptop only serves that laptop.

The camera reads one label at a time. The web app can decode QR codes on the device even when the browser lacks native QR detection. If camera access is unavailable, use the photo button for a clear picture of one QR or enter the printed ID. Images stay on the device. The ERP uses the decoded ID to look up the record. A scan alone never dispatches a bag or acknowledges a delivery.

1. **Warehouse staff** choose **Send bags**. Scan the bag after the packing sample passes. Compare the school, class, language, titles and editions with the order. Choose the assigned receiving point and request a dispatch check.
2. **An independent manager or administrator** opens **Mobile handover** and scans the selected sample bag. Check the original seal and open the bag. Count every title and record the findings. Apply a new numbered seal after a successful check. Enter its ID or scan its separate QR if present. Record any discrepancy and keep the bag aside for investigation. Use **Stock control** for the full list of checks and cancellations.
3. **The original dispatcher** refreshes and rescans the bag, enters the dispatch reference and expected arrival in IST, checks the new seal ID and confirms dispatch.
4. **School receiving staff** choose **Receive bags**. Select a school and class, tap a class under **Progress by school and class**, or scan across all incoming deliveries for the assigned location. Compare the displayed booklist, dispatch reference and destination with the physical delivery.
5. **Before opening the bag**, check that the seal is intact. Enter the number from the physical seal or scan its QR. The bag QR cannot substitute for the seal. Verify the receipt reference, tick the inspection confirmation and choose **Acknowledge bag**. Changing the seal clears the confirmation.
6. Check the receipt number, receiver, time and matched seal. Scan the next bag and compare class totals with the manifest. The totals count transfers in this location's history. A repeat scan of a received bag shows its recorded receipt. Use **School receiving** for printing and export, or **Live workflow** to replay the handovers.

If a bag has no matching transfer, the seal is damaged or mismatched, or dispatch evidence is missing, leave it pending and contact a supervisor. If the connection drops, refresh and verify the recorded status before retrying.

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

Follow the [local setup](../../README.md#run-locally) for V9.38.0. Use the complete schema through migration 125 and rebuild the staff web app with the matching API and worker. Mobile handover retains the location checks and separate opening, dispatch and receipt commands. No demo identities or fixed quantities are needed. With the synthetic test stack running, use `NBBH_FULFILMENT_BROWSER=yes node --test tests/school-fulfilment.mjs` to exercise the staff pages in Chromium at phone width with a simulated camera stream, QR photos and printed IDs.

The pilot release hold remains in place. Rehearse staff permissions, the physical printer and scanner, label placement, seal inspection and the exception process before live use.
