# Booklists and packing

## Request a packing batch

Open **Packing bench → Packing requests** at the school location. Select a published recipe. Enter the desired total of usable sealed bags, a reference, a reason and the packing deadline in Indian Standard Time. The system subtracts ready bags. For a target of 12 with four ready bags it requests eight more. Choose **Add recipe** for another class or language combination. Enter each recipe once. The group may require up to 50 additional bags in total. The slip lists targets by recipe and combines shared copies into one row per title. Each bag identifier remains linked to its recipe. A stale line stops the whole batch. Cancel and resubmit after checking ready counts.

- Check the loose copies required per title. The plan accounts for other approved packing requests using the same titles at the location. It does not reserve inventory against sales. A change in available copies or the number of ready bags can prevent sealing.
- An administrator opens **Stock control → Packing requests**, checks the components, target, deadline and location, and records an independent decision. The warehouse can refresh the list and download the approved packing slip.
- Check physical editions and quantities before choosing **Seal approved batch**. The system creates individual QR labels and a sample opening task. A retry with the same request key cannot create a second batch. After a lost reply, refresh and use **Show batch labels** for active bags still at this location.
- Complete the independent sample check before sale or dispatch. Cancel a stale open request and submit a corrected target if the ready count changed. A completed batch must use the normal unpacking workflow.

## Prepare an approved variant

1. An administrator opens **Booklists → New booklist**. Select the school event, academic year such as 2026-27, class, optional section and applicable languages. Leave absent language groups blank. A third language requires a distinct second language. Choose combined, books only or stationery only.
2. Enter each SKU once with its edition or specification and number of copies. The optional flag identifies optional items to families. The family basket starts without optional items. Packing a complete set includes every item, including optional copies. A booklist describes one complete combination. Include common components in each alternative, using quantity for intentional copies. The editor accepts 1–100 distinct titles with 1–100 copies each.
3. To import a spreadsheet selection, copy four columns without their headers. Use SKU, quantity, edition and yes or no for optional. Paste the tab-separated text under **Paste spreadsheet rows**. Check the preview before submission. Pasting replaces the draft lines after confirmation.
4. Submit a reason. A second administrator compares the actual school list with the proposed titles, prices, editions and quantities. Check the previous version on a revision. Publish or decline with a reason. A changed catalogue or superseded version requires a fresh proposal. Decline the obsolete one.
5. Check the guest event. A class with several years, sections or set types offers a booklist choice. Fixed languages are shown automatically. A family must review a new quote if a draft used a superseded version. Existing submitted orders and sealed bags retain their original references. Confirm the new version's discount separately.

## Pack physical copies

Use the warehouse account assigned to the school location. **Packing bench** shows sealed quantities excluding reserved bags and the number of additional sets buildable from unreserved loose copies. Individual figures are alternatives. If two sets need the same title, compare their combined requirement before sealing.

1. Check the edition, physical quantities and contents of each selected set. Enter up to 50 bags across the batch. Record the batch reference and confirm. A failed combined stock check leaves the entire batch unposted.
2. Print the labels immediately. Match each label to one bag. The QR encodes only its opaque bag ID. Keep a list of the IDs with the physical batch sheet. Use a keyboard-style scanner or manual entry to retrieve a bag. A scan checks the stored bag and does not issue the goods.
3. Before opening a bag, verify its ID, contents, reservations and ownership. Unpack returns copies to loose stock. Repack retires the original ID and creates a fresh bag from an approved version. Label the new bag after confirmation. On a rejected request, retain the original label and reconcile the contents. Reserved copies, including active offline allocations, cannot be unpacked.
4. If the response is uncertain, keep the page open and retry the same form without changing fields. The original command key is reused while the page remains mounted. After a reload, check movement history and existing labels before attempting another batch. Never apply two labels to the same bag.

The local checks cover simulated scanner input and digital QR decoding. Printer alignment, durability, camera scanning and physical handling need separate acceptance.

## Independent sample openings

Each recipe in a batch is blocked separately until a manager or administrator opens its selected bag and records the contents. A bag cannot be sold, unpacked or sent to another warehouse while its batch opening is pending or under investigation.

1. The packer seals the batch and keeps the physical bags together. **Packing bench** shows the pending sample opening on each bag. The system chooses one bag per recipe in the batch. Do not open other bags.
2. A manager or administrator opens **Stock control → Independent sample openings**. Scan or enter the chosen sample bag, count every recorded title against the bag contents, declare the seal intact and enter a new seal ID. The seal must differ from the bag ID. Record notes with a reason.
3. A passed check releases only the bags listed on that task. If any quantity differs or the seal is broken, record the check with the actual observation. The task stays INVESTIGATE and the bags on that task stay blocked. A different reviewer recounts every line with a fresh seal to pass it. Every attempt is kept.
4. The packer applies the new seal and keeps the opening record with the batch sheet. Disposal of a failed bag follows the normal damage or returns process.

## Request a dispatch opening

1. In **Packing bench**, check the bag and expand **Transfer sealed bag**. Choose the receiving warehouse. Before an opening exists, the button reads **Request sample opening**. Select it once; repeated requests are not allowed while one is pending.
2. Ask a manager or administrator to record the dispatch opening under **Stock control → Independent sample openings**. The task shows the destination and the same sample bag. The reviewer counts every line and applies a new seal ID.
3. After the check passes, the packer selects **Refresh stock** and **Check bag** again. Enter the new physical seal ID from the bag along with the dispatch reference and arrival date. The seal ID must match the independent opening. The bag label and the replacement seal have different IDs. Dispatch once. The passed opening is valid for that requester, bag and destination for 24 hours.
4. If the destination changes or the opening expires, cancel the existing dispatch opening before requesting a fresh one. An investigation must pass recount before cancellation. The original dispatcher must sign in to send the bag. A warehouse operator who did not request the opening cannot use it.

The packer cannot verify their own sample. Administrators see openings for all locations; managers and warehouse staff see their own location.

## Transfer intact seals between locations

1. In **Packing bench**, enter or scan the bag ID and select **Check bag**. Verify the physical seal and dispatch paperwork. Expand **Transfer sealed bag**, choose the receiving warehouse, enter a unique reference and expected arrival in IST. Confirm dispatch once. Held, retired or inconsistent bags cannot leave.
2. The bag remains sealed under its original ID. Neither location can sell it while in transit. Both warehouses can see the transfer. Use **Refresh stock** to check a delayed delivery. Follow up overdue bags with the sender and record any damage before accepting custody.
3. A different staff member at the destination opens **Sealed transfers**. Scan the actual bag, inspect the seal and enter its physical ID and a unique receipt reference. A mismatch leaves the bag in transit. A legacy shipment without a recorded opening retains an unverified arrival observation. Confirm the paper trail with the supervisor before accepting one of these shipments. If the ID differs or the seal is broken, leave the receipt open and escalate the discrepancy. A scan alone cannot establish the contents.
4. Check the receipt, then use **Check bag** at the new location. To send a received bag back, dispatch it again under a fresh reference. Original event discounts do not follow it to another location. Unpack explicitly before adding the components to loose stock. Never record a loose receipt in addition to a sealed transfer.

Use the dispatch and receipt references to investigate exceptions. The transfer log covers system custody. Independent sample openings and physical seal counts remain separate controls.

## Blind physical seal counts

1. Pause movements in one location. A warehouse operator or manager starts **Stock control → Physical seal counts** with a unique count reference. Count all intact seals held at this location, including reserved sets. Exclude items already dispatched, sold or opened. Never count the loose contents of an intact seal as separate loose stock.
2. Choose **Scan bag for count**. For bags with a separate security serial, choose **Scan serial for last bag** before scanning the next QR. You can paste one entry per line, such as `BAG01 | SEAL01` for a resealed sample or `BAG02` for an unsampled bag with no separate serial. Do not copy the bag ID into the serial field. Confirm your count and enter notes. A blank list means zero intact bags. A different local observer or administrator independently repeats the physical count. Neither reading shows the expected list or any entered serial to the other observer.
3. Compare both readings. MATCHED requires both to agree with the original bag list and the latest recorded serials. INVESTIGATE lists missing and unexpected bags, plus the bag IDs with absent, incorrect or unexpected serials. Trace dispatch, receipt, pack, unpack and sale records before acting. A new serial during the count makes it stale even when stock never moved. A stale or abandoned count requires a fresh count. Only an administrator can abandon a count. Older completed counts remain labelled as bag IDs only. Start over for any count open during migration 115.
4. Count loose copies through the separate blind SKU count. Check the physical bin against the movement ledger. Resolve the cause of each discrepancy and start a fresh seal count. A seal count never writes off stock. An outstanding session or discrepancy at a counted location keeps the reconciliation check open until a later matched count.
5. Each reading supports up to 10,000 IDs. Keep the physical count sheet until confirmation. A page refresh before submission clears unsent scans. A seal ID cannot verify the actual contents. Record independent sample openings separately.

In the rehearsal, 100 issued seals less 60 sold whole, 10 opened and one sent back leave 29 expected. Observing 28 flags one missing seal. Ten excluded Geography books less six resold leave four expected loose copies. Observing three identifies a second, separate shortage.

## Web camera and keyboard entry

On supported staff browsers, use **Scan bag**, **Scan product**, **Scan packing label**, **Scan delivery label**, **Scan bag for count** or **Scan serial for last bag**. Grant camera access only for the intended site. Centre one label in the frame. The camera stops after one result, cancellation, page exit or 45 seconds. The app processes the preview on the device. A read fills the field. Verify the result and use the usual action to proceed.

When permission is denied or the browser lacks the required detector, enter the ID manually or use a keyboard scanner. Do not paste links or unrelated QR data. Keep manual fallback available until physical Android camera acceptance is complete.
