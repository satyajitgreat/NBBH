# Live workflow and replay

Open **Live workflow** in the NBBH staff portal. The top panel shows the latest saved event and its time in IST. The register underneath shows books and sets by school, class, language and booklist version. Choose a school or one specific booklist to narrow the register. Use **Clear filters** to return to the whole operation.

## Follow a delivery

1. In **Carton sorting**, register the carrier and LR against an approved purchase order. **Arrival** distinguishes cartons booked from cartons physically checked. Review quantities are shown separately from books accepted. A booking alone adds no stock.
2. Confirm each suggested placement at the labelled bin. **Sorting** shows title quantities, shortages, releases, surplus returned to shelves, transfers to packing and each station acknowledgement. The number of complete sets is limited by the scarcest required title in each bin. Sending the same books to packing does not add them a second time.
3. Open **Packing & dispatch** to pack the class. Review the independent sample in **Stock control**. **Packing** shows each pack and the batch check. An unpack or replacement has its own entry. The packed count records completed pack actions over time.
4. Check the individual sealed bag before dispatch. **Dispatch** shows the inspection, transfer reference, expected arrival and route. Each onward trip has its own transfer and receipt. In-transit and overdue counts refer to open trips.
5. In **School receiving**, scan or enter the bag ID, inspect the physical seal and confirm each receipt. **Receipt** shows acknowledgements and declined attempts. The registered seal appears only on a matched receipt. Older refusals without a recorded reason appear as declined. A saved receipt does not distinguish camera scans from typed IDs.

School dispatches include replacement attempts. Subtract school rejections and trips still in transit to obtain the school receipt count. The register attributes a wrong-class rejection to the class sent and a replacement receipt to the corrected class. Compare all classes at the school to review open returns and replacements. Blocked attempts cover refused scans and other denied receipt commands. Only an explicit school rejection starts a return.

The buttons under the live register open the existing staff desks. All stock and custody changes still require the usual staff permissions and checks. The overview refreshes every 15 seconds while visible. Use **Refresh workflow** to reload immediately after another operator records an action.

## Replay a shift or investigate a bag

- Choose **Replay workflow** to freeze the visible history. Use pause, speed, previous, next or the slider. Select a stage to jump to its first saved event. Stages without records are unavailable. Intervals are compressed, with the recorded time shown for every event.
- Expand **Activity log** and search by carrier, LR, PO, bin, SKU, bag, seal or receipt. **View event** opens a paused replay. Search narrows the log, while the school and class filters set the scope of the totals.
- The register, activity log and **Receipts CSV** include records only through the selected event. The CSV contains one row per acknowledgement with receiver and timestamp. Treat it as staff data. Select **Back to live** to fetch current records. Replay does not post commands, scan labels, or repeat any stock or receipt operation.

## Replay the Eastern Carrier training run

In **Warehouse**, choose **Eastern Carrier replay**, or open **Eastern Carrier demo** from **Live workflow**. Administrators, managers and warehouse staff can view the same synthetic V9.34 exercise. It is available on an empty operational database. The exercise uses a read-only recording and never seeds stock, transfers, school receipts or bank entries.

1. **Interactive replay** opens at the final event. Choose **Replay all** for the complete 497-event run. Use **Jump to milestone** to visit the 17 recorded checkpoints. **10-book shortage** shows 105 complete sets. **RV-05-B complete** shows the final ten Mathematics 5 copies arriving for Riverside. Use the school and booklist filters to replay one class. The replay CSV only includes acknowledgements through the current event in the selected scope.
2. **Acknowledgements** opens the complete 115-receipt archive. Filter by school and class or search for a title, bag, dispatch, receiver, receipt or seal. Select a receipt number to return to that handover in the replay. **Download receipts CSV** exports the matching rows, including the two verified titles, bin and both times in IST.
3. **Final reconciliation** always covers the entire recorded run. Check Lakeview's 40 and 25 sets and Riverside's 30 and 20, all 230 books, the two torn extra copies handed back before intake, and the simulated ₹43,700 bank match. **Download report JSON** includes the full saved controls, school totals, stock, bank evidence, checkpoints and source revision.

**Back to live** reloads the user's current location scope. The two full archive views are independent of the replay cursor. Their training totals never represent the current business balance. The API serves the synthetic snapshot through authenticated `GET /api/v1/training/eastern-carrier`. It is separate from the operational workflow API. Ship the API and staff portal together. No migration or separate demo server is needed.

## Scope and interpretation

Administrators can follow all locations. Warehouse operators and managers see site records and transfers involving their location. A receiving point can see its own deliveries without seeing unrelated dock or packing activity. A school selection starts at the recorded class allocations. Unsorted cartons have no class assignment.

The dashboard shows all retained history in scope. Bin targets are current definitions. Placed quantities include stock forwarded to packing, less releases. The totals describe activity rather than the current inventory balance. Unallocated loose stock, sales and returns belong in their respective desks. The ERP links a PO and LR to a carton and its placements. At the packing station stock can be pooled. The system does not infer a carton of origin for a specific bag from a shared SKU.

The approved API and admin builds must be updated together. The read operation `GET /api/v1/school-workflow` reads a consistent snapshot. Apply all pending migrations for this release. Receipts CSV distinguishes school deliveries, replacements and onward transfers. Only trips originating at the booklist packing station contribute to the school receipt totals. These figures have the same scope as the physical controls in Finance. Use synthetic records for rehearsal. The release hold remains in place.
