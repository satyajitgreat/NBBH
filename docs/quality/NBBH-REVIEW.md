# NBBH ERP release review

The [follow-up checks](NBBH-REMEDIATION.md) cover account-specific returns and independent synthetic recovery after this review.

**Hold production rollout.** Local audit of V9.38.0 on 28 December 2026, based on `5b0df08` on `main`. The [audit log](NBBH-AUDIT.md) links the individual investigations, decisions and tests. This review covers selected high-risk workflows and shared components. It does not certify every source line, the deployed environment or actual business balances.

The main operational risk was repeating a physical handover or financial posting after the screen lost the confirmation. The main privacy risk was letting the wrong person keep using a family order, receipt or code. The new checks separate an uncertain write from a confirmed write whose report failed to refresh. They also check access at the service, screen and document boundaries.

## Changes that affect staff and families

| Workflow | What changed | Evidence and remaining boundary |
| --- | --- | --- |
| School quotation | A reopened offer stands on its own. Returning to the draft restores the proposal. Retrying an interrupted save uses the original command. School documents have an allowlist of selling fields. | [Admin browser](../../tests/quotation-ui.mjs) and [retry case](../../tests/quotation-recovery-ui.mjs). The separate [trade workbook](../../tests/customer-workbook.mjs) excludes credit review and warehouse sourcing. |
| Family bookshop | Siblings keep their own titles, prices, class labels and pickup status. A changed list needs new consent. Session expiry or transfer removes stale receipts and codes from shared screens. | [Family regression](../../tests/family-revision.mjs), [shared phone](../../tests/family-privacy-ui.mjs) and [pickup](../../tests/school-handover.mjs). Some browser responses are simulated. |
| Assisted recovery | Staff enter the receipt total in rupees. A hold freezes collection and blocks access changes. Another administrator reviews the evidence. Recovery is recorded once. Delayed codes stay hidden after leaving the desk. Earlier requests remain searchable past 200 cases. | [Service rules](../../tests/family-assisted.mjs), [review screen](../../tests/guest-access-ui.mjs) and [recovery records](ADR-090.md). Inspect old holds before release. |
| Warehouse and buying | Sorting consumes each available carton or incoming lot in order. Reserved inventory, quarantined stock and replacements have separate checks. Stale seasonal approvals cannot silently create a purchase order. | [Sorting benchmark](../../scripts/benchmark-sorting.mjs), [return cases](../../tests/delivery-returns.mjs) and [seasonal limits](../../tests/seasonal-budget.mjs). Test real scanners and labels at the dock. |
| Cash and mobile counter | Tender, price changes, child or title selection and the assigned shift are checked before handover. Interrupted sales, exchanges and returns preserve the original request for confirmation. | [Offline recovery](../../tests/counter-restart.mjs) and [mobile counter](../../tests/mobile-counter.mjs). Native service simulations and an offline Expo configuration check do not establish hardware reliability. |
| Accounts and controls | The [supplier guide](../ops/purchasing-and-counts.md#supplier-balances) distinguishes ledger rupees from statement paise. Duplicate statements, bank matching and recounts have separate checks. Settlement allocations keep their value across pages. Daily cash stays gross. Family refunds already reduce signed collections and weekly cash. | [Strict clearance](../../tests/bank-clearance.mjs), [settlement screen](../../tests/settlement-session-ui.mjs) and [report languages](../../tests/staff-documents.mjs). Never deduct the same family refund twice. |

## What the three demonstrations establish

### Eastern Carrier training replay

The [recorded reconciliation](../../apps/api/training/reconciliation.json) and [staff replay](../../tests/training-replay.mjs) agree on 497 events, 115 acknowledged sets and 230 physical books. The browser checked the partial school export, the complete receipt file, a class filter, a single receipt and the final report. The replay has its own recorded bank evidence and makes no real transfer.

| School | Class | Bin | Sets matched | Books |
| --- | --- | --- | ---: | ---: |
| Lakeview School | 5 | LV-05-H | 40 | 80 |
| Lakeview School | 6 | LV-06-H | 25 | 50 |
| Riverside Academy | 5 | RV-05-B | 30 | 60 |
| Riverside Academy | 6 | RV-06-B | 20 | 40 |
| **Total** | | | **115** | **230** |

### Independent school quotation

The quotation fixture uses a different two-class mix. The administrator saved and reopened a 115-set offer at 15%. The school PDF showed ₹1,18,000 selling value, ₹95,000 eligible for commission and ₹14,250 commission. The test checked the document text and download and excluded purchase costs, internal profit figures, overheads, margins, targets and the comparison rate. No quotation was sent.

Across all 25 saved test offers, inline and downloaded copies matched byte for byte. The archive check covered text, document properties and annotations. All 13 copies matching this offer passed the amount checks. The eight [quotation tests](../../tests/quotation.mjs) also checked access, concurrency and the stored public fields.

### Family collection and returns

[School A’s class 6 exercise](../../tests/family-report.mjs) used the actual local API and synthetic records. For a ₹1,200 order, ₹1,500 tender produced ₹300 change. At first pickup ₹500 became sales and ₹700 remained an advance. Final pickup released the rest. A signed drawer brought the original order to reconciliation. A later ₹500 return required payment evidence, a signed payout shift and inspection before the adjusted total became ₹700. A different uncollected order required both collection and refund shifts to be signed.

The [staff replay and receipt test](../../tests/family-report-ui.mjs) checked the training boundary, live local register, Hindi and Bengali return labels, preview at widths from 320 to 1,280 pixels, retry after an unavailable document, and inline and downloaded PDF text. It confirmed the ₹300 change directly in the document. The role and anonymous access checks ran against the API.

A [separate recovery order](../../tests/guest-access-journey.mjs) used two administrators in 390 px browser windows and the local service. The desk now accepts rupees as printed. A one-paisa mismatch failed without changing the order. The correct amount paused pickup. A second administrator supplied distinct evidence. The original session lost access, the replacement code worked once and the signed order finished with one handover.

| School A test register | Amount |
| --- | ---: |
| Three cash receipts | ₹3,600 |
| Less one uncollected order refund | −₹1,200 |
| Signed collections | ₹2,400 |
| Less one merchandise return | −₹500 |
| **Net school cash** | **₹1,900** |

The same figures appeared in the English, Hindi and Bengali workbooks. No units were waiting for pickup. Two readings of the unchanged test database agreed on eight balance comparisons, including inventory, purchase payables, advances and gross cash. After the worker processed the outstanding events, the local consistency report found no missing receipts, unsigned shifts, cash differences, open recovery reviews, family access differences or family pricing differences.

**Strict clearance stayed blocked.** The shared test database also contained 61 unmatched bank entries and five supplier payments still awaiting reconciliation. Those are synthetic test exceptions. No entry was posted to erase them. A separate earlier exercise on a freshly migrated database passed strict bank, school and dock checks. See pass 26 in the [audit log](NBBH-AUDIT.md).

## Verification on the working tree

| Check | Result | Scope |
| --- | --- | --- |
| Builds | Passed | API and worker, optimized staff and family portals, mobile TypeScript and offline Android preview configuration |
| General regression | 213 passed in 17 files | Release, handoff, migrations, dependency boundaries, orders, replay, unit and mobile simulations |
| Additional controls | 16 passed, 3 skipped in seven files | Windows skipped two durable acknowledgement tests and a private socket test |
| Data and workbooks | 32 and 26 passed in two separate groups | PostgreSQL rollback scenarios, account and stock queues, cash and exchange checks, family recovery, customer exports and register calculations |
| School quotations | 8 passed plus 25 document pairs | Administrator access, retry safety, PDF privacy and attachment consistency |
| Staff exports | 8 passed plus one local cross-check | Five workbook types, language, data preservation and the three-receipt exercise above |
| Code and contracts | Passed | Generated artifacts, handoff, local dependencies, syntax of the changed shell scripts and whitespace |

These are separate runs with different fixtures. Windows checks used Node 24.18.0. The Linux workflow still needs to run with the pinned Node 24.24.0. Browser checks included actual local database actions and simulated failure responses. The tests used disposable data and dedicated loopback ports. The original local demo stayed separate. The public catalogue blocked an ambiguous class 5 selection and allowed a unique class 6 list. The phone and desktop layout check covered 320 to 1,280 pixels. Switching languages at 320 pixels preserved the selected class and price.

From a prepared checkout, `node scripts/generate.mjs --check`, `node scripts/check-handoff.mjs`, `npm run test:arch` and `node scripts/benchmark-sorting.mjs` check the release metadata, module boundaries and synthetic allocation. The integration jobs in [test-v934.sh](../../scripts/test-v934.sh) need their own disposable Linux workspace and databases. Keep them separate from the demonstration and any working shop data.

The [setup guides](../../README.md#run-locally) now point to the complete schema. A [release test](../../tests/handoff.mjs) compares their targets with the actual migrations. In the supplier ledger, enter `190.00` for ₹190 in the default rupee field. The statement CSV uses `19000` paise for the same payment.

## Working copy

The local inventory at review contained 341 changed paths relative to `5b0df08`. The count covers the entire working tree. There were 149 tracked changes and 192 untracked files. Nothing was staged. New source modules, tests and the decision records are required for a complete review. A tracked-only patch would omit them.

## Release conditions

1. **Engineering** — Review the complete local change set including new files. Build the API, worker, portals and phone client from the same contract. Version 9.38.0 and migration 125 are unchanged. There are 374 operations on 352 paths. Some earlier clients would display just the first page of a longer queue. Confirm the fingerprint in the [release summary](../../evidence/v9-local-summary-9.38.0.json).
2. **Testing** — Run the complete [Linux workflow](../../.github/workflows/checks.yml) on the exact reviewed commit with clean, independent databases. Include the service journey, separate financial posting and reversal checks, native ledger, browser matrix, backup recovery, container and Windows-skipped cases. Historical GitHub results cannot clear these changes.
3. **Accounts and recovery** — Restore an independent backup with the matching verifier and newly captured source evidence. It now covers 77 tables, including requests, decisions and redemptions. Keep old evidence paired with its original verifier. Independently match every open statement item and supplier payment using real supporting records before a business cutover. Run strict reconciliation again after all events drain.
4. **School and warehouse leads** — Resolve historical family holds with changed revisions, orders with both an owner and assisted access fields, and sibling issues without a child allocation. Check the original documents and physical collection evidence. No historical assignments were inferred. Pilot the scanner, tampered seals, duplicate scan, offline restart, printer and signed pickup on real equipment with a controlled school sample before wider rollout.
5. **Capacity and usability** — Measure actual seasonal loads. The initial JavaScript files total about 151 kB for families and 370 kB for staff when compressed with gzip. These figures exclude data downloads and images. Substring searches can scan long histories. A large customer account still returns all eligible invoices and physical return choices. Test slow links, accessibility, translated guidance and shared-device privacy with local staff and families. The synthetic sorting benchmark measures only the in-memory allocator.

All work here is local. No deployment, cloud or DNS change, real customer transaction, supplier transfer, courier booking, external message or GitHub push was made during the audit. Keep cash and school pickup as the operating model. Online payment and delivery remain test-only.
