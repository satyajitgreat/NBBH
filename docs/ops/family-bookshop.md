# Navin Bharati Book House · Family shopping and release review

**V9.34 · Local candidate · Release on hold**

## The family journey

A parent needs to answer three questions quickly. Is this the right school list? Which books do we still need? What will we pay and when? The storefront starts with the school’s published list and gives the family control over additions. It preserves the existing school approval, cash collection and pickup process.

For a local walkthrough, open [the shop](http://127.0.0.1:4102/), search for **Lakeview** and select **Class 3**. The sample Bengali list has Maths and Geography at ₹800 together. Two optional notebooks cost ₹400. Add the notebooks, refresh the page and remove them. Open **Review quote** to compare the ERP amount and save the private reference and secret. Submitting sends the request for review. Only approval reserves copies.

The example schools, prices and stock in the local database are synthetic. They are separate from deployed data. Production school names and booklists come from ERP approval and school readiness.

## Gaps addressed

| Risk | Change | Evidence |
| --- | --- | --- |
| Picking a wrong class or edition | Search by school, language, title or edition, then select the class. The search query uses published recipes and open schools in one snapshot. | Compared every page with the database and verified an unapproved list stayed hidden. Replacing an edition blocked the old quote. |
| Paying for unwanted items | Optional items start excluded. Each line has a price, copy count and reversible action. The basket shows the running total and amount due online. | A phone-width test confirmed ₹800 → ₹1,200 → ₹800. A separate ₹500 estimate matched the API quote. |
| Returning to an outdated basket | A tab stores a selection tied to its list version and exact item details. A changed edition or price invalidates that selection. A missing or mismatched total blocks acceptance. | Selection tests cover changes to the version, price, edition, title, optional flag, quantities and exclusions. |
| Losing order access on a poor connection | Existing orders can reopen independently of the directory. Requests have a timeout. Interrupted order changes prompt a status read. When the state cannot be confirmed, the page pauses changes. | Session isolation, secret replacement, logout and concurrent draft limits passed. Further network fault testing is required. |
| Reporting stock and cash as reconciled despite a bad family order | The read-only report includes `family_quote_drift` and fails if it is nonzero. It checks the historical school list, selected lines, pricing, exclusions, total and payment record. Revised prices are allowed for a prior quote reference. | Synthetic mismatches were detected. The strict local report passed after a verified school handover. |
| Returning staff-only details in public discovery | The catalogue, school directory and search results have separate public response schemas. No staff login is required for discovery. | Public API tests check returned fields, malformed filters, pagination and consistency with the catalogue. |

## What the local results cover

- 17 core ERP tests, 8 selection tests, 7 access and reconciliation tests, 3 curriculum and packing tests and 1 school fulfilment test passed.
- The core suite checks the existing 115-receipt replay. The separate transactional database recorded one verified handover. The rehearsal and replay have different counts by design.
- The customer production build, TypeScript checks and generated API contract verification passed. The report ran with the bank, dock and school completion checks enabled. The synthetic database had no live banking activity.
- The browser walkthrough used desktop and emulated phone widths. The extended staff browser suite and the complete release matrix still need a clean run. Local success does not certify the complete repository for production.

## Remaining decisions and release work

| Priority | Before release | Acceptance evidence |
| --- | --- | --- |
| Blocker | Keep the existing deployment hold. Review [V9 release gates](../V9_PRODUCTION_READINESS.md) and resolve remaining provider assumptions for nbbh.shop before enabling any services. | Approved operating costs, verified domain and certificates, isolated stage, signed build, rollback and recovery rehearsal. |
| Blocker | Exercise the selling season workload with concurrent school sessions, mobile reconnects and real catalogue sizes. The search uses substring scans across published JSON. The query and the full reconciliation need realistic load measurements. | Response times by operation, database query plans, pool usage, timeouts and end-of-run reconciliation. Confirm the busiest school can keep trading during a staff or network interruption. |
| Blocker | Verify cashier, reviewer, packer and family handoffs on physical devices, including expired holds, interrupted commits and partial pickup. | Independent cash count, physical stock check, matching receipts, zero unresolved differences and an owner for incident recovery. |
| Product | Confirm the actual pickup location, opening times and support contact per school. Test Hindi and Bengali localisation with families. Validate the 15-minute cash payment window with school queues. | Parent task completion, wrong-list corrections, time to find a list and number of expired reservations. Use observed results before changing business rules. |
| Product | Additional checkout methods or home delivery require an approved operating model for fees, custody, refunds and failed deliveries. | Rehearse duplicate payment callbacks, cancellation and refund reconciliation before exposing a new payment choice. |

No advertising trackers, invented ratings, fake scarcity or live payments were added. Timers reflect ERP holds. Keep private restore secrets and pickup codes out of analytics, screenshots and support tickets.
