# Navin Bharati Book House · Family shopping and release review

**V9.38.0 · Deployment on hold**

## Interrupted family sessions

Select English, Hindi or Bengali on the bookshop or collection page. If an order cannot be confirmed, wait for the status check or choose **Retry saved order** after reconnecting. The collection page disables actions while the status is uncertain. When an update fails, it removes the displayed pickup code. Check the refreshed order before generating a new code. Avoid submitting a second order to replace a missing response.

Use the order reference and private restore secret if the session has ended. Keep the recovery slip separate from pickup codes. The slip check compares the handwritten details on the device. Clear the family session before handing over a shared device.

If the family has lost both forms of access, follow the [independent recovery procedure](service-9.37.md#guest-service). Use the receipt total in rupees. A cashier or packer cannot issue a replacement restore code.

Local verification uses `bash scripts/test-work-orders.sh collection` after a verified test build. It simulates lost replies after the server commits, an older tab trying to submit and failed retrieval on the family bookshop. The standard browser run also covers language persistence and interrupted updates on the collection page.

## School pickup and reconciliation

Use **Schools → Family pickup replay** to practise with the Lakeview Class 3 Bengali example. Step through 14 stages or use Play, Pause and Final report. The ₹800 set plus two notebooks costs ₹1,200. The cashier returns ₹300 on ₹1,500 tendered. The training report stays separate from the ERP, contains no usable codes and cannot create a receipt. School cashiers can practise before opening a shift.

For a real order, the family selects the published list, reviews the quote, submits it and waits for approval. The school reviewer claims and approves the order in **Orders**. A revision needs fresh family consent. After the family chooses cash, the school cashier enters the actual tender and returns the displayed change. A separate packer checks the contents and verifies the family code for each handover. Partial pickups require a fresh code. The cashier closes the shift and an independent administrator verifies the count in **Cash custody**.

Administrators can select **Family bookshop → Orders & reconciliation** even after school intake closes. Search by class, language, reference or receipt. Select **View order** to see the latest report and replay recorded events. **Follow order** refreshes an active order every ten seconds while visible. The order list shows the latest selection, with historical accepted totals and cumulative stock movements during playback. The PDF is available after the first pickup creates an invoice. Download the JSON report for the complete event and check history in paise.

Choose **Download receipt PDF** to save the original invoice receipt directly. **Open receipt PDF** opens the same authenticated document in another tab for viewing, printing or saving from the PDF viewer. Browsers configured to always save PDFs may download it instead. For the ₹1,200 order paid with ₹1,500, the last line reads “Change returned INR 300.00”. The training replay has no receipt links.

Select **Any refund** to include both partial and full pickup refunds. Open orders include partially refunded orders with copies left to collect. A fully refunded order no longer appears under Open. Search by any child's class or language. When the school replaces one child's list before approval, select the current sets again in **Collection details, receipts and refunds** and obtain new family consent. Approved reservations keep their original deadline.

**Reconciled** requires every unit to be collected or refunded, verified order and receipt totals, matching stock, cost and journal entries, and balanced signed shifts for both the sale and every payout. The cash journal shows the original amount. Deduct refunds and recognised sales to obtain the outstanding advance. Pending work stays visible. Investigate **Review** results and subsequent adjustments in Finance or Cash custody. **Returns after collection** follows the original and replacement invoices. Declined, expired and withdrawn requests are inactive. A live request, unsigned drawer or unfinished inspection keeps a valid transaction pending. Missing payout proof after posting, inconsistent accounting or a cash count discrepancy requires review. The report checks returned stock, original cost, replacement receipts, tender differences and journal entries.

**Net sales after returns** deducts merchandise credits and adds replacement sales. **Net cash posted including advances** deducts uncollected refunds and adds the signed cash difference on each merchandise transaction. The gap between the two totals must equal the original order's outstanding advance. The original receipt and the pickup ledger stay unchanged.

The drawer is shift-wide. This order report does not certify a bank deposit or replace the full ERP reconciliation.

The portal suite exercises the API and a phone-sized staff screen with disposable orders. Run `bash scripts/test-v934.sh portal` in the isolated Linux test workspace.

## Reviewing historical pickups

Use the configured reporting connection. Hosted use requires the report role. Run `node scripts/family-review.mjs` for counts by issue, or `node scripts/family-review.mjs --school EVENT_CODE` for the affected order IDs at one event. Replace `EVENT_CODE` with the exact school event identifier. Keep the output with authorised staff. Both modes run in a read-only transaction.

| Finding | Evidence to check |
| --- | --- |
| HOLD_REVISION_OR_REQUEST | Compare the order revision with the original request and independent decision. Keep pickup on hold if they disagree. |
| OWNER_AND_ASSISTED_ACCESS | Reconcile the current family owner with the assisted transfer and redemption record before issuing access. |
| ACCESS_HISTORY | Check the sequence, independent reviewer, supporting evidence and expiry of each decision and redemption. |
| UNASSIGNED_SIBLING_ISSUE | Compare signed pickup evidence, issued titles, refunds and individual child receipts. Do not infer which child received a shared title. |

Have a second operator verify the resolution using original records. Use the approved order and handover workflows for supported corrections. Escalate inconsistent history for controlled repair and preserve the evidence. Rerun the report and strict reconciliation before clearing the hold. An empty report alone does not establish financial clearance.

## Running the integrated shop

1. Apply the full schema through migration 125 with the normal migration runner before starting the V9.38.0 API and matching clients. Migration 081 computes public search text for existing and new booklists. Migration 082 indexes order, movement, journal and audit lookups. Rehearse the table rewrite, index build and lock times on a staging copy. Keep the staff and family sites on their separate hosts. The family site uses nbbh.shop, with staff.nbbh.shop for staff. Local development uses ports 4102 and 4101 respectively.
2. Sign in as an administrator. Under **Schools → Family bookshop**, choose a school. Review its queue counts and confirm the public collection point, dates, opening hours and institutional help number. Publish only information intended for customers. Older editors must refresh after another administrator saves a change. Unpublishing removes the notice from subsequent directory reads.
3. Check school staffing, intake and independently approved lists. A closed school has no public link on this screen. Select a published class and language. Check the set in **Open family view** or copy the school link. A local QR code points at the local computer. Use the hosted code only after the intended domain is live.
4. Families can switch the main shopping controls, guide and order actions between English, Hindi and Bengali. The device remembers the language. School data, item names, technical statuses and some recovery or error messages retain their original text. Confirm translations with local speakers before rollout.
5. **Test online payment and home delivery** is an administrator training tool. It simulates payment decline, retry, capture, duplicate events, packing, delivery failure, redelivery, checked return, cancellation and full refund. It uses the displayed set price and a synthetic ₹50 fee. State lasts only in the open screen. No provider requests, addresses, order updates, ledger entries or courier bookings occur. The family app offers cash at school and pickup only.

## The family journey

A parent needs to answer three questions quickly. Is this the right school list? Which books do we still need? What will we pay and when? The storefront starts with the school’s published list and gives the family control over additions. It preserves the existing school approval, cash collection and pickup process.

For a local walkthrough, open [the shop](http://127.0.0.1:4102/) and pick a published school list. In the standard seed try School A, Class 5. In the extended local preview the Lakeview Class 3 Bengali list has Maths and Geography at ₹800 together. Two optional notebooks cost ₹400. Add the notebooks, refresh the page and remove them. Open **Review quote** to compare the ERP amount and save the private reference and secret. Submitting sends the request for review. Only approval reserves copies.

The example schools, prices and stock in the local database are synthetic. They are separate from deployed data. Production school names and booklists come from ERP approval and school readiness.

## Gaps addressed

| Risk | Change | Evidence |
| --- | --- | --- |
| Picking a wrong class or edition | Search by school, language, title or edition, then select the class. The search query uses published recipes and open schools in one snapshot. | Compared every page with the database and verified an unapproved list stayed hidden. Replacing an edition blocked the old quote. |
| Paying for unwanted items | Optional items start excluded. Each line has a price, copy count and reversible action. The basket shows the running total and amount due online. | A phone-width test confirmed ₹800 → ₹1,200 → ₹800. A separate ₹500 estimate matched the API quote. |
| Returning to an outdated basket | A tab stores a selection tied to its list version and exact item details. A changed edition or price invalidates that selection. A missing or mismatched total blocks acceptance. | Selection tests cover changes to the version, price, edition, title, optional flag, quantities and exclusions. |
| Losing order access on a poor connection | Existing orders can reopen independently of the directory. Requests have a timeout. Interrupted order changes prompt a status read. When the state cannot be confirmed, the page pauses changes. | Session isolation, secret replacement, logout and concurrent draft limits passed. Further network fault testing is required. |
| Reporting stock and cash as reconciled despite a bad family order | The read-only report includes `family_quote_drift` and fails if it is nonzero. It checks the historical school list, selected lines, pricing, exclusions, total and payment record. Revised prices are allowed for a prior quote reference. | Synthetic mismatches were detected. The strict local report passed after a verified school handover. |
| Transferring a paid order during an independent access review | Both recovery paths wait for the review. The report counts unresolved requests under `open_guest_access_reviews`. Finish these before strict close. `family_access_drift` counts orders with conflicting holds, ownership or approval history. | On any mismatch, keep the handover paused and have an independent reviewer compare the original request, decision, redemption and order version. Never edit evidence or issue a replacement code to clear a report. |
| Returning staff-only details in public discovery | The catalogue, school directory and search results have separate public response schemas. No staff login is required for discovery. | Public API tests check returned fields, malformed filters, pagination and consistency with the catalogue. |

## What the local results cover

- 17 core ERP tests, 8 selection tests, 7 access and reconciliation tests, 3 curriculum and packing tests and 1 school fulfilment test passed.
- The core suite checks the existing 115-receipt replay. The separate transactional database recorded one verified handover. The rehearsal and replay have different counts by design.
- The customer production build, TypeScript checks and generated API contract verification passed. The report ran with the bank, dock and school completion checks enabled. The synthetic database had no live banking activity.
- The extended tests cover admin-only publication, stale edits, public and staff list consistency, review counts, order withdrawal, language persistence, duplicate events and refund scenarios. The browser suite uses emulated phone widths. Local success does not certify the complete repository for production.
- A local synthetic run of `APP_ENV=test node scripts/bookshop-load.mjs` exercised 144 searches with 12 concurrent clients against four schools. It completed in 1.71 seconds with 18 ms median and 727 ms p95. Use a new test database and record timings per release. This small sample does not establish peak capacity.
- After compiling the backend, run `APP_ENV=test node scripts/bookshop-catalogue.mjs` with the test database configuration. It uses temporary relations for 100 schools, 4,800 lists and 76,800 item lines. One local SQL sample for “Maths Hindi” fell from 1,107 ms to 71 ms after precomputing public terms. Both returned 2,400 matches and the same set prices. The sample omits network time and concurrent writes.

## Remaining decisions and release work

| Priority | Before release | Acceptance evidence |
| --- | --- | --- |
| Blocker | Keep the existing deployment hold. Review [V9 release gates](../V9_PRODUCTION_READINESS.md) and resolve remaining provider assumptions for nbbh.shop before enabling any services. | Approved operating costs, verified domain and certificates, isolated stage, signed build, rollback and recovery rehearsal. |
| Blocker | Exercise the selling season workload with concurrent school sessions, mobile reconnects and real catalogue sizes. Search scans prepared terms. The query and the full reconciliation need realistic load measurements. | Response times by operation, database query plans, pool usage, timeouts and end-of-run reconciliation. Confirm the busiest school can keep trading during a staff or network interruption. |
| Blocker | Verify cashier, reviewer, packer and family handoffs on physical devices, including expired holds, interrupted commits and partial pickup. | Independent cash count, physical stock check, matching receipts, zero unresolved differences and an owner for incident recovery. |
| Product | Confirm the actual pickup location, opening times and support contact per school. Test Hindi and Bengali localisation with families. Validate the 15-minute cash payment window with school queues. | Parent task completion, wrong-list corrections, time to find a list and number of expired reservations. Use observed results before changing business rules. |
| Product | Additional checkout methods or home delivery require an approved operating model for fees, custody, refunds and failed deliveries. | Rehearse duplicate payment callbacks, cancellation and refund reconciliation before exposing a new payment choice. |

No advertising trackers, invented ratings, fake scarcity or live payments were added. Timers reflect ERP holds. Keep private restore secrets and pickup codes out of analytics, screenshots and support tickets.
