# V9.38.0 manual review log

Window requested on 28 December 2026, 10:20 to 22:20 UTC. Working tree based on 34cc1e4. Prior reviews are recorded separately. Automated inventory and syntax checks do not count toward the manual ranges. Hashes use the first 16 hex characters of SHA-256 on UTF-8 contents with LF line endings. Ranges exclude trailing blank lines. Recheck changed files before carrying their coverage forward.

## Packing, samples and custody

Reviewed the bag locks, failed checks, independent review, shipment, replacement and return paths. The release check now compares each SKU and quantity under lock, including surplus and duplicate lines. Receiving derives the transit location from the stored shipment UUID. Restore comparison includes packing history, sample closures and transfer seal checks. Closing checks all attempts for reviewer independence and links the closing actor to the sender.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/packing.ts | 1-71 | 087931f1adcdbb82 |
| apps/api/samples.ts | 1-71 | 26bd987340a8ec45 |
| apps/api/sealed.ts | 1-64 | fc70e0c0d05f72df |
| apps/api/deliveries.ts | 1-249 | bd8e5771e28b040c |
| database/028.sql | 1-8 | 75923fd4ec40017e |
| database/034.sql | 1-38 | bd6bcdd545e4ab7a |
| database/036.sql | 1-9 | 75fd707baa370b57 |
| tests/samples.mjs | 1-78 | fac632ff32c31476 |

## Transfers, stock counts and prices

Reviewed the legacy schema, partial acknowledgements, returns, pricing approvals, count states, variance postings and competing decisions. Canonical shipment and count IDs now identify transit bins and journal sources. A count cannot match a changed stock balance even if the movement cutoff is unchanged. Reconciliation checks surplus transit lines, sender self-receipt, incomplete decisions and misdirected recounts. Restore coverage also includes consignments, counts, decisions and set prices (212 tables total).

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/stock.ts | 1-293 | 071c3e5043411a71 |
| database/003.sql | 1-42 | 686faac8c55c0175 |
| database/005.sql | 1-22 | bcf20aea1a984e62 |
| database/021.sql | 1-31 | a97eaabef26c3994 |
| database/025.sql | 1-2 | 27344e6f0beb967a |
| database/030.sql | 1-12 | 580c1045c3a70f69 |
| database/063.sql | 1-52 | 028faaebd2922dae |
| tests/warehouse.mjs | 1-390 | 8547b6b3bb361f7d |

## Offline allocation and lost-device recovery

Reviewed the server allocation, sync, discrepancy and recovery flows. Offline sale intents now use the same UUID spelling in receipt and invoice text as in PostgreSQL UUID fields. Grant and review IDs are canonical before creating movement sources, comparing recovery requests or printing the offline number. Restore comparison now covers cost snapshots, recovery proposals and decisions (215 tables).

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/offline.ts | 1-267 | 96ee12027792f40e |
| database/010.sql | 1-34 | 71d4b211c3a3088b |
| database/016.sql | 1-28 | 970a4b9d909e1377 |

## Checkpoint at 10:30 UTC

19 files, 1,761 lines recorded above. Partial reads of reconciliation, recovery controls, contracts and additional tests are excluded. The inventory at ../audit-v938-warehouse/ includes generated files and documentation. No AWS or device operations.

Local evidence in ignored .local logs (Node 24 and isolated PostgreSQL with synthetic seeds). zzunit passed 129. zcustody, zdelivery-returns, zzsamples, zzwarehouse, zzprocurement, zguest and zzoffline passed 60 database tests combined. One optional delivery browser scenario skipped. The first offline run used a case-sensitive assertion against a normalized conflict ID and interrupted dependent tests. Corrected the fixture and ran all 12 offline tests again. Restores were run as changes progressed, with digest coverage increasing from 208 through 212 to 215 tables. zcut passed strict closing. zzprofile passed local production-role checks. Contract generation, handoff and diff whitespace checks passed.

Resume with packages/offline.ts, tests/identity-offline.mjs, offline component and return SQL, then guest payment history and the skipped delivery browser scenario. Review remaining sources against the inventory, including the other branches of scripts/reconcile.mjs. Keep prior edits intact and refresh changed file hashes after review. Current changes are uncommitted.

## Handset restart, claims and recovery

Rechecked apps/api/offline.ts after changing timestamp handling. Count this file once using its latest hash. Reviewed queue replay, mobile cash entry, biometric ticket handling, seal checks, UPI reports, approval history and movement evidence. A restart now reconstructs pending sales backwards from remaining stock and checks even the prefix which the server may already have accepted. The mobile counter checks the active grant before enabling restart, clears stale tender and UPI inputs, and previews change before cash confirmation. PostgreSQL checks offline ordering and claim lease boundaries at database precision. Reconciliation checks historical reviews including rejected findings and declined recovery requests.

| File | Lines | File hash |
| --- | --- | --- |
| packages/offline.ts | 1-240 | 5c4ae752e4e5ee52 |
| packages/counter-store.ts | 1-52 | 8c62644037983121 |
| packages/mobile-tools.ts | 1-187 | 3c71d855d99b1d98 |
| packages/checkout-recovery.ts | 1-45 | 3b45d380e7926389 |
| packages/discount.ts | 1-136 | 6eb3203cdda6dd90 |
| packages/exchange-cash.ts | 1-13 | 52d12c3cebf38861 |
| apps/mobile/App.tsx | 1-926 | 3bc6a9a6bab9ce72 |
| apps/mobile/Scan.tsx | 1-79 | 5926e00ce3ee7424 |
| apps/api/claims.ts | 1-105 | a18883e61eafaf64 |
| apps/api/offline.ts | 1-266 | 4a12cacfa754783a |
| database/013.sql | 1-7 | 7a21fdf7eed21ab9 |
| database/014.sql | 1-45 | 0911d84c39dedace |
| database/066.sql | 1-17 | e2d387f8b3f07c72 |
| database/087.sql | 1-31 | ab3a2a296549ee5c |
| database/112.sql | 1-46 | d000c92a6ccef957 |
| database/124.sql | 1-30 | d0b54e271c7bedf9 |
| tests/identity-offline.mjs | 1-424 | 40c6fb8b62807643 |
| tests/counter-restart.mjs | 1-113 | 4a379a89489cf713 |
| tests/mobile-tools.mjs | 1-210 | ee965e93fd6681d3 |
| tests/mobile-checkout-recovery.mjs | 1-71 | d9c187958be34a9c |
| tests/recovery-ui.mjs | 1-122 | 7298d03965de1a5a |
| scripts/recovery-ui-test.sh | 1-18 | 286c976c3632fa7c |
| apps/admin/next.config.mjs | 1-36 | f493cf9033ab52e3 |

## Guest payment evidence and case history

Reviewed the original payment evidence, conflict and settlement schema, status replacement, hold function, case maker and reviewer branches, batch fingerprints, and external-return rechecks. The current review path requires capture evidence for an external return. Next trace the callers and the lifecycle after callbacks and order state changes.

| File | Lines | File hash |
| --- | --- | --- |
| database/069.sql | 1-47 | e3187a234424af35 |
| database/070.sql | 1-49 | 9958e127429ca3fd |
| database/076.sql | 1-25 | 628e8ea069666eb3 |
| database/091.sql | 1-9 | e922115dcce95a6d |
| database/095.sql | 1-15 | 7668d8a76e26fd73 |
| database/099.sql | 1-27 | 1fb30c08caa30966 |
| apps/api/paymentCases.ts | 1-274 | 728264d9ea6933ec |

## Checkpoint at 10:40 UTC

48 distinct files and 5,159 lines listed above, counting the latest entry per file. Reconciliation and cutover edits are partial reviews and excluded. All changes remain local.

- brestart passed 33 unit tests, including damaged queues and replay after partial acknowledgement. bmobile2 passed TypeScript against the local Expo dependencies. The shared Docker wrapper emitted a missing openssl warning for an unused test key. Biometric and SQLCipher device validation remains separate.
- boffline2 passed 12 identity, recovery and offline integration tests, reconciliation and restore. bcut passed strict closing including deliberately invalid historical reviews. brecovery passed four Chromium checks with local authentication and UPI report fixtures.
- bdelivery3 passed all three delivery tests including the previously skipped browser scenario, reconciliation and restore. The build used copies of the local jsqr and pdfjs-dist modules under apps/admin/node_modules inside the disposable container. The earlier container lacked these dependencies. Contract generation, handoff and whitespace checks passed.

Next read scripts/payment-inbox.mjs, apps/worker/main.ts, apps/api/orders.ts, guestChanges.ts, backlog.ts and family-report.ts. Check revalidation after order state changes, conflicts, duplicate evidence, and batch changes. Follow with remaining API, client, SQL and tooling sources. Current known limits include unverified device behavior and live provider callbacks. No cloud, deployment or Git publishing.

## Family lifecycle, callback and staff report review

- The local provider rehearsal now uses one checked-out connection and one transaction per event. A repeated ID with a changed order retains locks on both orders until the conflict is durable. Concurrent identical conflicts produce one incident. Payment backlog age now includes conflict-only evidence.
- Orders use the stored UUID in consent calculations, journal references, receipts, pickup proofs and family reports. Multi-child edits preserve omitted items. A report checks child-level consent and includes explicitly confirmed changes. Family reconciliation flags duplicate and unknown exclusions.
- A new test exposed duplicate lifecycle steps on idempotent retries. Fresh audit entries distinguish REPLAY from OK so a successful retry remains auditable without appearing as a second business event. Historical OK entries from before this change may still include repeated requests. They have not been rewritten.
- Hindi and Bengali print views now render translated check names, return states and drawer statuses. The translation dictionary and guest-service integration tests were read in part only.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/payment-inbox.mjs | 1-153 | 5211f358f84df5bb |
| scripts/family-control.mjs | 1-67 | bd8599173a743dcf |
| apps/worker/main.ts | 1-150 | ed173465e758ee9e |
| apps/api/main.ts | 1-566 | de1dc44c7784f97a |
| apps/api/orders.ts | 1-670 | b98564edf67f8488 |
| apps/api/guestChanges.ts | 1-201 | 2cb9529f74477854 |
| apps/api/guestService.ts | 1-277 | 8679450a09982d1a |
| apps/api/guestAccess.ts | 1-115 | b59f8d2eb69b192f |
| apps/api/backlog.ts | 1-33 | b94d1bcffd7a9070 |
| apps/api/family-report.ts | 1-378 | be2bb4230b663aa7 |
| apps/api/familyReturns.ts | 1-69 | f8dafe59c37d2bd4 |
| apps/api/admission.ts | 1-43 | d0437342c49893b0 |
| apps/api/readiness.ts | 1-19 | 6a1c0be92b37a24d |
| apps/admin/FamilyJourney.tsx | 1-820 | 050d0da877737cfb |
| packages/contracts/family-report.ts | 1-98 | ef699a128189889a |
| database/018.sql | 1-18 | 710d1fe647b95bd8 |
| database/052.sql | 1-101 | 44f451dab24f9d4a |
| database/075.sql | 1-17 | b9c1979e13aaa501 |
| database/079.sql | 1-14 | b59d714f6355748b |
| database/080.sql | 1-12 | 7ee1455dbb07a1cb |
| database/085.sql | 1-18 | 2cfd27ed82a5496e |
| database/092.sql | 1-12 | a1c7da700d9f990c |
| database/094.sql | 1-12 | 69ac056e8d036a17 |
| database/100.sql | 1-38 | 9b8757e758e72c79 |
| database/122.sql | 1-6 | ff57e461808e2059 |
| tests/external.mjs | 1-229 | cd26d5401ed5977e |
| tests/family-access.mjs | 1-300 | 519cf9675c5dabc5 |
| tests/family-report.mjs | 1-255 | 615ccbb9a15e08b5 |
| tests/family-report-ui.mjs | 1-231 | 0050d1c35e210a9e |
| tests/family-receipt.mjs | 1-23 | fa038fc5a6026480 |

## Checkpoint at 10:50 UTC

78 distinct files and 10,104 lines logged. Four isolated PostgreSQL restore drills matched. cguest2 passed 26 tests after fixing the replay found by the new history assertion. cwarehouse passed seven and caccess passed eight. cexternal passed three loopback callback and audit relay tests. cfamily passed five report, PDF and Chromium checks including Hindi and Bengali print labels. TypeScript, Next.js production build, handoff, contract generation and whitespace checks passed. No live provider, hardware or cloud validation.

Next review apps/api/telemetry.ts, core.ts, identity.ts and gate.ts, then guest payment register and staff payment screens. The partial reads of apps/admin/schoolPrint.ts and tests/guest-service.mjs remain outside the count. Preserve earlier edits. No commits, pushes or deployment.

## Access, callback dates, audit receipts and migrations

- Allowed guest sign-out under an incident pause and verified token retirement. Removed the staff desk's 200-invitation cutoff and blocked resending a failed invitation for a user who has since enrolled. The full list could benefit from pagination for very large staff histories.
- A conflict received on a later IST date now updates both affected payments in desk filters and Excel. Added latestConflict to the API contract and regenerated the client. Kept the previous digest and linked the contract change explicitly in handoff verification. The initial stale metadata check failed as designed. The desk now searches prior reviewers and avoids an empty resolution menu after escalation.
- Matched the frozen audit dispatch to the event ID, operation, outcome and time before sending. Archive validation compares timestamps. Added checks for non-string receiver tokens, inconsistent no-shipment flags and noncanonical cutoffs.
- Migration planning now rejects malformed UTF-8, NULs and incorrectly cased SQL extensions. The historical SQL and migration ledger were unchanged. The deployment code was inspected only. No cloud calls or releases.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/telemetry.ts | 1-218 | 9ec502652f2ef0a6 |
| apps/api/core.ts | 1-111 | 3d354b98750ad411 |
| apps/api/identity.ts | 1-123 | 728811e6b066c861 |
| apps/api/gate.ts | 1-107 | 7a46670854a2259c |
| apps/api/admission.ts | 1-43 | d0437342c49893b0 |
| apps/api/readiness.ts | 1-19 | 6a1c0be92b37a24d |
| apps/api/paymentRegister.ts | 1-160 | f380979ed1aa6ddc |
| apps/api/paymentCases.ts | 1-277 | 156b2be18094a92a |
| packages/payment-queue.ts | 1-28 | 0e333e60e2a9a5ed |
| apps/admin/PaymentCases.tsx | 1-405 | e3c3150ffdf2528f |
| apps/admin/GuestCashHistory.tsx | 1-85 | 61136b8ea0336d42 |
| apps/admin/IncidentGate.tsx | 1-163 | c283c1bc8a5e3063 |
| apps/admin/Access.tsx | 1-207 | 62cda9a3a40780ee |
| apps/customer/next.config.mjs | 1-36 | 5b826e0c3f4f3c62 |
| database/010.sql | 1-34 | 71d4b211c3a3088b |
| database/013.sql | 1-7 | 7a21fdf7eed21ab9 |
| database/target.mjs | 1-60 | 3aee66f2bc4c88ee |
| database/shop-hosts.mjs | 1-17 | 1157b69d7ad6f61e |
| database/migrations.mjs | 1-118 | 45482e230cc9ade1 |
| database/run.mjs | 1-116 | 6d0b7353e2c3d733 |
| scripts/db.sh | 1-22 | 9bb3b73c2f2f653e |
| scripts/candidate-digests.mjs | 1-16 | f4690e18eeca45c0 |
| scripts/health-signals.mjs | 1-28 | 572193e35c83a11e |
| scripts/invitation-delivery.mjs | 1-63 | c7766183a489da78 |
| scripts/staff-invites.mjs | 1-63 | 1c3df2e209c12d86 |
| scripts/ses-transport.mjs | 1-26 | 0bbd4141a881cbc4 |
| scripts/hosted-auth-test.sh | 1-112 | f49fb6ba56cc78f6 |
| scripts/cutover.mjs | 1-171 | 984a69cefa7408ba |
| scripts/audit-relay.mjs | 1-134 | bc9a3ac468cae0ba |
| scripts/audit-inbox.mjs | 1-201 | e7e38ee7fafa609d |
| scripts/shop-hosts.mjs | 1-2 | fb7ec074b9e2b920 |
| scripts/check-ingress.mjs | 1-49 | cdd6ca9b4fa6a630 |
| scripts/check-handoff.mjs | 1-236 | c2105b6471231167 |
| scripts/lightsail.mjs | 1-100 | 922aa27411995bd6 |
| tests/identity-offline.mjs | 1-432 | 680faca4fc881d44 |
| tests/admission.mjs | 1-140 | 9f9206ed9a3f3466 |
| tests/identity-ui.mjs | 1-95 | 9b421aa3ace2523f |
| tests/service-ui.mjs | 1-765 | 3e3e920236f4cfa8 |
| tests/office-fixtures.mjs | 1-137 | 9ad6e30bccbdc46b |
| tests/hosted-auth.mjs | 1-54 | b3b3a527520e4399 |
| tests/cutover.mjs | 1-199 | 106b1a7ebd2b037d |
| tests/ses-transport.mjs | 1-52 | 55138da147087b85 |
| tests/external.mjs | 1-237 | cb410a95560ce88e |
| tests/audit-inbox.mjs | 1-89 | 72e5fe751607cd49 |
| tests/handoff.mjs | 1-126 | 0b5cd24791eea6da |
| tests/migration-files.mjs | 1-121 | e2781f9fa1d550d9 |
| tests/merged-migrations.mjs | 1-384 | f6cc41fd49f3640f |
| apps/api/cardEvidence.ts | 1-6 | 511ca95eadc38c62 |
| apps/api/cashEvidence.ts | 1-35 | c050139ba053d935 |
| apps/api/payouts.ts | 1-103 | 6255602dbd0d4bde |

## Checkpoint at 11:00 UTC

121 distinct files and 15,606 manually read lines logged. The handoff and generation checks passed after updating the contract history. dunit3 passed 134 checks. dmerged upgraded 18 historical fixtures twice, preserved 125 migration hashes and demonstrated rollback. doffline passed 13 tests and dguest passed 27. dservice built both Next.js clients and recorded 34 Chromium checkpoints. All three database restores matched. dexternal passed 13 admission, inbox and cutoff tests and three local callback and relay tests. dprofile passed the isolated TLS authentication simulation. No live credentials or provider tests.

The payout lookup and independent decision paths now handle uppercase UUIDs consistently. Partial reads of tests/guest-service.mjs, packages/contracts/responses.ts, apps/admin/schoolPrint.ts and generated artifacts are excluded. Continue with apps/api/accounting.ts, adjustments.ts, attribution.ts, bank.ts, bankChanges.ts and bankMapping.ts in order. Check evidence references against the cash and card paths and continue the outstanding API, UI, SQL and test files. Keep the production HOLD.

dguest2 passed the guest suite including uppercase lookup and attestation regressions after the payout change. Reconciliation and the fourth restore matched.

## Accounting, bank corrections, catalogue and routed evidence

- Commission agreements take a journal lock compatible with normal writers to serialize their closed-period check with accounting close. Canonicalized accounting, commission, landed purchase and correction UUIDs. Cost bill and bank undo journal sources now use stored UUIDs even when incoming letters are uppercase. Rejected invalid year zero and future general bank rows before committing a batch. Kept offsetting opening amounts as exact integers until netting by account.
- Checked separator variants during ISBN intake, catalogue publication, alias creation and exact search. Added tests for invalid separated ISBNs, conflicts with existing codes, and lookups in both directions. Only the affected first 260 lines of apps/api/sales.ts were revisited in this pass.
- Representative and agreement checks share a transaction lock per document fingerprint so two accounts cannot simultaneously submit the same document for incompatible purposes. Invalid document dates are rejected. Partial reads of tests/routing.mjs and tests/costing.mjs are not counted.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/accounting.ts | 1-457 | 4a44c521f13ca0f5 |
| apps/api/adjustments.ts | 1-183 | 096fa69e844ba771 |
| apps/api/attribution.ts | 1-291 | e2b14fdf522effad |
| apps/api/bank.ts | 1-209 | 0425661d908da836 |
| apps/api/bankChanges.ts | 1-149 | 4110621a6f0b9e85 |
| apps/api/bankMapping.ts | 1-136 | 59de3a77a57b659a |
| apps/api/finance.ts | 1-191 | 8d211ccb7b195989 |
| apps/api/commissionControl.ts | 1-268 | 025893b898f1a908 |
| apps/api/books.ts | 1-258 | 16d920c687c29c9e |
| apps/api/bookshop.ts | 1-118 | 885d107eec5058f6 |
| apps/api/catalogue.ts | 1-319 | 5d0b8b00e6b80015 |
| apps/api/collectionChanges.ts | 1-205 | 1954de1a7091d0c1 |
| apps/api/costing.ts | 1-303 | 1edab8bf9eaa3718 |
| apps/api/routeAgreements.ts | 1-284 | 9cb757b72ebee356 |
| apps/api/routeChecks.ts | 1-195 | d5f28e23a2d51a26 |
| apps/admin/e2e.mjs | 1-314 | 99442237f5cd8221 |
| packages/sku.ts | 1-8 | 3131550c6c9239d5 |
| packages/contracts/bookshop.ts | 1-97 | 56dd66f1530bf077 |
| database/020.sql | 1-9 | fc35439ee8cfc564 |
| database/047.sql | 1-88 | c1e669ee86b213b7 |
| database/050.sql | 1-106 | 613618951354a4a6 |
| database/051.sql | 1-124 | 3ec698a2daea3206 |
| database/060.sql | 1-56 | 91b88b205e613465 |
| database/061.sql | 1-48 | a37042fe6add478c |
| tests/accounting.mjs | 1-366 | 2f0c0ee084537a57 |
| tests/bank-changes.mjs | 1-482 | 9449fa199cc2fb48 |
| tests/attribution.mjs | 1-307 | a18e0a6140ea2656 |
| tests/supplier-bank.mjs | 1-373 | 76b2bd374532532f |
| tests/bookshop.mjs | 1-109 | 70e399bce844763c |
| tests/catalogue.mjs | 1-69 | bbd12cc3ddc98dbb |
| tests/catalogue-intake.mjs | 1-246 | 647daf256aa9d607 |
| tests/catalogue-plans.mjs | 1-27 | 0b656cc1e7ca508e |
| tests/erp.mjs | 1-562 | 5393aab088e051f6 |
| tests/pdf-text.mjs | 1-17 | 492ce075c077667c |
| scripts/count-fixture.mjs | 1-7 | 0d529b06521efdf4 |
| tests/openings.mjs | 1-24 | b4defe9948f32687 |

## Checkpoint at 11:11 UTC

- Cumulative distinct file coverage is 157 files and 22,611 lines at their recorded revisions. Review remains open.
- Passed accounting (10, repeated after edits), bank changes (12), attribution (5), supplier bank (5), catalogue (7 plus query plan checks), routing (17), and ERP (16). The first standalone ERP run omitted the J01 browser sale and failed two stock assertions. Reran the full prerequisite sequence with both production builds, ten browser checks including J01 and staff activation, and the API restart. All passed. The eight successful disposable PostgreSQL runs reconciled and restored with identical control totals. Generation, handoff and diff checks passed.
- Next review apps/api/control.ts, curriculum.ts, custody.ts, deliveries.ts, dock.ts, then other API files against recorded coverage. Check remaining date casts, expense assignment cancellation and route evidence concurrency. Finish sales.ts, tests/routing.mjs and tests/costing.mjs. Production stays on HOLD.

## Controls, curriculum, receiving, inspections and payables

- Fixed case-sensitive published recipe keys when a reviewer passes an uppercase draft UUID. Reviewed drawer custody, dock staging, rejected shipments, inspections, replacement receipts and their reporting. Verified ISBN checksums before accepting compact scans of separated ISBNs at returns and replacement intake. Proprietary labels and unbarcoded SKUs retain exact comparison.
- The return inspection desk omitted opening balances and routed supplies, and missed carried advance postings in its ledger comparison. It now reads the same supplier positions as Finance and independently totals all Payable journal lines. Added comparisons after applying and reversing advances, and after a split publisher set-off and partial reversal.
- Prevented year zero and unsupported numeric zone offsets in command contracts. Batch preview, proposal and approval recheck calendar years, keeping historical proposals readable. Fixed the admin preview's missing date error after the first build. Only the changed date inputs of packages/contracts/index.ts were examined here. Generated build metadata remains outside the manual totals.
- Exercised simultaneous cross-school proposals with the same document fingerprint. The first fixture used revision one of a now third-revision agreement and correctly returned STALE_VERSION. The corrected test requires one successful proposal, a distinct-evidence rejection and exactly one stored document across both tables.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/control.ts | 1-636 | 49e98f96ac980465 |
| apps/api/costSheets.ts | 1-221 | c3c97bcb23cc264e |
| apps/api/curriculum.ts | 1-63 | 9e5d66c06c51468f |
| apps/api/custody.ts | 1-245 | 7b14f4e84e7df55c |
| apps/api/deliveries.ts | 1-249 | bd8e5771e28b040c |
| apps/api/deliveryRegister.ts | 1-170 | 0540058763aae47c |
| apps/api/dock.ts | 1-357 | 370405e37319bd4c |
| apps/api/dockIssues.ts | 1-139 | 27ec69a5ad851b28 |
| apps/api/fulfilment.ts | 1-114 | bb9ad78e67329620 |
| apps/api/gate.ts | 1-107 | 7a46670854a2259c |
| apps/api/inspection.ts | 1-105 | 2d5e7ed207663aac |
| apps/api/invoiceAdvances.ts | 1-78 | 7b2bb1f22bdf7c81 |
| apps/api/publisher.ts | 1-142 | 35c6eb856346c4e3 |
| apps/api/returns.ts | 1-200 | b9cc859e4ded550c |
| apps/api/catalogue.ts | 1-327 | 9007323e483f95bc |
| apps/admin/Controls.tsx | 1-418 | 3f48ef6c3b275cf0 |
| apps/admin/useFinanceCommand.ts | 1-29 | b49b39e4d119d5cb |
| packages/cash.ts | 1-6 | b2f5f948e2eb9f2a |
| packages/contracts/calendar.ts | 1-8 | c1fb4538441f8a5b |
| packages/contracts/control.ts | 1-310 | 6668a6b9995c11f9 |
| packages/contracts/partyStatement.ts | 1-35 | f0573cbea5eb9888 |
| packages/contracts/fulfilment.ts | 1-77 | 065120b2233497dd |
| database/027.sql | 1-21 | aa5c4e5ad37da246 |
| database/093.sql | 1-53 | fec8101c19fffb53 |
| database/103.sql | 1-49 | 172afcb4666fccde |
| database/105.sql | 1-20 | 2c62f03201ff0ca2 |
| tests/curriculum.mjs | 1-298 | 8b2e3a3fdc8a1e29 |
| tests/controls.mjs | 1-1088 | 5ba63efb8b43f4a7 |
| tests/dock.mjs | 1-562 | d78589ad27244f83 |
| tests/dock-issues.mjs | 1-243 | 967d411cd3ceb745 |
| tests/routing.mjs | 1-972 | 5b8c77661dbbce75 |
| tests/settlement.mjs | 1-308 | 2c086eefb70a55d2 |

### Additional custody and reversal review

| File | Lines | File hash |
| --- | --- | --- |
| tests/cash-custody.mjs | 1-362 | 399245efc04177b5 |

## Checkpoint at 11:20 UTC

- 187 distinct files and 29,948 lines at recorded revisions. The latest successful suite runs passed 58 checks across curriculum (4), dock (4), controls (17), routing (18), supplier settlement (7), delivery returns (3 including mobile-width Chromium) and combined dock exceptions and cash custody (5). Each suite group reconciled and restored with identical totals. Rebuilt the admin app successfully. Contract generation, handoff and diff checks passed.
- Continue with apps/api/customerActions.ts, office.ts, orderStatement.ts, partyStatement.ts, payee.ts, pickup.ts and the remaining API files. Finish sales.ts, tests/costing.mjs, tests/delivery-returns.mjs, inspect expense assignment cancellation and separate query date parsers. Review of generated metadata is incomplete. Production remains on HOLD.

## Statements, customer returns, pickups and school registers

- Corrected physical return references in credit notes, picking and challan translations, canonical refund journal and receipt references, payee and pickup matching, and snapshot IDs. Multi-query desks use repeatable reads. Added date validation, sibling grade and partial release handling, and historical publisher attribution at the IST cutoff. Legacy pooled short quantities flag all affected sibling groups conservatively.
- Serialized expense corrections with cost plan approval and included active estimate links in the release check. Reviewed additions to previously recorded accounting, attribution, controls and routing files. Partial reads of main.ts, profit.ts and the profit, guest-service, pickup and counter tests excluded.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/customerActions.ts | 1-451 | b38ef0c6f66f6558 |
| apps/api/settlements.ts | 1-262 | 06d46da545d08f9c |
| apps/api/office.ts | 1-517 | a19e35981a21106d |
| apps/api/orderStatement.ts | 1-37 | d72ea980cc25b5c6 |
| apps/api/partyStatement.ts | 1-205 | 1a9b048136c950f9 |
| apps/api/payee.ts | 1-112 | 3562e2b1cb76e644 |
| apps/api/pickup.ts | 1-504 | 7c1f56be9d9a7f08 |
| apps/api/paymentRegister.ts | 1-161 | ffc6c672e65f47cc |
| apps/api/printQuotation.ts | 1-329 | 2b43e4364d4de76d |
| apps/api/printSale.ts | 1-256 | 6aab9d4ac2be304b |
| apps/api/staffLabels.ts | 1-137 | 1ff1bf684a2d5a57 |
| apps/api/schoolRegister.ts | 1-425 | b40d725026724bab |
| apps/api/seasonal.ts | 1-45 | cb8cdc64f7830b47 |
| packages/seasonal.ts | 1-29 | c4b46fa0876fe338 |
| tests/register.mjs | 1-95 | 4fa7526ba53cfb07 |
| tests/customer-actions.mjs | 1-402 | ec2d1f1842d7874c |
| tests/controls.mjs | 1-1088 | 070a1437a743763b |
| tests/routing.mjs | 1-998 | 38c2c39eb9756f03 |
| database/039.sql | 1-16 | 92c6f7c72d3050f8 |
| apps/api/accounting.ts | 1-459 | d54b5721cfa7f312 |
| tests/attribution.mjs | 1-327 | ff7c1b59823af8e3 |

## Checkpoint at 11:30 UTC

- 203 distinct reviewed files, 33,819 lines using latest recorded ranges. Isolated PostgreSQL runs passed for counter (3), customer actions (9), routing (19), pickup (8), profitability (29), guest service with register (29), controls (17), accounting (10) and attribution (6). All restored with matching controls. Corrected a statement fixture selecting the wrong customer and a pickup workbook assertion expecting uppercase output before successful reruns. Generated contract, handoff and whitespace checks passed.
- Continue with apps/api/profit.ts, purchasing.ts, quotation.ts, register.ts, replenish.ts, reportLanguage.ts, requisition.ts, sales.ts and unfinished tests. Inspect cross-book proof locking, estimate assignments and raw disposition codes in translated receipts. Production remains on HOLD.

## Profit, purchase and counter review

- School supplies now subtracts carried invoice advances only during their active period. Added a live and historical regression around approval and reversal. The admin workbook includes opening AR in credit limits, ageing without a known due date and running debt. Added application and reversal detail. The invoice timestamp now follows the posting where available.
- Requisition ceilings check contracted purchase value instead of standard valuation. Corrected uppercase UUID handling in requisition documents, shifts, discount decisions, quotes, invoice lookup and edition decisions. Preserved case for arbitrary cart intent IDs. Counter receipts and invoice recovery use a single snapshot. Checkout serializes with discount approval and direct receipt checks serialize with PO approval.
- Added Hindi and Bengali translations for receipt line dispositions, undated openings and default school scope. Only touched sections of main.ts and tests/profit.mjs are excluded. Prior coverage of schoolRegister, printSale and controls updated for these changes.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/profit.ts | 1-428 | c6e774c78d198008 |
| apps/api/purchasing.ts | 1-205 | 4029caea7878389c |
| apps/api/quotation.ts | 1-184 | 36c8d9d1f8d99484 |
| apps/api/register.ts | 1-534 | 21abf848b81411e9 |
| apps/api/replenish.ts | 1-48 | 1c83e22c499b0a79 |
| apps/api/reportLanguage.ts | 1-620 | 1ea6f3eec43b7f19 |
| apps/api/requisition.ts | 1-311 | 3d059c742a319487 |
| apps/api/sales.ts | 1-910 | a6c5306c9e8173aa |
| apps/api/schoolRegister.ts | 1-427 | b1559a27a516785b |
| apps/api/printSale.ts | 1-259 | 2bc3f3b250ab05ac |
| packages/planning.ts | 1-48 | 376dab5b68c5f9d7 |
| database/118.sql | 1-17 | e2d20fca0ed1ae2b |
| tests/requisitions.mjs | 1-331 | 5f9de9c4b45be409 |
| tests/controls.mjs | 1-1099 | 908f7de2a36732de |
| tests/counter.mjs | 1-523 | b387809547557165 |
| tests/staff-documents.mjs | 1-54 | 861a224f629ab412 |

## School quotation archive

- Traced school copy saving, preview consistency, public-only amounts, list pagination and immutable storage. Confirmed strict response validation in main.ts. Build metadata and partially read test files remain outside this pass.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/schoolCopy.ts | 1-108 | ece4d2924d36e825 |
| packages/contracts/schoolCopy.ts | 1-75 | 4788299193622885 |
| packages/contracts/quotation.ts | 1-76 | 89cdc9c21bcc951e |
| database/125.sql | 1-14 | f0141d88afac4bc4 |

## Checkpoint at 11:40 UTC

- 220 distinct files, 38,321 lines using latest recorded ranges. TypeScript build, generation, handoff and whitespace checks passed. Isolated PostgreSQL runs passed 98 tests across profit (30), credit (4), receivables (6), controls (17), procurement (10), requisitions (6), quotation (8), counter (3), staff documents (6) and pickup (8), with matching restore totals. The first counter rerun incorrectly checked HTTP status on a Blob. Replaced that assertion with PDF text extraction in Hindi and Bengali and reran successfully.
- Next review apps/api/saleCosts.ts, schoolRoutes.ts, schoolSetup.ts, sealCounts.ts, shiftControl.ts, sortPlan.ts, suppliers.ts, taskGuide.ts, trade.ts, tradeLinks.ts, workflow.ts and workOrders.ts. Check cross-book proof locking, cost evidence and supplier history. Revisit changed main.ts against its earlier hash and review the remaining tests, SQL, UI, generated files and scripts separately. Production remains on HOLD.

## Sealed delivery evidence, financial references and school workflow

- Migration 126 fixes sealed counter handovers previously compared with loose stock only, and pickup movements previously compared with the wrong journal location. Sums signed moves over the actual bins and selling site for immediate sales and uses each release's distinct bins for pickups. Preserved prior SQL and the 125 verification digest. Updated generated release metadata and operator instructions. This affects historical cost exceptions and reports. Refresh open cost reviews before acting.
- Canonicalized UUIDs for cost repairs, school approvals and links, deposit corrections, payout and collection postings. Added repeatable-read trade listing and matched uppercase rejected shipment references in workflow history. Tested concurrent approval of one proof in cash and accrued expenses. The existing unique proof trigger correctly rolls back one transaction.
- Bounded local guide output by UTF-8 bytes across chunks, rejected truncated encoding and matched Hindi and Bengali recovery and quotation guidance to actual buttons. Rechecked additions to migration and handoff fixtures. Partial reads of main.ts, check-handoff.mjs, ERP, school setup and fulfilment, pickup, profit and browser tests excluded from new file count.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/saleCosts.ts | 1-213 | 06726c2dc651fb6b |
| apps/api/schoolRoutes.ts | 1-162 | ba847b8bf624171a |
| apps/api/schoolSetup.ts | 1-129 | 40d3274c0f4e739b |
| apps/api/sealCounts.ts | 1-187 | e772766699b0dc40 |
| apps/api/shiftControl.ts | 1-231 | 96bcd0688ea3a496 |
| apps/api/sortPlan.ts | 1-146 | c2fd5164d892eafc |
| apps/api/suppliers.ts | 1-88 | 87a7cff41ac0a41d |
| apps/api/taskGuide.ts | 1-451 | e4c0f2de8ce704d7 |
| apps/api/trade.ts | 1-248 | 0b1076d3bcbda709 |
| apps/api/tradeLinks.ts | 1-129 | 13f78b58fdd22c3a |
| apps/api/workflow.ts | 1-229 | 7a741258f453ac51 |
| database/058.sql | 1-137 | a8a43553502c62b0 |
| database/126.sql | 1-32 | 14f0917e43603a69 |
| tests/credit.mjs | 1-223 | 02c369fcac20f25f |
| tests/shift-control.mjs | 1-381 | 20793ce3cc4daf5b |
| tests/guide.mjs | 1-214 | d7ee44b0d76e618a |
| tests/merged-migrations.mjs | 1-402 | cdafa531b9b93f3a |
| tests/handoff.mjs | 1-127 | 490cc79e0c59911b |

## Checkpoint at 11:50 UTC

- 236 distinct files, 41,540 lines by latest logged ranges. Shift controls (7) and school setup (2) passed before 126. After migration 126, 19 historical branches passed repeat upgrade and hash checks, including the previous release's sealed movement mismatch. Handoff mutations (2), guide (6), credit (4), profit (30), pickup (8), school fulfilment (1) and ERP (16) passed. The standalone ERP attempt initially lacked the browser sale required by J01. Both local Next.js apps then built, Chromium completed checkout, recovery and family flows and the full ERP suite passed. Restore control totals matched all completed integration runs. Generation and whitespace checks passed.
- Next review apps/api/workOrders.ts, changed sections of main.ts since its last hash, and the remaining packages, scripts, SQL, staff and family apps and tests. Recheck release controls after migration 126 including fresh cutoff, staged local profile and restore. Production remains on HOLD.

## Work orders, warehouse replay and import controls

- Normalized work order UUIDs before stock and document lookups. Rechecked expiry with wall time after locks for approval, acceptance and packing. Added a PostgreSQL blocking regression and uppercase ID cases. Rechecked main.ts changes since its prior full read and deduplicated the snapshot operation list without changing membership.
- Prevented phantom complete sets on empty plans and sorted duplicate denials after same-time receipts. Verified all 17 training checkpoints at their cutoffs, unique events, pack and dispatch inspection links, bank match and physical controls before presenting the recording. This only checks internal consistency of the synthetic recording.
- Statement preview now rejects year zero, prevents non-ASCII references from changing identity during uppercasing and requires deliberate selection when two possible reversal columns exist. Legacy mapping checks quoted kind headers with surrounding spaces and unsafe Unicode text. A pending template cannot overwrite newer manual selections.
- Isolated work orders (12), fulfilment (7), dock (4), dock exceptions (1) and school fulfilment (1) passed with matching restored totals. The first dock builds caught a TypeScript narrowing issue in the new replay validation, corrected before reruns. Unit and checkout rehearsal (23) passed with APP_ENV=test and loopback access after a sandbox denial. Intake (12), strict cutoff and the local hosted-auth simulation also passed.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/workOrders.ts | 1-569 | bca66463b3650869 |
| apps/api/main.ts | 1-580 | f5f2edbffb5ec586 |
| tests/work-orders.mjs | 1-436 | a828227212500244 |
| tests/fulfilment.mjs | 1-360 | be57a6ddc1047fd1 |
| database/041.sql | 1-46 | cbf631e2cf980d39 |
| database/042.sql | 1-34 | b03e7a50f58b8e66 |
| database/043.sql | 1-58 | 3f03a976e2e224aa |
| packages/sorting.ts | 1-235 | 9779846e4c71224e |
| packages/workflow.ts | 1-243 | 4a69a34651502ac9 |
| packages/training.ts | 1-216 | 38babff52d6edf55 |
| packages/checkout-rehearsal.ts | 1-88 | 75dadce7a67e4855 |
| packages/contracts/deliveries.ts | 1-57 | e44f990d75cb8346 |
| packages/contracts/returns.ts | 1-125 | 9c0c0004312bb66d |
| packages/contracts/training.ts | 1-91 | 5dacd71925c696ef |
| packages/contracts/workflow.ts | 1-123 | 12ba5582d0ce707f |
| packages/family-pickup.ts | 1-82 | 603123d8e4657187 |
| packages/control-mapping.ts | 1-148 | 75460597713ca87f |
| packages/intake.ts | 1-181 | 0b83dd0860e65353 |
| packages/source-table.ts | 1-451 | e1074d2d62a76997 |
| packages/statement-import.ts | 1-145 | fdd9e2c8c05cdeb1 |
| apps/admin/ControlMapping.tsx | 1-109 | ce55745655a64861 |
| apps/admin/ColumnMap.tsx | 1-437 | bf740a80870845df |
| apps/admin/StatementMap.tsx | 1-135 | fd3108202e286024 |
| tests/unit.mjs | 1-601 | 74d07b67f0a5c10a |
| tests/bookshop-simulation.mjs | 1-78 | 4ba56224976b049d |
| tests/dock.mjs | 1-562 | d78589ad27244f83 |
| tests/intake.mjs | 1-331 | 97d4fc3fa3b9bd4c |

## Shared staff and family UI

| File | Lines | File hash |
| --- | --- | --- |
| tests/service-ui.mjs | 1-765 | 3e3e920236f4cfa8 |
| tests/finance-ui.mjs | 1-334 | e3ba48d86a76637a |
| tests/office-fixtures.mjs | 1-137 | 9ad6e30bccbdc46b |
| scripts/test-work-orders.sh | 1-28 | ebae0d161502d93d |
| packages/ui/TaskGuide.tsx | 1-152 | 18f34daad264a18b |
| packages/ui/shared.tsx | 1-218 | 0d8d158dd9e2b72f |

## Checkpoint at 12:01 UTC

- 265 distinct files and 47,665 lines by latest ranges. Generation, handoff and whitespace checks passed. Finance Chromium including bank mapping passed and restore matched. Check .local/ksvc.log for the full service run and .local/lsvc.log for the fresh service build after shared.tsx changes (invalidating pre-offline responses and parsing paise directly as digits). Verify a delayed response across disconnect/reconnect and safe-integer paise boundaries in follow-up tests.
- Next manual review packages/office-source.ts, remaining contracts, shared stylesheet, generated client and remaining SQL, screens, scripts and tests. Production remains on HOLD.

## Pickup lock ordering, service reachability, office previews and historical migrations

- Traced the original pickup and refund definitions through partial issue, cross-shift refund, drawer, exchange, card exception and guest disbursement changes. Reviewed historical supplier, stock, sales and reporting definitions alongside the active replacements. Kept applied migrations intact. Superseded definitions are included in source coverage only. This does not certify every possible populated historical upgrade.
- A receipt locked stock before the pickup while issue and cancellation took those locks in reverse. These operations now lock the relevant stock and loose bag destination rows first. Added two real PostgreSQL contention checks. All eight pickup tests passed and restore totals matched.
- Extended consistent snapshots to stock, bank, cash, costing and offline review panels. Reviewed changed routes against the earlier full main.ts pass.
- Reused exact high-value financial book formatting across both web clients. Tested the highest 100 safe integer paise amounts. Office previews now check ZIP metadata agreement, worksheet identity, hidden groups, omitted Word cells and unsupported formula results.
- The first fresh service build found that relying on navigator.onLine prevented a reachable local server from reporting HOLD. Keep the disconnect sequence guard and permit a fresh server probe. Added Chromium coverage for late replies and reconnect. After supplying jsqr in the disposable test directory, 33 unit and intake tests, both web builds and the full service browser suite passed, including incident restart, Office previews, refunds and matched restore totals.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/main.ts | 1-582 | a8b762dd714cfe7c |
| apps/api/pickup.ts | 1-522 | 3b6b172b8e98ee79 |
| apps/api/finance.ts | 1-191 | 8d211ccb7b195989 |
| apps/admin/Books.tsx | 1-215 | 28e4b144ad822564 |
| packages/ui/bookhouse.css | 1-291 | 35921a732817f8d6 |
| packages/ui/shared.tsx | 1-212 | ccbde1c25eaf5d25 |
| packages/ui/rupees.ts | 1-23 | 21eb7d3cf7cf6f0a |
| packages/office-source.ts | 1-382 | 0aa49392d38d6908 |
| tests/unit.mjs | 1-614 | 90fa9aa5d07dbb14 |
| tests/intake.mjs | 1-338 | 4b556e466e73a25b |
| tests/service-ui.mjs | 1-814 | 21916cd32a656e2c |
| tests/pickup.mjs | 1-1008 | 3526e0bebc5492d3 |
| scripts/identity-test.sh | 1-62 | fa7d12228acbf42d |
| database/001.sql | 1-26 | 223f80d7472abece |
| database/002.sql | 1-7 | 5589a6b0d2eec96d |
| database/004.sql | 1-13 | c4f49bedd6f5f147 |
| database/006.sql | 1-35 | da6dc085185cc679 |
| database/007.sql | 1-42 | 7a460f45d11a6fee |
| database/008.sql | 1-48 | 9f45dfc60a29b499 |
| database/009.sql | 1-37 | 70e4e4d2d77e839c |
| database/011.sql | 1-64 | 6f1791ab7e250274 |
| database/012.sql | 1-27 | 9ef786734290fb34 |
| database/015.sql | 1-17 | c0eb3f9d6f49aeef |
| database/017.sql | 1-8 | f8e12f5443d1cdba |
| database/019.sql | 1-5 | 97446045683f3fea |
| database/022.sql | 1-13 | bbf7c3a017136daa |
| database/023.sql | 1-35 | c2c34f89905fcd4d |
| database/024.sql | 1-32 | 87ee9ed7343cc35f |
| database/026.sql | 1-66 | 5eeca8d77e237b4b |
| database/029.sql | 1-35 | d2989eb057aff94b |
| database/031.sql | 1-34 | 68b99f1cd2c38744 |
| database/032.sql | 1-18 | ecdd776c8567e339 |
| database/033.sql | 1-45 | eb5fcdd080034688 |
| database/035.sql | 1-59 | aacdf032540f66d5 |
| database/037.sql | 1-11 | 3d669a983b72dfd7 |
| database/038.sql | 1-33 | 4f35c5c024cc5b27 |
| database/040.sql | 1-28 | 14c01c6733db8b91 |
| database/044.sql | 1-78 | ab033ca377c2e6e8 |
| database/045.sql | 1-69 | 87a3aa67e7c458d6 |
| database/046.sql | 1-98 | cc16180c51bb8879 |
| database/048.sql | 1-93 | a9159c7b2975a959 |
| database/049.sql | 1-26 | 2f1e79d844557386 |
| database/053.sql | 1-106 | 7fefb28ed8ae41db |
| database/054.sql | 1-70 | 7a02b4a05f73d46f |
| database/055.sql | 1-85 | 12ee65aee3470614 |
| database/056.sql | 1-96 | 6dbd9b045cf61a07 |
| database/059.sql | 1-104 | fcef1ddfe6ee3156 |
| database/062.sql | 1-38 | 2959b3ad9dbaa5e4 |
| database/064.sql | 1-88 | 71d51e739bf4c4cb |
| database/065.sql | 1-60 | fb872f0824beb63c |
| database/067.sql | 1-25 | 6d467ec7e983c22f |
| database/068.sql | 1-37 | 0386f65b2b04b7d5 |
| database/071.sql | 1-17 | 36dc7ed04e7e805f |
| database/072.sql | 1-8 | 8a0f7e3df5404459 |
| database/073.sql | 1-15 | 4567352892200a2e |
| database/096.sql | 1-12 | c632103c010a20ac |
| database/102.sql | 1-16 | 603e539e947837fc |

## Handoff and ERP coverage refresh

- Rechecked both changed files against their earlier reads. The handoff now checks the intermediate contract hashes and migration boundary. The ERP regression checks the sealed checkout evidence. Reviewed catalogue identity, payee controls, treasury openings, counter returns, and worker heartbeat definitions.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-handoff.mjs | 1-238 | 7f3675e1468ff2b3 |
| tests/erp.mjs | 1-564 | 8166a0622bb74862 |
| database/074.sql | 1-8 | 39d0d8ab9d27a21d |
| database/077.sql | 1-31 | f5d380e6ed5daf07 |
| database/078.sql | 1-26 | 0e55117d3535fb5a |
| database/081.sql | 1-16 | bea83d3dbc4407fb |
| database/082.sql | 1-16 | 5a8dc1297d4e76e4 |
| database/083.sql | 1-11 | 6b211eb1191dfdc6 |
| database/084.sql | 1-36 | ad76e97d3373c1ae |
| database/086.sql | 1-33 | 1b3801a65419b7e8 |
| database/088.sql | 1-60 | c5f64748c7c795ed |
| database/089.sql | 1-20 | b691cd001ae29d1e |
| database/090.sql | 1-13 | 88d3d31969c446ee |

## Checkpoint at 12:11 UTC

- Latest verified ranges cover 326 distinct files and 51,882 lines. Every recorded file matched its latest hash. Bank changes (12), cash custody (4), identity and offline (13) and costing (7) passed with identical restore totals. Generation, handoff and whitespace checks passed. The earlier web run before the connectivity edit also completed successfully.
- Resume with unlogged SQL from 097 onward and database/schema.json. Then review contracts/index.ts and responses.ts in bounded ranges, generated client, remaining screens, scripts and tests. Check historical return and opening-balance fixtures against active definitions. No deployment or production acceptance. Production remains on HOLD.

## Historical and current definitions

- Read the remaining migrations, including the live expense view versus historical reporting, deferred exchange evidence, supplier evidence amendments and school proposals. Kept applied migrations unchanged.

| File | Lines | File hash |
| --- | --- | --- |
| database/schema.json | 1-4 | d0cbd58dae5ebf80 |
| database/057.sql | 1-213 | a3e9cee086835b65 |
| database/097.sql | 1-7 | 673c4648e8aeb4a3 |
| database/098.sql | 1-9 | e25d6f2bb2a0da17 |
| database/101.sql | 1-6 | a300e5d993322e2b |
| database/104.sql | 1-15 | 48382ad999c8ed33 |
| database/106.sql | 1-79 | 8fea68ae43d536ec |
| database/107.sql | 1-48 | 6b10315f246f769b |
| database/108.sql | 1-27 | 29754ea10095e3fd |
| database/109.sql | 1-37 | eeecd0062f01d5cc |
| database/110.sql | 1-68 | 203c5d4c47af13b4 |
| database/111.sql | 1-2 | 0a69dead33e1d65d |
| database/113.sql | 1-41 | c121bda8984c5cfc |
| database/114.sql | 1-50 | 38de4f961e90bde3 |
| database/115.sql | 1-32 | fd1b66b3a5be6096 |
| database/116.sql | 1-48 | 5032497d057979f6 |
| database/117.sql | 1-25 | 8433c46a81ebc638 |
| database/119.sql | 1-19 | e80a64bd7ed4a163 |
| database/120.sql | 1-21 | 5b4efdd7d06fe896 |
| database/121.sql | 1-20 | 8ccf6e06d43cc28a |
| database/123.sql | 1-16 | 8cc268cb547e5632 |

## School reporting, trade assignment and supplier cost screens

- Historical reports exclude registrations approved after the cutoff. Events without a recorded registration date remain visible. A real TOTAL event retains its identifier while the combined margins row gets a distinct label. Include supplier-only adjustments in channel breakdowns.
- Resolve trade assignment history against the approved school revision on the original request. Show that year after later reassignment or removal, export it, and disable approval for visibly superseded requests. Extended the generated contract and preserved the earlier fingerprint and its test scope in the handoff chain.
- Supplier link removal now requires an explicit selection. Refresh clears stale supplier choices, and unlinked lines no longer display the removal request as an active allocation.
- Updated coverage for previously reviewed sources. Partial edits to responses.ts and tests/profit.mjs and generated artifacts are excluded from manual coverage.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/profit.ts | 1-433 | bdaa1164e4890a1e |
| apps/api/register.ts | 1-534 | b41042dde94cda75 |
| apps/api/tradeLinks.ts | 1-132 | 064bb743c2db0a83 |
| scripts/check-handoff.mjs | 1-250 | 8f6ba32a87d4a97f |
| tests/school-setup.mjs | 1-298 | c9ebfe0bca3890ae |
| tests/profit-ui.mjs | 1-684 | ba8ef5a20494e131 |
| apps/admin/Profit.tsx | 1-375 | ad3edf530e33e614 |
| apps/admin/PrintLanguage.tsx | 1-17 | 9f691cd9e3dbac4f |
| apps/admin/SchoolRegister.tsx | 1-162 | e3fe6b23d405ece6 |
| apps/admin/SchoolLinks.tsx | 1-251 | 1ccd232ad1554a32 |
| apps/admin/SchoolSetup.tsx | 1-451 | 7af7528516f0ed55 |
| apps/admin/TradeSchools.tsx | 1-229 | 6cb2f2b869201f99 |
| apps/admin/SaleCosts.tsx | 1-258 | 1fb4cf9163d060d5 |

## Checkpoint at 12:20 UTC

- 356 distinct files and 55,414 lines match their latest manual review hashes. All database files now have coverage. Unreviewed generated sources, training data and other files are not counted.
- Passed 30 profit, 3 school setup and 5 supplier bank tests. Reran the 30 profit tests after changing trade history. Final isolated admin build and Chromium profitability workflow passed 18 checkpoints, including explicit unlink and refresh. PostgreSQL reconciliations and restored controls matched across all these runs.
- The handoff check initially caught the new contract fingerprint. Added exact schema and prior hash checks before replaying the older comparisons. Generation check, handoff validation and git diff --check now pass. Production remains on HOLD.
- Continue with packages/contracts/index.ts and responses.ts in numbered sections, remaining apps/admin components starting with Accounting and Aliases, then unfinished tests and scripts. Keep generated artifacts and training fixtures separate from authored source coverage.

## Contracts and staff finance screens

- Read both route and response modules in sequence. Journal keys now reject values beyond the PostgreSQL signed bigint range before lookup, preserving exact large IDs. Validated request text rejects NUL and isolated surrogates before storage. Login and activation credentials remain separate. Checked generation and handoff with the existing fingerprint.
- Prevented invalid default beneficiaries for long school names, accidental approval from Enter in an accounting note, stale fixed fee selection and expense correction reuse. Bound allocation drafts to the original source revision and amount. Cost and supplier bank retries now use in-memory command keys. Statement contents no longer get copied into DOM attributes and filter scope follows the last successful response.
- Separated return lookup and exchange controls from the new return form. A payout confirmation interrupted during submit or refresh now blocks another confirmation until staff verify that specific return. Partial changes to apps/admin/pages/index.tsx and tests/warehouse-ui.mjs are excluded.

| File | Lines | File hash |
| --- | --- | --- |
| packages/contracts/index.ts | 1-834 | 9e69dc7f90c806dc |
| packages/contracts/responses.ts | 1-705 | 7c07d7a67a821827 |
| apps/api/main.ts | 1-594 | 8e55a4292b4be2a4 |
| apps/api/accounting.ts | 1-463 | ea07acd44c6644a0 |
| tests/bank-changes.mjs | 1-498 | 4a427ea52db5e826 |
| tests/service-ui.mjs | 1-822 | 0085a608c858ec35 |
| tests/attribution-ui.mjs | 1-100 | 7bcb3a91d290c6ea |
| tests/accounting-ui.mjs | 1-338 | f3251ec1da3a1621 |
| apps/admin/useFinanceCommand.ts | 1-31 | 52e411a1565157bb |
| apps/admin/Accounting.tsx | 1-533 | 080de7502160b2a1 |
| apps/admin/Aliases.tsx | 1-38 | 43d3b5d9ec744dda |
| apps/admin/Attribution.tsx | 1-474 | eeda3edf6a88d350 |
| apps/admin/Commission.tsx | 1-466 | 11045c889746a9c4 |
| apps/admin/BankChanges.tsx | 1-190 | 9c446e8ff73b8e2c |
| apps/admin/BankReconciliation.tsx | 1-494 | f69c84924e8df659 |
| apps/admin/ReturnHistory.tsx | 1-305 | eb639a35a1e7b825 |
| apps/admin/ExchangeQueue.tsx | 1-176 | 59d200fb04a81eb4 |

## Carton checks, catalogue, claims and costing

- Completed warehouse browser test review and added an isolated receiving scenario to ops. Carton outcome changes clear the old evidence. Quantity or decision edits require a fresh verification check. The scenario checks a partial handback then clears the residual and shelves the accepted copy.
- Removed self-review actions from the counter claim screen. Fixed publisher pricing mode reset, historical cost form identity and minimum costs for partial evidence, and multi-line purchase comparison keys.
- Split spreadsheet rows before trimming individual booklist fields. Reject hidden extra columns, invalid SKU characters and oversize editions before replacing a draft.
- Previously reviewed files were rehashed after inspecting the edits. Earlier partial reads of warehouse-ui.mjs were completed here. No additional coverage claimed for the main admin page.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/CartonIssues.tsx | 1-339 | 4fe6df5afb5ec804 |
| tests/carton-issues-ui.mjs | 1-85 | 1f4bd95f7daa8350 |
| tests/dock-issues.mjs | 1-243 | 967d411cd3ceb745 |
| ops | 1-105 | d4c591a1ea7273fe |
| tests/warehouse-ui.mjs | 1-540 | afee0b63f76218f1 |
| apps/admin/CatalogueCheck.tsx | 1-244 | c93fb0da9596724f |
| apps/admin/CheckoutRehearsal.tsx | 1-104 | b48073c6ceddde48 |
| apps/admin/ClaimDesk.tsx | 1-189 | 5196bc6b755ee449 |
| apps/admin/Controls.tsx | 1-418 | 3e457a8dd3983f49 |
| tests/recovery-ui.mjs | 1-124 | 4723efbc88e84f1a |
| scripts/recovery-ui-test.sh | 1-18 | 286c976c3632fa7c |
| apps/admin/CollectionHistory.tsx | 1-240 | 5b32219f0613cf69 |
| apps/admin/Costing.tsx | 1-491 | 0608e0685bb10699 |
| tests/profit-ui.mjs | 1-687 | 31707b0f6e3b8d61 |
| apps/admin/Curriculum.tsx | 1-123 | cbc063e5f2a2c23b |
| packages/booklist-paste.ts | 1-15 | 701baffa4da9ad89 |
| tests/unit.mjs | 1-624 | f2406ae36b3adb21 |

## Checkpoint at 12:40 UTC

- Current manual coverage totals 379 distinct files and 62,599 lines with matching hashes. This is a partial repository review.
- Passed 34 isolated unit tests, bank changes (13), identity/offline (13), profit (30), accounting (10), warehouse (7) and dock issues (1). Chromium passed 88 checkpoints across accounting, attribution, cartons, profit, recovery, customer service and warehouse. Reconciliation and restore checks passed on the database runs. Admin typecheck, generated file checks, handoff, ops syntax and diff checks passed.
- Corrected an ambiguous school selector and reran warehouse with seeded data and both apps. Used the isolated test environment after local loopback restrictions. Booklist paste was tested at unit level. Full ops verification and production acceptance remain outstanding. Production remains on HOLD.
- Resume with Custody.tsx, CustomerActions.tsx, DeliveryExceptions.tsx, Dock.tsx and EasternCarrier.tsx in apps/admin. Check stale verification, keyboard submissions and interrupted retries.

## Staff cash controls, fulfilment and guest recovery

- Explicit button choices prevent Enter in a text field from signing cash, approving policies or statements, recording a payout or releasing copies. Custody now retains a retry key for an unchanged command. Corrected review form identity when the pending correction, shift or bank candidate changes.
- Interrupted counter exchanges can resend the original record with the same tender and request key. Tested an interrupted request and an interrupted committed response followed by a stale list. A successful pickup refund is removed immediately, even when the next refresh fails.
- Packing edits, carton edits, changed counts, physical bin scans and altered seals require fresh checks. Updated the carton browser scenario to post intake and shelving through the desk. Added a separate partial pickup and refund browser case to the isolated portal suite.
- Strengthened training reconciliation against contradictory handbacks, pending inventory, self-review and bank timing. Checked the ready-to-print school and family records, replay context, edition evidence, search and filter changes. Prevented self-review on the lost-access desk and suppressed guest recovery codes after hiding the page or closing the panel. Excluded guest and next pickup codes from print.
- Previously covered files are recorded again where patches were reviewed. Repeat reads do not increase distinct coverage.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/Custody.tsx | 1-433 | b345e0fa8b5b179e |
| apps/admin/ShiftControl.tsx | 1-343 | a880dfb5af09f3d3 |
| apps/admin/CustomerActions.tsx | 1-467 | 68b5eb9c57e998d3 |
| apps/admin/explicitAction.ts | 1-13 | 608cdda245771d9f |
| apps/admin/useFinanceCommand.ts | 1-33 | 5b95519d206293cc |
| packages/ui/rupees.ts | 1-23 | 21eb7d3cf7cf6f0a |
| packages/cash.ts | 1-6 | b2f5f948e2eb9f2a |
| tests/custody-ui.mjs | 1-97 | 2cac8e481bb7e37d |
| tests/shift-control-ui.mjs | 1-90 | 5c1fc9f355af8fc1 |
| apps/admin/DeliveryExceptions.tsx | 1-890 | 351231ac763ba17c |
| tests/delivery-returns.mjs | 1-774 | 200b6afc813802a1 |
| apps/admin/Dock.tsx | 1-1147 | b5381711065285de |
| tests/carton-issues-ui.mjs | 1-102 | ca74d1c5d9d4d497 |
| apps/admin/EasternCarrier.tsx | 1-343 | 4dae0a6a25989fd1 |
| packages/contracts/training.ts | 1-91 | 5dacd71925c696ef |
| packages/training.ts | 1-226 | 7b98da704b2497db |
| tests/unit.mjs | 1-633 | 4c6547d5fa280d9d |
| tests/training-replay.mjs | 1-115 | 64543959e5820eea |
| apps/admin/EditionChecks.tsx | 1-275 | 77c8ce0449a58446 |
| apps/admin/StockHistory.tsx | 1-77 | 1cee23f9ddd26593 |
| tests/warehouse-ui.mjs | 1-542 | a5910f969ba3bdb2 |
| apps/admin/ExchangeQueue.tsx | 1-191 | 640c58aff3313047 |
| tests/service-ui.mjs | 1-846 | 5960c9d60fc83d8a |
| apps/admin/FamilyJourney.tsx | 1-820 | 050d0da877737cfb |
| apps/admin/FamilyRelease.tsx | 1-124 | 3d1d8756a57c338a |
| apps/admin/FamilyShop.tsx | 1-406 | ad1b819db5868817 |
| packages/family-pickup.ts | 1-82 | 603123d8e4657187 |
| tests/family-report.mjs | 1-255 | 615ccbb9a15e08b5 |
| tests/family-report-ui.mjs | 1-231 | 0050d1c35e210a9e |
| tests/family-receipt.mjs | 1-23 | fa038fc5a6026480 |
| apps/admin/Pickup.tsx | 1-509 | dfc795cffec4e989 |
| tests/pickup-ui.mjs | 1-77 | 87281d9c17bbf120 |
| scripts/test-v934.sh | 1-78 | 11f54f4833e82fd9 |
| apps/admin/e2e.mjs | 1-314 | 99442237f5cd8221 |
| apps/admin/Finance.tsx | 1-397 | 72c5ec81a41c10c3 |
| tests/finance-ui.mjs | 1-337 | 7b9ba50805ee0e24 |
| apps/admin/FinanceOverview.tsx | 1-400 | ece92894a611a20b |
| apps/admin/fulfilment.css | 1-262 | c7ada3ec945738dd |
| apps/admin/Fulfilment.tsx | 1-798 | c1725bc999142419 |
| apps/admin/SchoolActions.tsx | 1-449 | c51afc67733f1931 |
| tests/school-fulfilment.mjs | 1-591 | c09ebcbbb8a8c903 |
| apps/admin/GuestAccess.tsx | 1-177 | 2f20b9f1e8ce0568 |
| apps/api/guestAccess.ts | 1-115 | b59f8d2eb69b192f |
| apps/admin/Controls.tsx | 1-418 | 48c62bd8655da7fc |

## Imports, invoice arithmetic and independent samples

- Preserve the catalogue command key across a dropped stage or revision response. Check each OCR amount against the quantity, rate and discount using integer paise. Reject contradictory lines despite matching totals and retain the scanner's fractional-rupee truncation rule. Exports remain review notes only.
- Keep physical checks separate across sample versions. Reset recorded counts and verification on a bag change, clear verification on count edits, and hide actions for ineligible roles and failed dispatch cancellations.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/Imports.tsx | 1-361 | b0b26c9eb4305281 |
| apps/admin/InvoiceReview.tsx | 1-227 | a811884b7e69ff34 |
| scripts/invoice_ocr.py | 1-170 | 80cc592757b30220 |
| tests/service-ui.mjs | 1-865 | f453f253c5b80e6d |
| apps/admin/MobileHandover.tsx | 1-286 | 2373a4ebeba47cc6 |
| apps/admin/next.config.mjs | 1-36 | f493cf9033ab52e3 |
| apps/admin/package.json | 1-1 | b30dd5670974366b |
| apps/admin/SampleOpenings.tsx | 1-98 | a464995667c64a8c |
| apps/api/samples.ts | 1-71 | 26bd987340a8ec45 |
| tests/school-fulfilment.mjs | 1-596 | e5fdd9edb45bcd77 |

## Packing bench, statements and replenishment

- Packing refresh clears prior inspection and label context. Pack quantity, dispatch and receipt changes require verification again. Unchanged sample requests preserve the same retry key.
- Cutoff verification requires an explicit choice. Successful snapshot commands clear the action before the archive reload. Requisitions also require explicit decisions and discard old reasons when the reviewed draft changes.
- A failed UPI sign status check no longer leaves a verified badge. The merchant address proposer sees a pending independent review instead of approval actions.
- Reorder calculations keep whole units through large offsetting balances and reject unsafe output quantities.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/Packing.tsx | 1-193 | b56f6890350a1874 |
| tests/warehouse-ui.mjs | 1-550 | d6b23b0e77684d0d |
| apps/admin/PartyStatement.tsx | 1-176 | 2573503c0873bf7f |
| apps/admin/useFinanceCommand.ts | 1-34 | 7b5a6ffaa334c318 |
| packages/contracts/partyStatement.ts | 1-35 | f0573cbea5eb9888 |
| apps/admin/statementLabels.ts | 1-202 | 90596394094fc4d1 |
| apps/admin/PrintLanguage.tsx | 1-17 | 9f691cd9e3dbac4f |
| tests/finance-ui.mjs | 1-340 | 0fb69282fe3f86c9 |
| apps/admin/Payee.tsx | 1-202 | 9c21a302a93bfe1a |
| apps/admin/Controls.tsx | 1-418 | 6048c3089cb6c624 |
| apps/api/payee.ts | 1-112 | 3562e2b1cb76e644 |
| tests/service-ui.mjs | 1-875 | 7730c9019cc613cc |
| apps/admin/Planning.tsx | 1-250 | fa435a98c5a6aa6e |
| apps/admin/Requisitions.tsx | 1-255 | 5152077057341566 |
| packages/planning.ts | 1-52 | 7945ba54d1cc46db |
| apps/api/replenish.ts | 1-48 | 1c83e22c499b0a79 |
| tests/unit.mjs | 1-639 | 95933e4143657a0a |
| tests/planning-ui.mjs | 1-122 | b8ce71852ad52e5d |

## QR decoding and print previews

- Read QR photo limits, local decoding, PDF loading, page and zoom controls, print styles, object URL disposal and error recovery.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/qrReader.ts | 1-50 | bb9534a2e6ed5c6c |
| apps/admin/quotation.css | 1-265 | b671259dc38f8cd3 |
| apps/admin/receipt.css | 1-136 | d39b9acda0721359 |
| apps/admin/ReceiptPreview.tsx | 1-350 | 54ffd66a96ac2c64 |

## Checkpoint at 13:07 UTC

- 421 distinct manually reviewed files and 75,413 lines match current hashes. This checkpoint adds 42 distinct files. Generated build outputs are excluded.
- Local isolated PostgreSQL and browser checks used the d938 logs. Final selected runs passed 35 unit tests, 7 warehouse tests, 3 delivery returns tests and 1 school fulfilment test with browser mode enabled. Another 87 PASS messages cover cash custody, shift control, invoice and statement workflows, service recovery, interrupted multi-language sessions, merchant status, planning, carton receipts, pickup, warehouse, training and family reports. The 12 selected database runs reconciled and restored with identical control totals. The totals exclude repeated runs.
- Admin and customer production builds in disposable test containers passed, along with generated contracts, handoff checks and git diff whitespace checks. Windows blocked the WSL Bash launch, so the portal script syntax check ran in local Docker. No complete ops run or hardware acceptance. The tests were run in successive groups as fixes landed.
- Resume at apps/admin/PublisherClaim.tsx, QuotationSimulator.tsx, ReceivingPoints.tsx, ReturnInspection.tsx, RouteAgreements.tsx, RouteChecks.tsx and Scanner.tsx. Include bookshop.css and desk.css, the remaining admin pages and source directories. Check stale review evidence, post-submit refresh failures and application restart recovery. Production remains on HOLD.

## Staff claims, purchasing, credit controls and workflow replay

- Read staff claim, return inspection, scanner, quotation, route, settlement, supplier, stock, work order, workflow, printing and navigation code. Reviewed related browser tests or changes to previously read tests. Read the bundled QR source separately from the business screens. The main admin page still has only partial coverage, including this pass's settlement key change.
- Changed return and publisher verification, seal counts, supplier disposal and payment decisions, and school receiving points to clear checks after related edits. Guarded input Enter and missing decision buttons. Keyed drafts to the reviewed version and corrected repeated intake keys. Changed route evidence review to use the parent task so refresh failures remain visible.
- Disabled stale settlement, supplier, purchase and work order forms after refresh errors. Removed stale service cases after failed refresh. Added retry keys for mounted requests, correction of routed stock labels, split billing rate validation and a separate saved quotation page cursor with duplicate suppression. Live workflow refresh now serializes outstanding requests and cancels obsolete fetches.
- Corrected the QR notice for the UTF-8 change. Synthetic round trips using installed jsQR passed all 100 automatic M-level label lengths from 1 to 100 ASCII bytes. The diagnostic across all 160 fixed version and level pairs passed 159. Version 23-L failed with every mask. The installed jsQR version 23 alignment table uses 74 where the bundled generator uses 78. Matching that one decoder value in an isolated in-memory experiment passed all four version 23 cases. No changes to installed dependencies. This remains an external decoder limitation outside the automatic staff label range. No physical scanner test.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/bookshop.css | 1-190 | 85e337952de2c37f |
| apps/admin/desk.css | 1-194 | 52ec5bd9632b1e86 |
| apps/admin/workflow.css | 1-257 | 6f2cc16f95ab1dec |
| apps/admin/tsconfig.json | 1-1 | fcc5b6872b25a11c |
| apps/admin/pages/_app.tsx | 1-22 | 27608ec4002925d4 |
| apps/admin/pages/_document.tsx | 1-13 | 9dbd2fdfe43a6b98 |
| apps/admin/school.mjs | 1-296 | 80f3d843ce8dead9 |
| apps/admin/schoolPrint.ts | 1-213 | 977c6205f5a042b7 |
| apps/admin/PublisherClaim.tsx | 1-299 | 8725450d78e864ed |
| apps/admin/QuotationSimulator.tsx | 1-750 | 95208740373d1891 |
| apps/admin/ReceivingPoints.tsx | 1-324 | cddfed68c2188e6e |
| apps/admin/ReturnInspection.tsx | 1-935 | cc10c3accda595d9 |
| apps/admin/RouteAgreements.tsx | 1-346 | 57e9443ea0fcd611 |
| apps/admin/RouteChecks.tsx | 1-296 | 29a4401efba2a142 |
| apps/admin/Scanner.tsx | 1-252 | 77f25b06079c7f11 |
| apps/admin/SchoolOffer.tsx | 1-304 | fc5efa558c73c4db |
| apps/admin/SchoolRecords.tsx | 1-409 | b32379276f0a09e1 |
| apps/admin/SealCounts.tsx | 1-283 | 678c1db2436e2076 |
| apps/admin/Seasonal.tsx | 1-98 | 1fb6741f6c7b6da4 |
| apps/admin/ServiceBacklog.tsx | 1-105 | bccfead6232bc529 |
| apps/admin/Settlements.tsx | 1-385 | c658c5fc4ee49d03 |
| apps/admin/Shortages.tsx | 1-371 | a739cfcd9455d853 |
| apps/admin/StaffNavigation.tsx | 1-106 | afbcad3c57b6e3c0 |
| apps/admin/StockDesk.tsx | 1-740 | 9338584d48f56cc7 |
| apps/admin/Suppliers.tsx | 1-116 | 42dc02328286a343 |
| apps/admin/Workflow.tsx | 1-505 | 20ecf86c6dfe9aea |
| apps/admin/WorkflowRecords.tsx | 1-419 | e96f8d9be2b662ff |
| apps/admin/WorkOrders.tsx | 1-809 | 0db7fda018786ead |
| apps/admin/qr/index.js | 1-462 | 7377be90fc61a402 |
| apps/admin/qr/QR8bitByte.js | 1-21 | 3fb11d3f3ba4f468 |
| apps/admin/qr/QRBitBuffer.js | 1-38 | 0b5de11b341f5dd9 |
| apps/admin/qr/QRErrorCorrectLevel.js | 1-6 | d11a145632cea070 |
| apps/admin/qr/QRMaskPattern.js | 1-10 | b1f5a99876a31fcc |
| apps/admin/qr/QRMath.js | 1-44 | 481fe65cd1a049a3 |
| apps/admin/qr/QRMode.js | 1-6 | 6b8ec04257a2d23b |
| apps/admin/qr/QRPolynomial.js | 1-66 | 76eb786a451ceee0 |
| apps/admin/qr/QRRSBlock.js | 1-298 | 7a92804a1bf69d5a |
| apps/admin/qr/QRUtil.js | 1-272 | 4191ce852ba66124 |
| apps/admin/qr/package.json | 1-1 | d4017d28ab519a45 |
| apps/admin/qr/NOTICE | 1-9 | 0d3eb38f9e9bdd0f |
| tests/warehouse-ui.mjs | 1-565 | 936b5d9d9c8bc952 |
| tests/service-ui.mjs | 1-879 | b122e9726260363d |
| tests/delivery-returns.mjs | 1-782 | 9c0a6ee107126e37 |
| tests/work-ui.mjs | 1-219 | 973df4732bfe4a8b |
| tests/quotation-ui.mjs | 1-233 | 3424bd12c93f9727 |
| tests/receivables-ui.mjs | 1-227 | a89730f86993f83f |
| tests/routing-ui.mjs | 1-419 | 98cbb7e64d180fff |
| tests/training-replay.mjs | 1-130 | 2173fb5d4ef65f99 |

## Checkpoint at 13:24 UTC

- 465 distinct manual file reviews match the current hashes, covering 86,824 lines. This includes 44 additional files. Generated files and partially read files are excluded.
- Final local runs e938returns, e938routing2, e938warehouse4, e938live2, e938service and e938receipts passed 3 delivery returns cases, 7 warehouse cases and 35 unit and intake tests, plus 83 browser PASS messages across routes, quotations, stock, workflow, packing, finance, service and receivables. Each of the six isolated PostgreSQL runs restored with identical control totals. These runs used successive snapshots as changes landed. The first supplier screen build failed a TypeScript event target comparison, corrected before the final warehouse and workflow builds. Handoff, generated files and git diff whitespace checks passed.
- Next start at line 1 of apps/admin/pages/index.tsx (1,816 lines). Cover every branch there including parent Trade refresh concurrency, retries and financial sign-off, then apps/customer and all other uncovered sources. The QR license text is separate from the manually reviewed JavaScript. The full repository review and production acceptance remain incomplete. Production HOLD.

## Counter, staff coordination and family orders

- Walked the staff page through checkout, card reference checks, recovery, shift, cart and queue actions. Retain retry identities, protect pending checkout records, reject corrupt journals and reset confirmations on edits. Guard session and trade refreshes from obsolete results. Removed the competing parent-triggered settlement reload after a browser interruption test showed it could mask a failed read. Checkout coordination across tabs uses Web Locks where available. The fallback storage check alone cannot guarantee atomic cross-tab writes.
- Reviewed both family routes, school and basket components, selection, retry, private slip, language callers and layout. Kept primary child first in combined quotes and invalidated consent on edits. Handle lost responses and shared sign-out, normalize grouped handwritten credentials on both routes, detect access holds without a revision change and suppress actions during review. Language.tsx is still partial and excluded. Rechecked changes to previously reviewed tests and settlement panel.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/pages/index.tsx | 1-1887 | 0ada6912eddbac34 |
| apps/admin/Settlements.tsx | 1-394 | 8163e7947f985fb7 |
| apps/admin/e2e.mjs | 1-323 | 646caf88fa585be9 |
| apps/customer/requests.ts | 1-21 | e90379cec8dbfe26 |
| apps/customer/selection.ts | 1-192 | fb0fd7a3cd4a3ed8 |
| apps/customer/Basket.tsx | 1-276 | 23946cfc14dbc11a |
| apps/customer/Bookshop.tsx | 1-492 | bfabd3ba88d1206e |
| apps/customer/Family.tsx | 1-99 | 5cf6938a88926ff3 |
| apps/customer/PrivateSlip.tsx | 1-93 | a5ad12f833499df8 |
| apps/customer/SetChange.tsx | 1-174 | 99d72e01d608b575 |
| apps/customer/package.json | 1-1 | 62c033c5cbd8a8df |
| apps/customer/tsconfig.json | 1-1 | e6936fb1279ca691 |
| apps/customer/pages/_app.tsx | 1-18 | e9032fe4cf81c003 |
| apps/customer/pages/_document.tsx | 1-13 | 9dbd2fdfe43a6b98 |
| apps/customer/pages/collection.tsx | 1-725 | 8728db1c0e1ba158 |
| apps/customer/pages/index.tsx | 1-1256 | 5ab9141ae25c614c |
| apps/customer/family.css | 1-1120 | eaedfae5abcc7853 |
| tests/counter-ui.mjs | 1-119 | 9a4c1a36728c0efb |
| tests/collection-retry.mjs | 1-101 | 9ad9394ad61d1bfc |
| tests/storage-denied.mjs | 1-66 | 1082b9829d494bb2 |
| tests/service-ui.mjs | 1-894 | 8aab66dde2be9024 |

## Mobile counter service and build entry points

- Clear obsolete approvals, tender inputs and payout actions before requests and refreshes so an interrupted response does not leave a stale payout available. Verify quantities against unreturned units, clear prior item fields and reuse the last identical return request key during mounted retries. The key does not survive an app restart. Refresh history and check the handover record after interruption. Reviewed Expo channel restrictions, entry points, dependencies and TypeScript setup.

| File | Lines | File hash |
| --- | --- | --- |
| apps/mobile/CounterService.tsx | 1-480 | 8712bff35efaca3b |
| apps/mobile/app.config.js | 1-20 | a87967b098c26d64 |
| apps/mobile/index.js | 1-7 | c52d4e5a24cbbe23 |
| apps/mobile/metro.config.js | 1-5 | d06552fe96cac8c9 |
| apps/mobile/package.json | 1-34 | 85982f99e7920903 |
| apps/mobile/tsconfig.json | 1-1 | d9fc6b896b26ed88 |
| packages/mobile-tools.ts | 1-192 | 3345d1241979fa6a |
| tests/mobile-tools.mjs | 1-220 | d7bef5220db47fc0 |
| packages/exchange-cash.ts | 1-13 | 52d12c3cebf38861 |

## Checkpoint at 13:42 UTC

- 489 distinct matching manual reviews covering 94,073 lines. No credit for generated manifests, APIs, unreviewed translations or partial files.
- Local f938counter2, f938erp, f938service, f938fin, f938recv and f938family2 passed 54 API/unit cases plus 71 browser PASS messages across successive snapshots, including grouped slip recovery, same-version access holds and interrupted checkout. All six restores had identical control totals. Browser storage modes also passed. Initial counter run lacked the CN1 fixture, then passed after running counter.mjs. Running finance-ui after receivables-ui on the same seed timed out at the fixed supplier payable total. Both passed on separate seeds as in the work-order test runner. Combined fixture dependence remains unresolved. Mobile tools passed 8 tests. The older mobile image lacked Expo packages, then TypeScript passed in mob937 with locally installed dependencies. Handoff, generated output and whitespace checks passed.
- Next review tests/staff-purchasing-ui.mjs, apps/customer/Language.tsx from line 1 including translations and remaining raw family strings, then scripts/archive-delta.mjs onward and outstanding tests. Check generated client logic at its source in scripts/generate.mjs. Reconcile uncovered configuration and other file types separately. Production HOLD. No deployment or hardware validation.

## Family translations, historical evidence, packaging and OCR

- Reviewed the family translations and corrected English fallbacks for offline status, pickup, recovery, booklist changes, navigation and revision comparisons. Display both quantities and added lines on revised quotes. The finance test now verifies the exact increase in opening balances from the starting report and scopes payment rail to the statement mapper. This resolves both failures after receivables populated the shared seed.
- Historical controls and archives now reject duplicate JSON members and lossy numbers. The CLI marks unresolved legacy rows with exit 2. Release packaging checks local paths, IDs, artifact sets and one-time manifest creation. The archive smoke test only loads matching copies of the local renderer, package metadata and fonts. No deployment or image promotion.
- PDF review and both OCR passes now read one copied snapshot per source. Unsupported scans with empty row lists are counted as abstentions. Compared correction evidence to original fields. Added a repeated discount crop for blank fields only, gated by agreement with printed arithmetic, and rejoined split grouped amounts. Manual review is still mandatory. Verified the source of each translation and OCR edit but did not perform independent linguistic sign-off or validate production scans.

| File | Lines | File hash |
| --- | --- | --- |
| tests/staff-purchasing-ui.mjs | 1-102 | 8fa4986a9c51994a |
| tests/finance-ui.mjs | 1-345 | 5389acc609b045aa |
| tests/service-ui.mjs | 1-897 | 821390f0688db326 |
| tests/collection-retry.mjs | 1-105 | d20ad3c997b060ec |
| packages/ui/shared.tsx | 1-213 | db98943cd9cb577c |
| apps/customer/Language.tsx | 1-527 | 761eec33d08bc781 |
| apps/customer/Bookshop.tsx | 1-492 | 909db9c3efd53a08 |
| apps/customer/Basket.tsx | 1-276 | 1b613ceff9ac183b |
| apps/customer/pages/index.tsx | 1-1254 | c46017fc0a2fbce3 |
| apps/customer/pages/collection.tsx | 1-728 | c548463c1019d338 |
| apps/customer/pages/_app.tsx | 1-22 | 12dc305d9e3074ea |
| scripts/archive-delta.mjs | 1-124 | 3ccf76abf2f8c9bc |
| scripts/review-json.mjs | 1-23 | 2d41ab44a7403050 |
| scripts/history.mjs | 1-101 | ca3109c70701d9fe |
| scripts/opening-review.mjs | 1-155 | e2de4d61f9bcfba4 |
| scripts/cutover-review.mjs | 1-127 | 642dcc9b91b946be |
| scripts/benchmark-pdf.py | 1-56 | 4f48f5a1d83ba9e1 |
| scripts/bookshop-catalogue.mjs | 1-55 | 2e46700d90dfd572 |
| scripts/bookshop-load.mjs | 1-60 | fbf2ca26a2a584ef |
| scripts/build.sh | 1-33 | 1eaa0defe8bee499 |
| scripts/check-archive.mjs | 1-48 | 07f53841fba71482 |
| scripts/checkout-recovery.sh | 1-10 | 8987d8b71f420876 |
| scripts/ci-recovery-tools.sh | 1-33 | 8e614943e4f4defb |
| scripts/compose-env.mjs | 1-21 | 4dca410650bbb282 |
| scripts/compose-local.sh | 1-13 | e01e055b8c9c7102 |
| scripts/manifest.mjs | 1-60 | 625db3c9c4cbc08f |
| scripts/candidate-digests.mjs | 1-16 | f4690e18eeca45c0 |
| scripts/package-server.sh | 1-6 | 07a78b29be39d374 |
| scripts/invoice_pdf.py | 1-75 | 3f9b8ec393c6349e |
| scripts/invoice_ocr.py | 1-213 | 933ac2d0db6e726d |
| scripts/read-scan.ps1 | 1-46 | 8da1d0dc7ffbe951 |
| scripts/score-invoices.py | 1-81 | 6f683cb525afad5d |
| scripts/validate-samples.py | 1-91 | 88b677d20a13c89a |
| tests/archive-delta.mjs | 1-121 | 2c7a51667db79196 |
| tests/opening-review.mjs | 1-134 | 354c91d5de70a09d |
| tests/invoice-ocr.py | 1-100 | 59682ebc18220f49 |
| tests/validate-samples.py | 1-31 | bb6c6d595b553910 |

## Checkpoint at 13:56 UTC

- 515 distinct matching manual file reviews covering 96,367 lines. g938fin2, g938family and g938service passed 61 browser checks and 35 unit/intake tests. g938pack passed packaging and rejection checks, shell syntax, 4,800-list catalogue queries and 144 searches. All four restored identical control totals. Also passed 34 local unit/archive/opening checks and six Python invoice and validation tests. Generated files, handoff and whitespace checks passed. Unit mock needed APP_ENV=test and loopback permission. Windows OCR ran with local execution approval. No machine policies changed.
- The synthetic eight-line PDF text path read all eight rows. Forced Windows OCR improved from 24/32 to 32/32 numeric row fields with both totals correct, on this one fixture only. Numeric sequence check still exited 2 because two numbers were missing from the synthetic identifier. Do not guess them or treat this as acceptance. Poppler reported font substitution warnings. A separate unreadable sample failed closed. Real labels, original identifiers, hosted and device validation remain open.
- Next read scripts/cost-plan.mjs in full, then desktop-check, device-preview, document tooling and remaining scripts/tests. Check stale output inclusion in server bundles, direct read-scan file consistency, unsupported OCR and configuration file coverage. Continue to exclude generated code and partial reviews. Production HOLD.

## Local operator scripts, API generation, recovery and payment evidence

- Read sources and reviewed updates to previously covered files. Generated API output excluded. Hardened path and MIME validation, interrupted download handling, mock routing and byte decoding, local suggestion validation and preview capture. Windows OCR keeps the PDF read-locked through extraction and digest. The package script builds in a fresh directory with an explicit runtime file list.
- Verified backup transport settings, checked decryption before database creation, tightened evidence-file consistency and published a restored directory only after the independent manifest matched. Stopped writers before recording a disposable restore baseline. Added fresh health marker lifecycle and child timeout for reconciliation. GCE changes cover credential checks, writer drain, restored controls and stopping the proxy on failed publication. No cloud execution.
- Compared all public PostgreSQL tables with the recovery list and inspected unique ordering keys. Added 65 tables to digest v3 including drawer counts, shift reviews, catalogue, cost allocations and audit evidence. Tests check coverage of all 280 readable tables out of 284 and detect changed shift owners and receipts with unchanged totals. Four private staff identity or session tables require separate recovery checks. Preserve old verifiers for old archives and recapture controls for this build. Re-run disposable verification before restoring a prior baseline.
- Operator bank review now uses the staff payment status view to include event conflicts and expired orders, flags missing unsettled attempts except failed-only records, checks duplicate evidence and hashes exact UTF-8 input bytes. Review only. Manual reading of reconcile.mjs is partial and excluded below.

| File | Lines | File hash |
| --- | --- | --- |
| ops | 1-112 | c6c74aacf120261c |
| Dockerfile | 1-66 | 28fa354a2070b806 |
| .dockerignore | 1-25 | 6bf39eabaf89bc5d |
| compose.gce.yml | 1-182 | 5611352c732911e2 |
| infra/lightsail/budget.json | 1-9 | ef601a8b9c325a90 |
| infra/lightsail/notifications.json | 1-44 | 1c12c1370f7a57a7 |
| scripts/cost-plan.mjs | 1-117 | 2793c441192b2247 |
| scripts/desktop-check.mjs | 1-67 | 415386df76ebf145 |
| scripts/device-preview.mjs | 1-97 | eb78ef8a1bd17b75 |
| scripts/docker-drill.ps1 | 1-96 | 704c3795cea219b3 |
| scripts/document-archive.sh | 1-34 | 47425a1221fb594e |
| scripts/document-check.mjs | 1-108 | 74628b0a5263011d |
| scripts/examples.mjs | 1-445 | 63135238ab787173 |
| scripts/gce-plan.mjs | 1-41 | 37ee158e6f0cd982 |
| scripts/gce.sh | 1-152 | afd844af4418572b |
| scripts/generate.mjs | 1-306 | 811dbc1cf09a60a7 |
| scripts/client.txt | 1-26 | b2a0ab4e1334f8ad |
| scripts/guide-link-test.sh | 1-45 | 5a814a25acec856e |
| scripts/live-drill.sh | 1-79 | 3d38b71e565a1f23 |
| scripts/logical-drill.sh | 1-40 | 4fa8ddff5112f53c |
| scripts/maintenance.mjs | 1-32 | 49f7ff02cd73b909 |
| scripts/mock.mjs | 1-60 | eba7238b1ee6718f |
| scripts/ollama.mjs | 1-56 | 79d9e9185dcd7aeb |
| scripts/qa-sale.mjs | 1-92 | d11d546a5d4500b0 |
| scripts/restore.sh | 1-19 | 19fd6ae19f073930 |
| scripts/start.sh | 1-19 | 8d3787f6ec54c801 |
| scripts/test-fulfilment-recovery.sh | 1-172 | 0274bcaa384e1227 |
| scripts/test-sale.sh | 1-25 | 3f72c41d06bd358d |
| scripts/unpack-documents.py | 1-42 | 29c731f479ba87f6 |
| scripts/v9-backup-watch.sh | 1-45 | ecb0c0282efaaa61 |
| scripts/v9-backup.sh | 1-19 | e4caba58244658f1 |
| scripts/v9-restore.sh | 1-37 | a96ed3e9dcb3e75b |
| scripts/v9.test.mjs | 1-213 | 1a49badc16cf0068 |
| scripts/wait-test-outbox.mjs | 1-23 | d84cee02089275a5 |
| scripts/identity-test.sh | 1-62 | fa7d12228acbf42d |
| scripts/db.sh | 1-22 | 9bb3b73c2f2f653e |
| scripts/package-server.sh | 1-17 | 245621a071c377d2 |
| scripts/read-scan.ps1 | 1-52 | c1b5fc9242c1213e |
| scripts/recovery-controls.mjs | 1-322 | 8e852318e08f6de0 |
| scripts/operating-review.mjs | 1-131 | e2f0f33b81985af3 |
| tests/archive-restore.sh | 1-88 | 9797ef4568fb92a6 |
| tests/backup-check.sh | 1-49 | b603683af0403826 |
| tests/device-preview.mjs | 1-60 | 58934e53e3bcead1 |
| tests/document-archive.sh | 1-29 | f4c21829b597e3a3 |
| tests/document-check.mjs | 1-52 | 9b46f36a82d56218 |
| tests/live-drill.mjs | 1-173 | 0a416ed5232d2fb0 |
| tests/unpack-documents.py | 1-43 | 65b867729848bdda |
| tests/unit.mjs | 1-661 | 98b3762c37e9c7c6 |
| tests/recovery-controls.mjs | 1-64 | 57c5f298afcb05b3 |
| tests/cutover-db.mjs | 1-242 | de43273c73e13280 |
| tests/operating-review.mjs | 1-79 | 0ec18ce6bbd18ae2 |

## Load runners and offline worksheet conversion

- Locked the disposable workspace and rejected conflicting run options and inherited soak overrides. Tested planning with 5,000 products, ten schools and four tills. The 25-session smoke round had eight orders, nine sales, no failures and successful outbox drain and reconciliation. This is a single round, not a capacity or soak result.
- Added checks for hidden default rows, ambiguous cell contents, phonetic text, oversized values, unsafe header mapping and repeated forecast headers. Evaluate minimum activity on the training window alone. Five local Python tests passed with scikit-learn 1.7.2.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/pilot-load.sh | 1-20 | 9400259472d555ab |
| scripts/planning-load.sh | 1-19 | c3fa0f65a8a9ceb8 |
| scripts/prepare-data.py | 1-305 | 70a6420824dfb198 |
| tests/prepare-data.py | 1-97 | 722bd27aeb89a702 |

## Checkpoint at 14:17 UTC

- 564 distinct matching manual reviews covering 101,019 lines. Current coverage excludes generated files and partial reads. No deployment, repository publication or real financial activity.
- h938client passed both web builds, TypeScript, 14 browser checks and 16 ERP tests. Mobile TypeScript passed offline. h938documents3 passed 49 unit checks and eight quotation tests after placing test dependencies in the writable test directory. Both runs restored identical controls. h938pack passed clean packaging and stale-file exclusion. h938check passed 27 checks and local migration, dump and restored GCE query comparison. Windows OCR on the earlier synthetic PDF read all 32 row fields with nine warnings. Identifier accuracy and font substitution remain open. ADB tested with mocks only.
- Digest v3 reruns h938live3, h938route3, h938cut and h938ops3 passed. Named WAL replay recovered eight receipts, logical snapshot recovered three, and the five later receipts stayed outside the snapshot. Confirmed shift and receipt changes detected, encrypted local database and document round trips, wrong identity refusal, restored routing controls, strict closing, maintenance startup failure and cleanup, the verification shutdown fragment, physical and logical restore drills and sale restart. These are selected checks, not the full ops verify suite. Three operator tests passed in h938bank. Its follow-on routing test required an empty workspace and ran separately in h938route3. Handoff, generation and whitespace checks passed.
- Resume at scripts/reconcile.mjs line 1 for complete SQL reading, then remaining release scripts, tests and configuration. Verify effective report permissions, deterministic ordering across locales and cutover stability for the expanded recovery list. Private identity recovery, real records, production acceptance and device trials remain outstanding. Production HOLD.

## Reconciliation, recovery ordering and release evidence

- Read the complete reconciliation source in consecutive sections and checked changes against business operations, schema and tests. Added pending collection and reversal blockers to strict close. Verify original and reversed postings, approval, remaining principal, duplicate or detached expense corrections, the purchase amendment history and approved rate chain, active split invoice quantities, transaction fees and fee refunds. Tightened customer action journal counts, movement and policy checks, guest and counter refund checks, offline cash receipts, payment decision evidence and opening journal linkage.
- Added corruption cases for pending, declined and missing postings, detached fees, missing supplier amendments, a skipped split quantity, unimplemented rate changes, inappropriate policy terms, orphaned opening journals, inconsistent callback findings and guest refunds before authorization. Initial supplier run caught a misplaced SQL parenthesis. Corrected and reran successfully. No historical data rewritten.
- Checked text keys against PostgreSQL's actual primary key catalogue. Pinned additional text sort keys to C collation, with regression coverage. Compared owner and limited report-role close digests in a disposable database using the four identity-table revocations. The browser recovery runner now waits for committed outbox drain, serializes test workspace use and cleans up on early failure.
- Reused duplicate-key detection for bank imports and protected JSON. Checked accounting evidence against the same bytes parsed, bound the loaded manifest to the approved digest, tightened signer and timestamp handling, and extended the signed close requirement to the ECS profile. Updated the operations notes. ECS live writer isolation and post-migration equivalence are not proven by the static verifier. No cloud commands or publication.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/reconcile.mjs | 1-1346 | f224044df8ee117a |
| scripts/cutover.mjs | 1-173 | e56d4ce413257afa |
| tests/cutover-db.mjs | 1-324 | 14b47b1025fe3338 |
| scripts/recovery-controls.mjs | 1-322 | 996294f75cb9769d |
| tests/recovery-controls.mjs | 1-75 | c58aba0fcb32273d |
| scripts/recovery-ui-test.sh | 1-32 | e2e802cc423b9837 |
| tests/recovery-ui.mjs | 1-126 | 34df5a2d131c5047 |
| scripts/operating-review.mjs | 1-132 | dcc85ed53183113f |
| tests/operating-review.mjs | 1-81 | adba56e4eeee4616 |
| scripts/review-json.mjs | 1-23 | 2d41ab44a7403050 |
| scripts/release.mjs | 1-633 | 889e7071e1197ced |
| scripts/release.test.mjs | 1-218 | 9e0c6cca8bc27e40 |
| scripts/lightsail.mjs | 1-108 | 056fddf7cbe7ea3f |
| scripts/shop-hosts.mjs | 1-2 | fb7ec074b9e2b920 |
| database/shop-hosts.mjs | 1-17 | 1157b69d7ad6f61e |
| scripts/candidate-digests.mjs | 1-16 | f4690e18eeca45c0 |
| database/099.sql | 1-27 | 1fb30c08caa30966 |

## Checkpoint at 14:35 UTC

- 567 distinct matching manual reviews covering 103,338 lines. The SQL ledger has a matching review for each tracked database file. Generated client and OpenAPI output, binaries and other unreviewed files remain outside this figure.
- i938acct, bank-changes, controls, counter, customer-actions, exchange, guest, offline, route, supplier2 and work passed 147 test executions with successful reconciliation across successive edits, including repeated upgrade tests. Seven of those suites also compared restored controls. Offline setup additionally passed 19 historical upgrade and repeat-migration paths. i938live passed physical point-in-time replay, encrypted fixture backup and operator restore. i938ui passed four browser recovery checks. i938close3 passed strict close and corruption cases. i938rolefinal matched restricted role and owner close digests. Three operator tests, 28 release tests, generation, handoff and whitespace checks passed. No full ops verify or cloud run.
- Next manually review scripts/test-edge.sh, test-native-ledger.sh, test-staging-container.sh, v9-load.sh, v9-monitor.sh and verify-android-config.mjs, then pending tests beginning with tests/access-ui.mjs. Remaining inventory also includes workflows, Terraform and other configuration. Check local scratch space before more archive-based test runs and reuse identical read-only source archives when possible. Real devices, hosted acceptance and independent operational verification remain open. Production HOLD.

## Local rehearsal, monitoring, family orders and migration fixtures

- Tightened health output and signal validation, webhook response checks, test isolation, loopback readiness, cleanup and workspace locking. Bound both hosted profile runs to the same built image ID. Restricted the report fixture's identity table privileges. Verified Android profiles and improved native restart and crash evidence.
- Rejected duplicate catalogue SKUs in quote comparison. Scoped synthetic SQL to validated test targets, made error expectations specific, added an unseeded empty-shop runner and outbox drain, and improved checkout recovery and load assertions. The historical upgrade test stopped at migration 123. It now follows the validated plan through 126 and checks new tables and sealed stock movement attribution with a separate savepoint.

| File | Lines | File hash |
| --- | --- | --- |
| Dockerfile.staging-test | 1-18 | a050955a7f21d32c |
| Dockerfile.staging-test.dockerignore | 1-17 | 2ab80d99f04d4f78 |
| Caddyfile | 1-31 | f88e5cadd960d1a2 |
| apps/mobile/app.config.js | 1-20 | a87967b098c26d64 |
| apps/mobile/eas.json | 1-26 | a3780a2ed901ff6f |
| scripts/test-edge.sh | 1-41 | db72db4e86df0851 |
| scripts/test-native-ledger.sh | 1-12 | bbc0c27c04bbd014 |
| scripts/test-staging-container.sh | 1-22 | 162377deb6b64096 |
| scripts/v9-load.sh | 1-56 | 26b9669ff43d6930 |
| scripts/v9-monitor.sh | 1-38 | 63f34cfd9c37fbe6 |
| scripts/verify-android-config.mjs | 1-32 | 96eefe9f3f399322 |
| scripts/hosted-auth-test.sh | 1-117 | c9059990bb3260f5 |
| scripts/health-signals.mjs | 1-28 | 572193e35c83a11e |
| scripts/v9-backup-watch.sh | 1-52 | fa6997fd186035ae |
| scripts/checkout-recovery.sh | 1-15 | 2839c562c76a4c80 |
| tests/access-ui.mjs | 1-122 | 3f5d9a0519722e91 |
| tests/cartons.mjs | 1-279 | 56c276b1e8ef2d1d |
| tests/checkout-recovery.mjs | 1-360 | 66ceb70f894f44f7 |
| tests/cipher-process.py | 1-78 | 9561c5c75a3ea994 |
| tests/costing.mjs | 1-362 | 359c3d218ab6a25b |
| tests/custody.mjs | 1-64 | af9a7737d0761c27 |
| tests/legacy-cost-fixture.mjs | 1-54 | 7b35f6744dac4d6e |
| tests/load.mjs | 1-188 | f28f6090be2fc733 |
| tests/native-restart.mjs | 1-72 | 8281a13beb3b462b |
| tests/backup-check.sh | 1-68 | 03d1864259269db4 |
| scripts/identity-test.sh | 1-71 | 606f71d59f870031 |
| apps/customer/selection.ts | 1-193 | 9b444e2f26dc9f3d |
| tests/empty-shop.mjs | 1-356 | 230318e5c81acc71 |
| tests/exchange-bank.mjs | 1-372 | 6f204271ffe2154e |
| tests/family-order.mjs | 1-147 | a90b313ad267b027 |
| tests/guest-service.mjs | 1-2131 | 284ef9ced0143232 |
| tests/pilot-load.mjs | 1-391 | fca193c2e42fd7b6 |
| tests/planning-load.mjs | 1-210 | 252daf1d0cce0f0e |
| tests/planning.mjs | 1-188 | 2fc6ea0bd68ff082 |
| tests/upgrade.mjs | 1-281 | ad7d8d78eb8cf86d |
| scripts/pilot-load.sh | 1-21 | 925587624d2ab6fb |
| scripts/planning-load.sh | 1-19 | 767f395e31fae5b4 |
| scripts/start.sh | 1-21 | 02031007d1fdbab8 |

## Checkpoint at 14:51 UTC

- 594 distinct matching manual reviews covering 109,335 lines. Revisited paths count once. Generated clients, specifications, binaries and unreviewed files are excluded.
- Across successive edits, j938edge3 and prod passed isolated TLS, session, role and invitation rehearsals with a previously built image plus current sources. No fresh staging image build or live delivery. Expo offline profile checks, mobile TypeScript and five native restart tests passed. Alert mocks exercised bad health data and rejected redirects and delivery failures. Checkout recovery passed nine checks. Both Next builds, three accessibility flows and eight family-order tests passed.
- Cartons 5, costing 8, supplier controls 10, empty shop 1, exchanges 9, guest service 27 and planning with the expanded upgrade 3 passed, including repeated upgrade runs. Costing, guest and exchange restores matched. Generation, handoff and whitespace checks passed. Load bursts at 4/25/50/100 staff reported zero duplicate invoices and 995 jobs with 996 ms worst lag. Planning generated 49,980 proposals at ten schools with no misses or duplicates. The 25-session pilot smoke completed eight family orders and nine counter sales, then drained jobs and reconciled. No new hours-long pilot or full ops verify.
- Next review tests/procurement.mjs, profit.mjs, quotation.mjs, receivables.mjs, school-register.mjs, school-routes.mjs, seal-close.mjs, seasonal.mjs and trade-ui.mjs, then workflows, Terraform and remaining configuration. Check free space and reuse archives when possible. Real peripherals, hosted acceptance and independent operational validation remain open. Production HOLD.

## Procurement through trade browser tests, release automation and runtime definitions

- Reviewed the remaining tests including procurement, profitability, quotations, receivables, school registers and routing, seal counts, forecasting and trade balances. Fixed the seasonal input check for arrays with missing weeks, exact amount checks for remittance and custody, route and workbook scope checks, validated database targets, cutoff timezone handling, and specific database and race failure assertions. Corrected a catalogue intake ISBN collision exposed by the combined suite and removed a stale hardcoded recovery table count from the handoff mutation tests.
- Reviewed CI jobs and release workflows, Terraform service, network, database, monitoring and edge definitions, Lightsail templates, Compose files and Windows launchers. Added empty-shop CI coverage, distinct packaging role selection with no fallback, restricted release workspace setup and stronger checks for evidence files and timestamps. Aligned ops build IDs to the packaging command and limited local browser readiness probes. Fixed CI formatting. Scoped the local launchers to an explicit Compose file and project, checked local pipes and password creation, and added cleanup after a failed drill teardown.
- ECS has a material compatibility gap. infra/services.tf injects DATABASE_URL, omits the hosts and roles consumed by hosted startup and provides no production approval, database CA or MFA key files. The web rewrite also needs to preserve the public Host for the API. The existing target correctly refuses this configuration. Keep ECS disabled until there is a tested delivery path for each required secret and request header, plus writer isolation and post-migration verification. No live cloud validation or Terraform provider execution.

| File | Lines | File hash |
| --- | --- | --- |
| tests/procurement.mjs | 1-413 | e317850cd80aa4a1 |
| tests/profit.mjs | 1-1768 | a4fefc935224f564 |
| tests/quotation.mjs | 1-493 | 49199ce89b02f584 |
| tests/receivables.mjs | 1-294 | 3a2f121137eecb75 |
| tests/school-register.mjs | 1-117 | 7b0a00bc82691c16 |
| tests/school-routes.mjs | 1-158 | 63581841e501ac8a |
| tests/seal-close.mjs | 1-68 | 83ca5915fc95df2a |
| tests/seasonal.mjs | 1-28 | 4b24c3850ba59247 |
| tests/trade-ui.mjs | 1-28 | 5302be7c672eeb01 |
| packages/seasonal.ts | 1-30 | d480956542a20a73 |
| tests/erp.mjs | 1-565 | 363a5e64271a8e42 |
| tests/handoff.mjs | 1-132 | 2f5133343b71f555 |
| .env.example | 1-13 | e099442cfaf97509 |
| .gitattributes | 1-12 | e0e4a055e65d4ed0 |
| .gitignore | 1-17 | 2b8ad3907dbaa6fd |
| .npmrc | 1-1 | 1dd034c164813a9d |
| .nvmrc | 1-1 | c4ade2e66069e99f |
| .github/actionlint.yaml | 1-2 | 5491e057fa336290 |
| .github/workflows/checks.yml | 1-238 | d12e7441dc7816a5 |
| .github/workflows/lightsail.yml | 1-34 | 41d4ed68299e23da |
| .github/workflows/release.yml | 1-132 | b344df2a86124e72 |
| Dockerfile.load | 1-15 | 4c75890dae06dcaa |
| Dockerfile.load.dockerignore | 1-13 | 5fa0247f6a7d4027 |
| Show-Cashier.cmd | 1-15 | 4c78b200654e8e6c |
| Start-NBBH.cmd | 1-40 | 90c3883186acf0a3 |
| Verify-Docker.cmd | 1-12 | 09464601e9c52edd |
| compose.drill.yaml | 1-17 | 945be5c18e671577 |
| compose.guide.yml | 1-13 | 88c5fe9b05b6df49 |
| compose.production.yml | 1-130 | af79039f75eda797 |
| compose.staging.yml | 1-123 | c357714e3e8ee4df |
| compose.yaml | 1-75 | 5ec8fb767f26c804 |
| demo/cost-scenario.json | 1-11 | c9cba0181bef6188 |
| demo/legacy.json | 1-1 | dea7056f49173e4f |
| infra/.gitignore | 1-6 | 368889fd6956f940 |
| infra/alarms.tf | 1-41 | d8737e5b932d130c |
| infra/data.tf | 1-83 | 427d9fc16ac02ed2 |
| infra/edge.tf | 1-164 | a5cfb942fe155b0f |
| infra/lightsail/guide.Caddyfile | 1-26 | ba054dc54da87339 |
| infra/lightsail/host.yml | 1-65 | e266cd80fbf854db |
| infra/lightsail/ollama.Caddyfile | 1-20 | 2394614efbd23d2a |
| infra/main.tf | 1-67 | ab850e234503a7f0 |
| infra/network.tf | 1-107 | 99d233da71b8920e |
| infra/services.tf | 1-131 | 97c3999422ad6026 |
| package.json | 1-1 | f072e2fab14eb79c |
| release/manifest.schema.json | 1-134 | c4b16e773decad96 |
| tsconfig.json | 1-1 | 3b728d2d34d72d31 |
| ops | 1-114 | d88b1a78268cfd01 |
| scripts/release.mjs | 1-677 | 8c224b590148d132 |
| scripts/release.test.mjs | 1-249 | c482ced0794f0553 |
| tests/catalogue-intake.mjs | 1-251 | eebf9aef7a689402 |
| scripts/docker-drill.ps1 | 1-104 | 08f470b637ee0661 |

## Checkpoint at 15:08 UTC

- 637 distinct matching manual reviews covering 114,560 lines. Generated code, lock files, training data, evidence and documentation are excluded. Automated checks are separate.
- k938proc 10, profit 31, quote 8, ar 7, seal 2, route 1, intake 3, and ui 1 passed, plus school register and trade browser checks. Restored profit and receivables controls matched. Two seasonal and 38 release, cutover and handoff tests passed. Local schema validation, Bash syntax for workflow blocks, synthetic role checks, release formatting, whitespace, local and hosted Compose rendering, config-only disposable Docker drill, endpoint and disposable Windows password checks passed. No actual Windows launcher startup or hosted operations. AWS_PACKAGE_ROLE is now required for packaging.
- Full ops verify used a disconnected container. k938full lacked a test-local jsqr dependency, corrected by linking already available packages in the disposable runner. k938full2 reached the catalogue intake test, where prior settlement data held the same ISBN. The isolated test passed with a distinct ISBN. **Check .local/k938full3.log next** for the full rerun from k938f.tar started around 15:07 UTC. Do not claim the full suite passed until final reconciliation. Keep the test archive and logs.
- Next address ECS compatibility locally without weakening hosted checks or using any cloud access. Review the remaining generated client and build code, training fixtures, dependency lock and specification coverage separately. Recheck unreviewed tracked files by type. Preserve the distinction between manual and automatic review. External delivery, devices and independent acceptance remain unverified. Production HOLD.

## Hosted task configuration, client replies and training checks

- Revisited the hosted, release and UI paths already reviewed above. Retained historical secret resource addresses to avoid deletion, removed URL injection and isolated the task secrets by role. Checked approval, CA, exact deployment target and service identities. Added direct ingress to the API target group with host-based restrictions. Production now checks that API and worker services have drained and rechecks the signed business digest in report tasks before and after migration. This relies on independent exclusion of concurrent operators and ingress control during activation.
- Reviewed generated client operations, document list and body, build metadata and alias rows, Next declarations, provider lock entries, Windows guide and training reconciliation as separate artifacts. Generator equality was tested separately. Provider package provenance was not independently verified. Client success now requires a matching request identity and media type. Training replay now checks source cartons, staged titles, bin transfers, independent return approval and supplier bank totals. Manually reviewed eastern-carrier.json lines 1–441 only so far. Continue at 442. The synthetic recording stays separate from operational inventory.
- k938full3 finished with 180 passing Node tests, browser scenarios and final reconciliation ok. The disposable scenario has open work and is not a production close. 39 release and cutover tests passed, along with 24 unit tests and a subsequent focused training rerun after extending its mutation cases. Repaired the mock request ID and synthetic browser responses. l938ui passed Chromium quotation and service scenarios. Disconnected l938stage, lightsail and ecs2 fixtures passed hosted login. l938ecs3 also exercised worker heartbeat, denied key, digest mismatch and writer drain with TLS PostgreSQL. These used an existing test image with overlaid sources and synthetic credentials. No AWS calls, image promotion or hardware testing.
- Terraform format, release Prettier, generated drift, handoff and whitespace checks passed. Provider validation is pending. No live sender, independent freeze, restart or post-activation rollback evidence. Production HOLD.

| File | Lines | File hash |
| --- | --- | --- |
| apps/worker/main.ts | 1-150 | b4d7fd805a2b17d5 |
| apps/api/identity.ts | 1-125 | 6bef034edfbf0238 |
| database/target.mjs | 1-76 | d7faf915fdf0b151 |
| scripts/staff-invites.mjs | 1-65 | b9993bbfcdb75e15 |
| scripts/hosted-auth-test.sh | 1-159 | b614493b83bf3ce9 |
| tests/service-ui.mjs | 1-897 | 3c4393b75fab6186 |
| tests/hosted-auth.mjs | 1-57 | d80bcc168a796425 |
| tests/cutover.mjs | 1-269 | 0ca5f984eda691cd |
| tests/unit.mjs | 1-679 | 7931b660bc41c79d |
| tests/quotation-ui.mjs | 1-234 | 9f5ef146e76af6fb |
| scripts/client.txt | 1-31 | 085f5de4084b4f1e |
| scripts/mock.mjs | 1-60 | 383ff6d41b136dc3 |
| scripts/release.mjs | 1-882 | 10ee389de33b3521 |
| scripts/release.test.mjs | 1-430 | 2b56ef8ce510a358 |
| scripts/test-staging-container.sh | 1-24 | d02de35cce6c8432 |
| infra/edge.tf | 1-193 | 1f49742673a1d90c |
| infra/main.tf | 1-71 | 97c3a7da813bc4e4 |
| infra/network.tf | 1-107 | bd2a6dc5f080ebca |
| infra/services.tf | 1-151 | 26282bf1370d6fe6 |
| packages/training.ts | 1-306 | 7295e3023eb0266f |
| apps/api/build.ts | 1-93 | cd46cd56f149f07d |
| packages/api-client/index.ts | 1-35 | e8948361bee84933 |
| apps/admin/next-env.d.ts | 1-7 | 600c688e996ede98 |
| apps/customer/next-env.d.ts | 1-7 | 600c688e996ede98 |
| infra/.terraform.lock.hcl | 1-25 | b1b729b43b9952a7 |
| apps/api/training/reconciliation.json | 1-580 | d8606d23ee88c13e |
| WINDOWS-START-HERE.txt | 1-35 | af0d77fe95703a5f |

## Checkpoint at 15:24 UTC

- 644 matching complete file reviews covering 116,022 lines. This includes the seven generated, configuration, training and guide files added in this section. The partial Eastern Carrier review advanced through line 511. Resume at 512. Neither automated inventory nor test output is counted as manual coverage.
- **Check .local/l938full.log (session 81046) and .local/l938training.log (93542) next.** The former is the updated full ops verify on l938d.tar after client changes. The latter tests the later l938e.tar training validator including browser replay. Both run disconnected. At this checkpoint the first passed warehouse browsers and the second compiled admin. Confirm exit and reconciliation, investigate any failures.
- Remaining non-document files include training events, both npm locks, generated OpenAPI, checksum manifests and licenses. Identify other gaps across the already reviewed paths as verification continues. Do not overwrite historic evidence. Provider validation, real infrastructure, payment delivery, independent accounting and hardware acceptance remain external.

## Recorded delivery evidence, build dependencies and counter storage

- Completed the Eastern Carrier fixture through the final Riverside receipt. Viewed the repeated event records by column with shared field values grouped and stable UUID aliases for manual cross-reference. Inspected all batch, dispatch, inspection, receipt and seal relationships for the four school/class groups. Added checks for stock acknowledged at the bench before packing, independent full batch checks before unit inspections, dispatch sequence, expected delivery time and matching seal and receipt references. These are specific to the synthetic recording.
- l938full exited successfully with 182 Node tests and browser workflows plus ordinary reconciliation OK. Open synthetic bank rows still prevent strict closing. l938training passed and the updated m938training2 passed 24 unit tests and the authenticated Chromium replay with CSV and JSON downloads. The first m938training invocation tried tests before linking cached jsqr in the disposable runner.
- Reviewed the root manifest and package metadata for entries 1–340 by dependency, runtime, licensing, install script, platform and version. Excluded full lock file from the manual total because archive URL, digest and funding fields were not individually read for all entries. Found eight PostgreSQL dependency records missing archive URLs and integrity. Restored pins from local npm registry metadata only after matching the cached archive bytes. Added Express as an explicit API dependency using the existing resolution. Added pre-install checks on both locks, in CI, Docker and packaging, and a fresh mobile dependency install for candidate builds. Current transitive deprecations include glob 7, inflight and lodash.isequal via ExcelJS. No new dependency versions or network install. Production compatibility review is needed before a major transitive change.
- Standalone archive validation now compares the inventory, types, complete build contents, migration manifest and lock before the font check. m938pkg passed in an isolated Linux container and detected a changed worker. Both npm ci dry runs passed offline with scripts disabled. Checked 340 root and 610 mobile pin formats automatically. No fresh Docker builds or remote audit. 66 release, cutover, lock and V9 checks passed, plus two handoff tests, generated consistency and 12 workflow Bash syntax checks.
- Mobile recovery now refuses to silently replace lost pairing or database secrets and refuses missing, empty or orphaned databases outside first setup. Logout tries both revocations and clears the database handle even if a revocation fails. 17 mobile utility, restart and checkout tests passed. m938mobile passed TypeScript, Expo profile introspection and Android Hermes export. m938cipher2 passed seven tests including native Linux SQLCipher 4.7.0 crash and acknowledgement recovery. The first native runner hit a read-only image path and was rerun in an isolated temporary directory. Physical Android file access, biometric prompts and actual enrollment remain unverified.
- Checked API header parsing against the generated contract. Changed bearer parsing to reject unsupported schemes without cookie fallback, and version checks to reject numeric coercions such as exponential notation. Added integration coverage. See next checkpoint for test status.

| File | Lines | File hash |
| --- | --- | --- |
| packages/counter-store.ts | 1-90 | 79214b89e6a412c9 |
| apps/mobile/App.tsx | 1-929 | 4fe49b5fbc7aeb6d |
| tests/counter-restart.mjs | 1-157 | 59e155083426816f |
| packages/training.ts | 1-472 | f95485e877b0ad5a |
| tests/unit.mjs | 1-686 | 37df81c4849d4027 |
| scripts/build.sh | 1-34 | bc60d218f9621cb6 |
| scripts/check-archive.mjs | 1-116 | 0641ab52aef45124 |
| Dockerfile | 1-68 | e21b94ae2972d1a1 |
| Dockerfile.staging-test | 1-19 | 5316426315a0bb7b |
| .github/workflows/checks.yml | 1-242 | 421981f4ab1b9f9f |
| .github/workflows/release.yml | 1-133 | 4c771b0bfb46f75b |
| Dockerfile.load | 1-16 | 5ea5d3ff22b966e8 |
| package.json | 1-1 | fe0f2cf9390fde44 |
| scripts/check-locks.mjs | 1-90 | b4ccd84e3e998c40 |
| tests/dependency-locks.mjs | 1-41 | 1179d5d153179ae5 |
| apps/api/training/eastern-carrier.json | 1-6512 | 7562e50d8d3ccff4 |
| apps/api/main.ts | 1-598 | aefcafd4db451b15 |
| tests/erp.mjs | 1-580 | 50be31a76de867cf |

## Checkpoint at 15:40 UTC

- 647 matching full manual reviews covering 123,020 lines, including reviewed generated files and the training fixtures. Automated scans remain separate. m938ecs passed the disconnected hosted role, authentication and session tests with the latest header changes. **Check .local/m938full.log next (session 2146, m938e.tar)** for the latest full verification including tests/erp.mjs. Builds underway at this checkpoint. No release approval.
- Continue with apps/mobile/package-lock.json metadata starting at dependency 1, the remaining manifests, licenses and packages/contracts/openapi.yaml. Initial look at OpenAPI components and the first route only. Review query coverage, response headers and whether the documented required request ID matches server GET behavior. Any specification changes need an explicit evidence transition. Preserve historical hashes and evidence. No AWS, devices, commits or pushes.

## API contract, dependencies and physical seal review

- Reviewed mobile dependency metadata for entries 1–610, including alias, version, platform and lifecycle flags. The two lockfiles remain partial. URLs, archive hashes and dependency graph comparisons are automated checks, not a manual read of every field. The mobile tree still carries deprecated fontfaceobserver and rimraf via upstream packages. The pre-install guard now verifies direct versions, patch ranges, the Expo and ExcelJS overrides and Metro's specific Babel alias. Both pin checks passed for 950 packages, including rejection tests on changed fixtures.
- Reviewed the QR license and font attribution notices, including the shared OFL body. In the generated OpenAPI document read the components, first operation and common response blocks. Inspected compact operation views 2–84 through signPurchase including path, roles, parameters, schemas and examples. Identical blocks compared programmatically. No whole-file credit for the generated spec. Continue with operation 85 and revisit edition filter bounds, validation constraints and role-specific response fields.
- Fixed parser errors bypassing request correlation. Invalid JSON, size limits and unsupported charsets now return consistent JSON without the submitted content. Corrected GET request ID requirements, documented the queue query from its runtime schema, added version, ID and catalogue constraints and correlated success and error schemas. Mock, server and generated client metadata updated together. The handoff check reverses the transport changes to verify the prior contract before checking earlier evidence. Prior measurements remain on their original builds.
- A warehouse cancellation could reveal a live serial after independent inspection even though the warehouse sample desk masked it. Now the query suppresses it before storage and old immutable responses are filtered during replay and command lookup. n938seal passed 7 settlement tests and 1 sample test with a simulated old command, verified fresh response and storage, retry, command lookup and admin visibility. Reviewed amount safety for inspections against the locked cost check and posting controls.
- m938full completed with 183 passing tests, browser checks and ordinary reconciliation true. Bank reconciliation false on open synthetic work, not strict close evidence. The new contract passed generation drift and handoff checks and 28 unit, lock and handoff tests including mutation checks. Windows sandbox blocked the loopback fetch in the first run, then the allowed local mock suite passed. n938full is the new contract run before the seal correction.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/qr/LICENSE | 1-222 | b3c7a2fadb2515b8 |
| packages/print/fonts/LICENSE-bengali.txt | 1-94 | 4ea7f43a3dccd174 |
| packages/print/fonts/LICENSE-devanagari.txt | 1-94 | e01be345d52c75ec |
| apps/api/main.ts | 1-620 | c4666f57a55ecad2 |
| apps/api/samples.ts | 1-74 | 422040ba60e62387 |
| apps/api/orders.ts | 1-664 | 0802ead10c99151f |
| apps/api/sales.ts | 1-911 | 19c606f38ce62296 |
| packages/contracts/family-report.ts | 1-105 | 3d4dda4e4da577c6 |
| scripts/check-handoff.mjs | 1-296 | 3b4acf06381c1723 |
| tests/handoff.mjs | 1-133 | 9f535e42c8be2b06 |
| tests/erp.mjs | 1-601 | 9a0a2233a0de859d |
| tests/settlement.mjs | 1-321 | 821c92b394bf7c64 |
| tests/unit.mjs | 1-698 | 13218b57f14c48b2 |
| scripts/generate.mjs | 1-329 | ce5cee37df6956c9 |
| scripts/mock.mjs | 1-63 | 65df3fe3c83c5db0 |
| apps/api/build.ts | 1-93 | 3d8144e6fc17c0cd |
| packages/api-client/index.ts | 1-35 | 0ff49100c94ee01a |
| scripts/check-locks.mjs | 1-141 | a6f6f0b3ef88a90b |
| tests/dependency-locks.mjs | 1-88 | f9b4eba6dff45121 |

## Checkpoint at 15:55 UTC

- 650 full manual reviews with matching normalized hashes, 123,674 lines. Also read the compact generated operation views 85–99 through freezeStatement. The generated specification, lockfiles and automated metadata checks remain outside that line count. OpenAPI review resumes at operation 100 of 374 on 6e8c09768f1d4d21ba1fdabd0444f61154d64aa0c3ba24f213cb8195a2f1c3c8.
- n938full passed 184 tests and browser flows, 100 staff checkout sessions during worker outage with zero errors, ordinary reconciliation true, bank_reconciled false on open synthetic work. The subsequent n938seal run passed all 8 tests. Generation, handoff and diff whitespace checks passed. HOLD continues.
- Follow up on generated constraints in one batch after the remaining operations. In particular matchInvoice and proposeCorrection currently describe unitPaise as nonnegative but runtime requires a positive value. Edition checks accept only 1–18 digit nonzero-leading cursors and identifier-shaped SKUs. Check custom refinements where generated schemas omit limits. Preserve the current evidence and reverse any new contract changes separately. No deployment, AWS, hardware testing, commits or pushes.

## Report precision, recovery ordering and validation contract

- Read compact views of operations 100–374 through authorize, including method, role, route, query, request and success schemas and examples. Repeated structures were folded by exact equality. Checked common headers, defaults and schema envelopes separately. This completes operation-level review of the previous generated contract, not full manual line coverage of OpenAPI. Inspected the validation changes against that snapshot. New contract 5658faa18980ade03f5608a066539f3e68cd5e0f12c4fc1f8cf4bfb63fb77cda. Handoff now reverses and checks validation changes separately before restoring the older transport metadata.
- Reject ambiguous profit years and unsafe paise totals. Compare cost evidence using integer arithmetic. Keep long amounts exact in Excel. On the preceding contract the 30 profit tests passed. A wrong cell in the new round-trip assertion was corrected and all four school setup tests passed. Offline recovery now evaluates original submillisecond lease boundaries and sale order before review, including uppercase shift IDs.
- Reject dot segments in new bag and sale intent IDs and idempotency keys. Align positive invoice, correction and collection amounts and case-insensitive refund codes with runtime. Document draft IDs, edition filters, seasonal cursors and school and financial filters.
- First-admin bootstrap now checks for an existing user and validates the mailbox before creating the sole invitation. Local tests cover collisions, malformed and overlong email, bounce, retry, activation and supervised recovery. 13 identity tests passed with both reconciliation flags true. All 19 historical upgrades and late-failure rollback passed. Disconnected ECS fixture passed report grants, worker heartbeat, cutover controls and TLS authentication. No real messages or cloud services.
- Reviewed operational instructions in docs/V9_PRODUCTION_READINESS.md, docs/V9_DEPLOYMENT_GUIDE.md and docs/ops/{cutover-9.38,evidence-review,release-status,recovery-and-access,staging-and-android-tests}. Updated the Android rehearsal version, activation prerequisites and timestamp guidance. Kept these document reads separate from the source count. Local Markdown link inventory found no missing relative file targets.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/profit.ts | 1-454 | 6677a62c519382b0 |
| tests/school-setup.mjs | 1-322 | 511661cbbd596f93 |
| apps/api/offline.ts | 1-277 | 44bef73ecd4d3958 |
| tests/identity-offline.mjs | 1-447 | b825c8ccb8d222b4 |
| apps/api/main.ts | 1-620 | ac00c5ceb3000a95 |
| tests/erp.mjs | 1-606 | 606e696cd1b49f97 |
| packages/contracts/index.ts | 1-836 | 66161dcaae32e30a |
| scripts/generate.mjs | 1-331 | 545716743a226f88 |
| apps/api/build.ts | 1-93 | a1134b2daf9bf98e |
| packages/api-client/index.ts | 1-35 | 02968d7bc2e5d60d |
| scripts/check-handoff.mjs | 1-342 | f92c7af0d001c27d |
| tests/handoff.mjs | 1-134 | c19f1b72afc104ba |
| tests/unit.mjs | 1-733 | 44183da74d5cf0a2 |
| scripts/staff-invites.mjs | 1-69 | c02cad9ecacc3cc3 |

## Report readiness during a slow reconciliation

- Reviewed V9 architecture, scaling, prior infrastructure audit, disaster recovery, local 9.38.0 evidence and the corresponding maintenance, backup and restore controls. Clarified which key belongs on the backup host. The old 970-second freshness check could mark a healthy service stale while the next 180-second reconciliation was still within its allowed time after the 900-second pause. Some profiles accepted future markers. Use one probe rejecting missing, invalid, future and stale markers. A failed report clears the marker. Allow 180 seconds at startup and 220 for Compose to observe health. These changes require rebuilt report images, fresh plans and approvals.
- Verified three Compose configurations and tested the actual scheduler and probe on Linux with simulated success and failure children and SIGTERM. All 68 release, V9, cutover and mobile checkout recovery tests passed. No host was provisioned or changed.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/maintenance-health.mjs | 1-20 | 54315500b0d9f57b |
| scripts/maintenance.mjs | 1-32 | 94f1960f06d46e56 |
| scripts/v9.test.mjs | 1-244 | 5cb1ff04164e2aeb |
| scripts/lightsail.mjs | 1-108 | e10d4851a2a911ed |
| scripts/gce.sh | 1-152 | c64fe5513d542557 |
| Dockerfile | 1-68 | b07be3bfdaa6020d |
| compose.gce.yml | 1-180 | 201ac76ee9465d8f |
| compose.production.yml | 1-131 | e2eb3139190ecd95 |
| compose.staging.yml | 1-124 | 3ac259ab0ca64362 |

## Checkpoint at 16:20 UTC

- 651 fully read files, 123,891 lines with matching normalized hashes. Configurations and tests are included. Generated OpenAPI operation views, dependency metadata, historical checksums, documentation and evidence are separate. The inventory now leaves no uncovered first-party source paths outside those categories. This is not full line-by-line verification of all repository artifacts.
- New contract 5658faa1 passed 29 unit, lockfile and handoff tests, full local verification with 186 tests and browser flows and the 100-session worker outage drill. The synthetic ledger reported ok true and bank_reconciled false. This preceded the additional bootstrap and report changes, each retested separately above. Mobile type checking, Expo config and Android bundle passed, along with seven Linux native and simulated restart tests. Generation and handoff passed again. Production HOLD.
- Next review the remainder of current operator instructions against executable code, starting with docs/ops/incidents.md, external-validation.md, cloud-release.md and gce.md. Recheck deployment health and recovery fixtures, cross-file safety, release packaging and historical artifact inventory. Continue through the remaining documentation and lockfile metadata. Preserve historical hashes. Exclude automatic scans from manual counts. No AWS, hardware, deployment, commits or pushes.

## Operator instructions, close approval, evidence and open work queues

- Read docs/ops incidents, external-validation, cloud-release, gce, controls-9.36, reconciliation-9.35, service-9.37, accounting, purchasing-and-counts, architecture and archive-comparison against implementation. Updated guidance including historical architecture assumptions, payment holds, sibling orders, valuation and review digests. Documentation excluded from source counts.
- Local live drill and encrypted archive restore passed, including named WAL recovery of eight receipts, snapshot recovery of three, later marker exclusion, altered evidence and overwrite refusal. No hosted services. Added strict GCE close before publishing with frozen writers, cluster and revision binding, operator-supplied digest, freshness and change checks. Local isolated socket PostgreSQL 17 fixture passed including changed audit and wrong digest denial. Final stdin isolation shell syntax checked. 71 gate tests and four DB checks passed. Actual GCE launch and independent signer identity unverified.
- Payment and audit listeners reject ambiguous evidence. Validate frozen alerts before sending and compare stored archive payloads to original rows. Preserve bigint identifiers. 49 external and offline tests and nine interrupted checkout checks passed.
- Keep active returns and exchanges visible beyond closed-history limits, with accurate pre-approval versions. 28 tests and guest service restore passed. Full local verify passed 186 tests plus worker outage and service browser exercises. Ordinary 212-receipt report ok with open bank items. Separate four-receipt service report reconciled.
- Subsequently bounded invoice and amended valuation arithmetic. First standalone run lacked a worker. With worker, 11 procurement and seven settlement tests passed. Archive and opening review preserve numeric metadata, require valid UTF-8 and valid dates and distinguish submillisecond opening boundaries. 84 related and gate tests passed, then 13 archive and opening tests passed after the boundary adjustment. Generation, handoff and diff checks passed.
- Previously read files with manually reviewed changes follow.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/payment-inbox.mjs | 1-156 | 3449953ca457f288 |
| tests/external.mjs | 1-264 | 341c9ca269c24cc4 |
| scripts/cutover.mjs | 1-196 | 88e5193eb63bab94 |
| scripts/audit-relay.mjs | 1-145 | 8d3aa7341cc9c627 |
| scripts/audit-inbox.mjs | 1-204 | 943924ad73a143c2 |
| tests/cutover.mjs | 1-296 | a34ae063c03243eb |
| tests/audit-inbox.mjs | 1-94 | c6d6619c52343ea2 |
| apps/api/payouts.ts | 1-111 | 8d044e8b819f0e8e |
| apps/api/adjustments.ts | 1-184 | 4993edc1fea1f0e3 |
| apps/api/office.ts | 1-533 | 68f1228d13246868 |
| apps/api/purchasing.ts | 1-208 | cba74360ddf5c15c |
| apps/admin/ReturnHistory.tsx | 1-305 | 6d5d4da90259a854 |
| scripts/archive-delta.mjs | 1-124 | 324f938d96cf1d2b |
| scripts/review-json.mjs | 1-31 | bb1ca0a1b8360694 |
| scripts/history.mjs | 1-107 | 6124debd4554edde |
| scripts/opening-review.mjs | 1-156 | 60fd79385f944ea3 |
| scripts/cutover-review.mjs | 1-131 | 82c14d105b17a379 |
| tests/archive-delta.mjs | 1-145 | 6626b1955df89b31 |
| scripts/gce.sh | 1-196 | c26e996cf373d88c |
| scripts/reconcile.mjs | 1-1351 | 65e4a3c2e25b4381 |
| tests/guest-service.mjs | 1-2172 | 30b617e1282a8413 |
| tests/procurement.mjs | 1-433 | 91787fb1ee90f8eb |
| .github/workflows/checks.yml | 1-250 | 9780f587e363c6a7 |
| tests/opening-review.mjs | 1-142 | e3838db34118bb46 |

## Checkpoint at 16:42 UTC

- 651 fully read files, 124,187 lines with matching normalized hashes. No manual coverage claimed for generated schemas, dependency metadata or historical evidence by scanning them. Production HOLD.
- Continue docs/ops booklists-and-packing, carton-sorting, family-bookshop, invoice-review, live-workflow, nbbh-shop, party-statements, printing, private-guide, quotation and school-fulfilment. Exercise cross-file controls against the implementation, then remaining docs, release packaging, dependency metadata and artifact inventory. Preserve historical evidence. No AWS, physical hardware, deployment, commits or pushes.

## Operational review, warehouse recounts, sibling orders, invoice evidence and release checks

- Read docs/ops booklists-and-packing, carton-sorting, family-bookshop, invoice-review, live-workflow, nbbh-shop, party-statements, printing, private-guide, quotation, school-fulfilment and the sample statement CSV. Read docs/family-guide.md. Corrected integrated migration numbers, branch receipt mapping, family ordering and recovery guidance, review evidence and sampling instructions. These reads are separate from the source totals.
- Independent sample recounts now require a different reviewer from the last failed attempt. Empty quantities no longer become zero in the browser. Reconciliation reports repeated reviewers, including historical cases that require investigation. Physical count reviews hide expected and first quantities. Unfinished transfers and count queues remain accessible beyond history limits within location scope. A stale assigned recount stays unresolved until a later completed count for that SKU and location. All 27 targeted procurement, sampling, settlement and warehouse tests passed.
- Invoice review rejects duplicate fields, malformed UTF-8 and fractional readings before accepting a local draft. Added scripts/review_json.py for unambiguous Python mapping, OCR and scoring inputs. Tightened label, posting and cutoff checks. 12 Python tests passed. The full local verify run passed 190 automated tests, browser flows and worker interruption with zero reported checkout errors through 100 staff sessions. The 212-receipt ledger passed ordinary checks with bank, dock and school work still open. The separate service browser run verified invoice handling, returns, access, sibling orders and payment exceptions. Its four-receipt ledger passed bank checks.
- After that build, fixed collection-page optional titles being included automatically. Each child and list now starts with its own exclusions. Added guidance in three languages. A new customer build passed a two-child browser test using a simulated optional catalogue flag and actual quote submission, lost replies, stale tabs, access holds and Hindi/Bengali retry checks. All three operator report tests and ordinary reconciliation passed.
- Both lock and archive checks use fatal UTF-8 decoding. Release checks compare explicitly supplied environment and ID, reject lossy decimals and nonboolean simulation flags. The isolated server package test passed embedded font and inventory checks, both dependency trees (340 and 610 pins) and 41 local release, migration and lock tests. Additional strict close checks reject incomplete or inconsistent physical evidence, ambiguous socket evidence and an earlier live snapshot. The updated gate passed 72 tests, four isolated PostgreSQL checks and both local socket comparison checks. Generation, handoff and diff checks passed. No external deployment or device acceptance.
- Manually reviewed changes to earlier files and the full new Python helper follow.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/samples.ts | 1-74 | a7ab23e2a6ee59c1 |
| tests/samples.mjs | 1-80 | 34199ad32c156b3d |
| apps/api/stock.ts | 1-301 | b6a4ef0b3a41f235 |
| scripts/cutover.mjs | 1-217 | b00aae6d7380086d |
| tests/service-ui.mjs | 1-910 | f1d5fc4b2096ef17 |
| tests/cutover.mjs | 1-307 | 20cc81cb33e2ca7a |
| apps/api/sealCounts.ts | 1-191 | cc2071bf1caed698 |
| apps/admin/InvoiceReview.tsx | 1-254 | bc83202c5930ddb9 |
| apps/admin/SampleOpenings.tsx | 1-98 | ccbaad090917f332 |
| apps/customer/Family.tsx | 1-100 | 2634672574a55476 |
| apps/customer/pages/collection.tsx | 1-730 | 6bf6d4407aa5d7ee |
| tests/collection-retry.mjs | 1-135 | a739630622da7406 |
| apps/customer/Language.tsx | 1-528 | ecc69aa1f8c19ca9 |
| scripts/check-archive.mjs | 1-116 | 03a605d60516f16e |
| scripts/score-invoices.py | 1-84 | c8f17511371a2660 |
| scripts/validate-samples.py | 1-92 | ceea052d16d74958 |
| tests/invoice-ocr.py | 1-103 | a54d58e6329de06e |
| tests/validate-samples.py | 1-40 | 89ab8e96dca2927b |
| Dockerfile | 1-68 | 88a3d25c0c5664f4 |
| scripts/operating-review.mjs | 1-133 | 2afa727d80801a1c |
| tests/operating-review.mjs | 1-82 | 5c66bcf52ea010e9 |
| scripts/prepare-data.py | 1-306 | 42ec7309110adf43 |
| scripts/reconcile.mjs | 1-1356 | 81c03e8051e5cfc5 |
| scripts/release.mjs | 1-899 | be3421b6f0700bdf |
| scripts/release.test.mjs | 1-454 | 417e63d0ad5adf29 |
| tests/procurement.mjs | 1-464 | b3168c89ecdcf9ea |
| .github/workflows/release.yml | 1-133 | 7a35b6e8e729a382 |
| scripts/check-locks.mjs | 1-140 | beb81c3f6f423eaf |
| scripts/review_json.py | 1-21 | b3ac0e165f45b102 |

## Checkpoint at 16:59 UTC

- 652 fully read files, 124,423 lines with matching normalized hashes including tests and configuration. The coverage rows exclude operator documentation, generated schema summaries, dependency pin scans and historical artifacts. Production HOLD.
- Next inspect docs/administrator.md and docs/employee-guide.md in order against the implementation, then other current root guides, architecture and recovery instructions, build and handoff packaging, dependency metadata and remaining artifact inventory. Retain historical checksums. Test newly found gaps locally without AWS, physical Android hardware, deployments, commits or pushes.

## 29 December 2026 | Independent document review

- Read administrator guide lines 1–254 across the prior and current sessions, including cash custody, the school register and bank corrections. Corrected the historical publisher mapping explanation in docs/ops/party-statements.md.
- Pending representative, agreement and publisher evidence now withholds the expected digest in the API, staff register and XLSX. Completed rows display 12 characters. Review still compares all 64 characters. This cannot establish authenticity of the reviewer's source document.
- Local PostgreSQL 17 and Node 24, 19 routing tests passed including workbook assertions. Staff production build, 10 routing browser scenarios and reconciliation passed (.local/r938route2.log and .local/r938ui.log). Checked generated contracts and handoff. After adding the translated workbook heading, verified English, Hindi and Bengali heading output and TypeScript separately.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/routeChecks.ts | 1-205 | 8f8f9a7c9f2dba60 |
| apps/api/routeAgreements.ts | 1-284 | c8bd2a0fbabd63e5 |
| apps/api/register.ts | 1-534 | f2750a6f584ecfff |
| apps/admin/RouteChecks.tsx | 1-296 | ad95b781b3218205 |
| apps/admin/RouteAgreements.tsx | 1-347 | ecca9c8876d5d703 |
| tests/routing.mjs | 1-1008 | d5976ab0b6b9ceb7 |
| apps/api/reportLanguage.ts | 1-621 | 392d90f9128cd3f4 |

## Checkpoint at 02:40 UTC

- 652 fully read files, 124445 lines with matching normalized hashes. Operator documentation tracked separately. Production HOLD.
- Resume docs/administrator.md at line 255, then docs/employee-guide.md, current root guides, architecture and recovery instructions, build and handoff packaging, dependency metadata and remaining artifacts. Preserve prior edits and historical checksums.

## Checkpoint 29 December 2026 at 02:45 UTC

- Finished docs/administrator.md from line 255 through EOF (437 lines after edits, normalized SHA-256 prefix b4f8f270407b852e). Read docs/employee-guide.md through EOF (180 lines after edits, 1240ba22a0d4f439). Documentation remains separate from the 652-file source ledger.
- Cross-checked the finance and customer action screens, cost and journal limits, collection reversal controls, import templates and catalogue completion, refund proof and exchange timing, scanning, pickup releases, review deadlines and offline allocation limits. Corrected stale procedures including how to distinguish unissued copies from physical returns, record payouts without double payment, and handle card exceptions. Confirmed partial pickup expectations in tests/pickup.mjs by inspection only.
- Local Markdown link and anchor checks, scoped git diff --check and scripts/check-handoff.mjs passed. No runtime changes this pass. Physical payment and device behaviour still need external acceptance. Production HOLD.
- Resume docs/family-guide.md line 1, then README.md, NBBH-Readiness.md, NBBH-Docker-Check.md, NBBH-Progress-V9.md and remaining current guides, architecture and recovery instructions, packaging, dependency metadata and artifacts. Preserve historical version notes and prior edits.

## 29 December 2026 | Release labels and operator guidance

- Read docs/family-guide.md, README.md, NBBH-Readiness.md, NBBH-Docker-Check.md and NBBH-Progress-V9.md lines 1–89. The readiness and Docker reports describe historical releases and are unchanged. Cross-checked family actions, refund expiry, setup commands and restore coverage. Fixed outdated README migration, operation count and version guidance. Corrected current recovery scope in the progress guide. Checked 365 local link destinations automatically, separately from manual coverage.
- Restore rehearsal labels now accept the same 1–91 characters as builds. The label does not select the test backup. Checked Bash syntax and 14 label boundary cases with isolated stub scripts. Confirmed 280 distinct recovery queries and 279 deployment queries with a mock client, without claiming a database restore. Verified handoff, rejection of five stale in-memory document fixtures, and scoped whitespace checks.

| File | Lines | File hash |
| --- | --- | --- |
| ops | 1-114 | bac8e0b8daa919cb |
| scripts/check-handoff.mjs | 1-344 | 4461875c633e18c1 |

## Checkpoint 29 December 2026 at 02:54 UTC

- 652 fully read source files, 124447 lines with matching normalized hashes. Additional guides tracked separately. docs/family-guide.md (34 lines, af18df65f20d59e2), README.md (73 lines, a703e3714e1bf942), NBBH-Readiness.md (55 lines, fc1f6f72470b2608), NBBH-Docker-Check.md (44 lines, d7207ab2ab258ab3). Production HOLD.
- Resume NBBH-Progress-V9.md at line 90, then WINDOWS-START-HERE.txt and current architecture and recovery instructions, release packaging, dependency metadata and artifacts. Preserve historical results and prior edits.

## 29 December 2026 | Persistent desktop startup

- The cashier smoke test queues a logout event. Persistent Compose startup could reconcile before the worker finished it and falsely report failure. Both Compose paths now poll without modifying pending work. Native checks still require no direct DB connection. Added four regression cases and included them in ops verify.
- Passed 37 release and desktop tests, Bash syntax, handoff and scoped whitespace checks. In network-isolated Docker, built both sites and ran the persistent check against local PostgreSQL, worker and API, with service names mapped to loopback in the test harness. Reconciliation returned pending 0 and ok true (.local/desktop938.log). This did not run the Windows launchers or a full multi-container deployment.
- Reviewed historical progress lines 90–467 as rendered text. Link targets checked separately by script, including 46 heading references across four guides. Read Windows startup, architecture, disaster recovery, scaling and deployment instructions against launcher, proxy, backup, monitor and pool settings. Clarified staging operator variables, Lightsail release naming, manifest location and monitoring responsibilities. Historical measurements retained. No live validation.

| File | Lines | File hash |
| --- | --- | --- |
| ops | 1-114 | b7590065b38f0005 |
| scripts/desktop-check.mjs | 1-70 | dc438e2a77fd3f4e |
| scripts/desktop-check.test.mjs | 1-66 | 01eec6c3776e8b9a |

## Checkpoint 29 December 2026 at 03:06 UTC

- 653 fully read source files, 124516 lines with matching normalized hashes. Separate guides reviewed NBBH-Progress-V9.md (467 lines, a15889d14a58e6fc), WINDOWS-START-HERE.txt (35 lines, af0d77fe95703a5f), docs/V9_ARCHITECTURE.md (9 lines, 7b32806ad72d0859), docs/V9_DISASTER_RECOVERY.md (52 lines, c1e5b121cfadcb63), docs/V9_SCALING_GUIDE.md (7 lines, 1dea597f8555ae5e), docs/V9_DEPLOYMENT_GUIDE.md (24 lines, 1c63362e42553066). Production HOLD.
- Resume docs/V9_PRODUCTION_READINESS.md at line 1, then performance, security, infrastructure, cost and gap guides, remaining ops and handoff guides, release packaging, dependency metadata and artifacts. Preserve historical results and prior edits.

## 29 December 2026 | Historical performance and readiness evidence

- Reviewed rendered release, performance, cost, security, infrastructure and gap guides. Read paired trial, soak and smoke JSON records for migrations 123–124. Corrected the description of administrator session verification, database connections and the historical infrastructure baseline. Checked cost examples with the local scenario calculator only. No live prices, external security acceptance or hosted outcomes verified.
- Handoff now checks the migration 123 queue trials and soak records against the reported latency tables, round and sample counts, measured failures, reconciliation, timing and targets. It preserves the failed queue baseline. Checked 12 altered in-memory records. Added permanent cases. The isolated handoff test needed both README and soak evidence in its copied fixture. Fixed those omissions. After a loopback denial, ran the local mock checkout with permission. All 83 checks across seven suites passed (.local/audit938handoff-local.log). Contract generation check, handoff and scoped whitespace checks passed.
- A fresh migration 126 two-hour trial is running in Docker with networking disabled, 2 CPUs, 4 GiB, temporary PostgreSQL storage, build archive .local/desktop938.tar SHA-256 c1da776bf33efa3c5d6322a211a0b3cdb01e2725a5879f75847e11c96383119d. The archive predates these report and test edits. Saw round 19 of 600. No result claimed yet.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-performance.mjs | 1-89 | 2af5b72cd521c020 |
| scripts/check-handoff.mjs | 1-350 | bf2355dac7ffe725 |
| scripts/v9.test.mjs | 1-270 | ac51fe6fe2bf1aaa |
| tests/handoff.mjs | 1-138 | cf4becbb1722ddad |

## Checkpoint 29 December 2026 at 03:17 UTC

- 654 fully read source files, 124641 lines with matching normalized hashes. Separate guide coverage docs/V9_PRODUCTION_READINESS.md (21 lines, 0f00f0b69ce15b9a), docs/V9_PERFORMANCE_REPORT.md (243 lines, 19b145ab61b0d3b4), docs/V9_SECURITY_REVIEW.md (23 lines, 36ff2f0f0d4c665b), docs/V9_INFRASTRUCTURE_AUDIT.md (14 lines, 390ce3c1155057e4), docs/V9_COST_ESTIMATE.md (25 lines, ed4f9f67ad92f4b0), docs/V9_POST_MERGE_GAPS.md (53 lines, 230aec318e3f7843), docs/V9_DEEP_GAP_AUDIT_124.md (70 lines, 96a3aee5a7f7716d). Production HOLD.
- Monitor session 95830 via .local/audit938soak.log each heartbeat. Expect completion about 05:13 UTC. Poll exited session, verify reconciliation and record measured outcomes with scope and archive hash. Avoid competing heavy loads during this trial. Resume docs/ops/accounting.md line 1 and continue ops guides in filename order, then handoff guides, release packaging, dependency metadata and artifacts. Preserve historical results and existing edits.

## 29 December 2026 | Local practice startup and posting rules

- Rechecked the accounting matrix, local architecture, archive comparison, packing and sample instructions. The prior checkpoints already record manual reads for all 27 docs/ops Markdown files and statement-example.csv. Read docs/backend/design.md and corrected stale MFA, supervised recovery, safe drop, cash/card tender, historical cost and customer receipt descriptions. These documentation reads are separate from code coverage.
- Linux practice startup previously used ambient Compose settings, could generate a new password with an existing database volume and omitted the report image from the build. It now selects a local Unix socket, pins the rehearsal project and file, checks the original pair of volumes and credential, builds the report and runs desktop checks and reconciliation. No persistent volumes were started or changed during this test.
- New simulated launcher tests passed in Git Bash and network-isolated Linux with the scripts mounted read-only. Workflow YAML parsed locally. Seven archive tests, handoff and scoped whitespace checks passed. CI itself was not run. Migration 126 synthetic timed trial reached round 66/600 with 528 family orders and 594 counter sales. Final results pending.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/compose-local.sh | 1-47 | 5ee82443a81413e5 |
| tests/compose-local.sh | 1-55 | 8c24491f720f0291 |
| .github/workflows/checks.yml | 1-252 | 673c309c4079a36b |

## Checkpoint 29 December 2026 at 03:26 UTC

- 655 fully read source files, 124732 lines with matching normalized hashes. Separate guides docs/ops/accounting.md (146 lines, 1272acf37f25c7fc), docs/ops/architecture.md (37 lines, 2fdf7655b75d3ed8), docs/ops/archive-comparison.md (38 lines, 5e4f988f42dc115d), docs/ops/booklists-and-packing.md (72 lines, fbb5555c8ec8d9ee), docs/backend/design.md (76 lines, e40e3584d387cdd6). Production HOLD.
- Resume docs/backend/handoff.md line 1, then backend progress and frontend guides, operation registers, packaging, dependency metadata and artifacts. Monitor session 95830 in .local/audit938soak.log on each heartbeat, expect completion around 05:13 UTC. Verify reconciliation and record measurement scope with the archive hash from the 03:17 entry. Avoid competing heavy loads. Preserve historical results and prior edits.

## Checkpoint 29 December 2026 at 03:38 UTC

Prior source read plus revised dock evidence mapping at line 285.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/generate.mjs | 1-331 | c14a9d298b396029 |

- 655 source files, 124732 lines with matching normalized hashes. Separate manual guide reads docs/backend/handoff.md (353 lines, 2492fd04f87935c0), docs/backend/progress.md (178 lines, f2c0260988b2f810), docs/frontend/contract-requests.md (17 lines, 0c4261e1d4cc905a), docs/frontend/progress.md (213 lines, 4182dc355c0f382c), docs/frontend/browser-results.txt (4 lines, 600070d50bb53460).
- Manually compared backend operations and frontend screens rows 1-78 inclusive. Corrected pricing, warehouse, dock exception and seal report test pointers after inspecting warehouse, warehouse-ui, dock-issues and procurement tests. Checked generator drift, handoff (14 recovery pairs, 126 migrations, 374 operations, 352 paths), 118 local guide links and whitespace. No application changes. Guide corrections cover saved quotes, historical delivery evidence, partial allocations and recovery prerequisites, inherited V8 backlog versus current scope and mobile build origins. Preserved historical browser observations and evidence.
- Resume both CSVs at line 79. Check inherited test pointers against actual suites and generator overrides. Then remaining documentation, packaging, dependency metadata and artifacts. Monitor isolated session 95830 via .local/audit938soak.log each heartbeat (round 124 reached, expect finish around 05:13 UTC), reconcile and record scope with 03:17 archive hash. Avoid competing heavy tests. Production HOLD.

## Checkpoint 29 December 2026 at 03:49 UTC

Rechecked all changes including formatted lines against the previously read release scripts in desktop938.tar. Reviewed the full schema again.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/generate.mjs | 1-331 | 7f161b8d039685b8 |
| tests/handoff.mjs | 1-161 | 4820eafb73861488 |
| scripts/release.mjs | 1-903 | 887a2a071baee05d |
| scripts/release.test.mjs | 1-491 | afe5bec00244581e |
| release/manifest.schema.json | 1-382 | 48ce7b8aee4f7af7 |

- 655 source files, 125044 lines with matching hashes. Separate manual reads docs/backend/operations.csv (375 lines, de67c830d8b37f3d), docs/frontend/screens.csv (375 lines, f132e797cd32f47f), docs/audit-e0ffff0-followup.md (34 lines, e218b664866ad750), docs/audit-v938-access.md (21 lines, f516ab60d1717501), docs/audit-v938-accounting.md (26 lines, 6a2952206f1ac36a), docs/audit-v938-customer-credit.md (31 lines, fd9bced0ea57326f), docs/audit-v938-finance.md (20 lines, 321e45fcf88f4ed1), docs/audit-v938-quotations.md (21 lines, ba519725310565a5), docs/audit-v938-returns.md (18 lines, 51817fa4a1dc5ff7), docs/audit-v938-staff-migrations.md (24 lines, 28003d8f7693a081), docs/audit-v938-supplier.md (20 lines, 0e2e23579f62d147), NBBH-Docker-result.txt (11 lines, d0365e4432bf62d9), NBBH-Progress-8.1.1.md (37 lines, 2f586d5b7fb0d060), NBBH-Progress-8.1.2.md (35 lines, 7d29de8baf53626f), NBBH-Progress-8.1.3.md (34 lines, f16158e3f5d79310), NBBH-Progress-8.1.4.md (35 lines, 8e35e8c1affe2f07), NBBH-Progress-8.1.5.md (29 lines, 08ed55fc6198c95d), NBBH-Progress-8.1.6.md (31 lines, f3a34ba4dc75df9e), release/v1.6.0-local/manifest.json (47 lines, be1cf60ed105c572), release/v1.6.0-local/inputs.sha256 (12 lines, 6acf1a4558db94e4).
- Read both CSVs 79-375 with common columns together, prior targeted audits and V8 reports as historical observations. Fixed stale suite references, payee and return roles. Handoff regression reproduced the serviceEvents error then verified six contract fields, suite names and browser harness presence. This is not branch coverage. Aligned approved schema with runtime artifact, reviewer, simulation, cutover and rollback checks. Runtime release-check remains authoritative.
- Both handoff tests, 33 release tests, generated files, handoff and whitespace passed. Fixed failed CI formatting and rechecked. Draft 2020-12 schema, legacy blocked manifest, six approval shapes and 47 rejection cases passed after fixing a variable in the temporary test.
- Automated only. Verified seven V8 digests and all 12 inputs at afb18a3 via supplied bundle, 22 commits and fsck passed in .local/archive-LrKKDQ. Checked tar paths, types and reads across 176 entries. Preserve historical unsigned bundles.
- Resume dependency metadata at root and mobile package.json, lockfiles, archived component inventories, checksums and remaining artifacts. Monitor session 95830 in .local/audit938soak.log each heartbeat, round 175 reached, expect 05:13 UTC. Record reconciliation and scope with 03:17 archive hash. Avoid competing heavy tests. Production HOLD.

## Checkpoint 29 December 2026 at 03:59 UTC

Rechecked dependency validation, packaging manifest, tests and setup instructions. Prior ranges carry forward with all changed lines read.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-locks.mjs | 1-212 | 367728ee1ce4399b |
| scripts/local-artifacts.mjs | 1-88 | 4fd0174b5fb75612 |
| scripts/manifest.mjs | 1-62 | 581975e204fa4c7b |
| tests/dependency-locks.mjs | 1-221 | 12c50fe33b7e31fd |

- 656 source files, 125339 lines with matching hashes. Revised documentation README.md 1664f83dc816e7c7, docs/frontend/progress.md 4e5d5b9ea08df41a, docs/ops/staging-and-android-tests.md 8d59a27cd8d4c979, docs/ops/school-fulfilment.md ee0255bdcae1dc33.
- Root package-lock.json lines 1–436 manually read raw, then all package metadata through line 4670 in compact record order excluding registry URLs and integrity bytes. Source URLs and encodings checked by tooling, not counted as manual. Read apps/mobile/package-lock.json lines 1–102 and both manifests. Linux x86-64 is required for the root embedded PostgreSQL test package. Retained existing pins. ExcelJS still pulls deprecated glob 7, inflight and lodash.isequal through archiving or CSV libraries. No fresh registry audit or replacement compatibility claim.
- Reproduced missing indirect pins, unavailable required peers and native package omissions in regression fixtures. The pre-install validator now traces package reachability, exact dependency pins and required production flags. Updated setup steps. The local manifest now checks all input hashes and both component inventories against the corresponding locks, including nonoptional indirect components and SHA-512 where supplied. Seven tests, both locks (340 and 610 packages), handoff, manifest syntax and tracked whitespace checks passed. Both legacy inventories passed against archived inputs. Offline npm 11.21.3 in nbbh-load:ci produced lock-only inventories of 325 and 559 components which passed. Installed builds and all inventory dependency edges still need separate checks. No new release produced.
- Resume mobile lock metadata at line 103 (helper meta with dir apps/mobile/), inventory graph checks, archived component inventories, checksums and remaining artifacts. Verify installed npm inventories after soak. Monitor session 95830 via .local/audit938soak.log every heartbeat (round 228, expect finish around 05:13 UTC). Record reconciliation and scope with 03:17 archive hash. No competing heavy tests. Production HOLD.

## Checkpoint 29 December 2026 at 04:09 UTC

Carried forward earlier source reads after reviewing changed sections, including the new asset reader adapter, installer, release input and inventory checks.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-locks.mjs | 1-214 | 34fd686070594db3 |
| scripts/local-artifacts.mjs | 1-121 | 7b5ec0921982852a |
| tests/dependency-locks.mjs | 1-305 | b9baf40b2ddc1321 |
| apps/mobile/metro-assets.mjs | 1-24 | 09b51a34558c7ceb |
| apps/mobile/package.json | 1-35 | ec1df7831f70bb10 |
| scripts/verify-android-config.mjs | 1-50 | 3e600f7a41508db3 |
| scripts/build.sh | 1-35 | cf550fefc30e9340 |

- 657 source files, 125502 lines with matching hashes. Separate metadata apps/mobile/package-lock.json b2496b61c3d80783 and docs/frontend/progress.md d35e532a484bf6d0.
- Mobile lock metadata continued at original line 103 through the end (7688 lines after adding the installation flag). Inspected consecutive compact package records, including versions, declared licences, engine requirements, dependencies, overrides and optional peers. Registry URLs and integrity encodings checked separately by tooling, not counted as manual. Deprecations include fontfaceobserver and rimraf. Some licence fields are absent. No new registry audit or licensing determination.
- npm's installed Metro 0.83.3 read file names through image-size 2 and crashed on a local PNG, although the buffer case passed. Kept the existing pin. The postinstall compatibility script verifies both exact source hashes, converts filenames to bytes and is safe to rerun. Both package manifests and adapter now join the release checksum list. A changed upstream reader needs review. The mobile setup guide records the installation step.
- Offline Linux test used the cached dependency tree matching the original mobile lock. The read-only package owner prevented directly modifying that tree, so the unprivileged test used a disposable writable copy of Metro. Postinstall ran twice, both image checks and the preview and production Expo configuration checks passed. React Native schema generation found 74 Android modules with the glob override using the package's configured src directory (an initial Libraries/Components probe found none). No native binary built.
- A regression reproduced missing inventory links. Validation now compares indirect and peer links and rejects duplicate, unknown and disconnected entries. Eight dependency tests, both lock checks, handoff, shell syntax and tracked whitespace passed. Automated graph comparison passed for the two historical inventories against afb18a3 and npm 11.21.3 lock-only inventories (325 and 559 components). These checks do not prove installer or binary provenance.
- Resume at archived release/v1.6.0-local/server.cdx.json and mobile.cdx.json metadata, checksums and remaining evidence. After soak, verify installed inventories and fresh mobile export with the changed installer. Monitor session 95830 via .local/audit938soak.log each heartbeat, round 274 reached, expect finish around 05:13 UTC. Record scope and reconciliation with 03:17 archive hash. Avoid heavy competing tests. Production HOLD.

- Additional read through line 43 in both historical CycloneDX files. Build host directory names differ from the project names. Use the root bom-ref and package URL for identity. Automated package URL check matched every component in both files. Resume from first component (helper cdx with server or mobile, zero-based index 0). Check package URLs and scope in current npm 11 output before extending inventory validation.

## Checkpoint 29 December 2026 at 04:19 UTC

Read new script and revisited edited sections of previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/local-artifacts.mjs | 1-159 | f9c55318cdd3f775 |
| tests/dependency-locks.mjs | 1-320 | 9a55680b1ab242ff |
| scripts/package-web.sh | 1-19 | 66f89d1d2faa1440 |
| scripts/build.sh | 1-35 | 7a697ef9640f3785 |
| .github/workflows/checks.yml | 1-256 | db38e131537fc69d |

- 658 source files, 125578 lines with matching normalized hashes.
- Historical v1.6.0-local manifest and inputs read. Inspected consecutive compact CycloneDX records for server 0-242 and mobile 0-544 with root links, versions, scope, licence, hash algorithm and dependencies. Raw hash values, descriptive metadata and compiled bytes excluded from manual totals. Eight historic server packages have no distribution or hash in the original lock. Missing mobile licence fields include qrcode-terminal and requireg. No changes to historical records.
- Automated digest comparisons matched all seven archived artifacts, twelve inputs against afb18a3, 172 SHA256SUMS entries (163 via fc627b2 plus nine local files), 636 V9-SHA256SUMS entries against cadeac6. These are historical baselines. They do not attest to current changes.
- Reproduced acceptance of incorrect package URLs and missing pins in inventory evidence. Validator now verifies both locks, URLs, scope, library type and hash and distribution records. Passed historical inventories against afb18a3, current npm 11.21.3 offline lock-only inventories (325 server and 559 mobile), ten dependency and handoff tests, handoff check and tracked whitespace checks.
- Customer tar omitted the image used in Bookshop.tsx. Added web packaging with checked inputs and tar comparison, and CI coverage. A lightweight isolated Linux fixture passed both archives with the actual WebP, byte comparison, missing and linked image rejection, excluded cache and build metadata, and overwrite refusal. Full fresh Next builds still pending.
- Read evidence/build-811.txt through build-816.txt, build.txt and ci-final.sha256. All seven contract hashes matched archived revisions 815aa2b, fc9fe79, fc53256, 6ba1b49, 478c41b, afb18a3 and 452d37b respectively. Each reported local builds with Docker promotion blocked. The 816 Hermes path matches the archive. The CI hash belongs to 452d37b and predates workflow update e65caf8. Resume at evidence/docker-update.txt line 1 in filename order. Check release image loop against invites target and Android export contents. Monitor session 95830 via .local/audit938soak.log each heartbeat, round 328 reached, expected completion around 05:13 UTC. Record scope and reconciliation with 03:17 archive hash. After soak verify installed inventories and fresh mobile export with changed installer, then web packaging against fresh Next builds. Avoid heavy competing tests. Production HOLD.

## Checkpoint 29 December 2026 at 04:29 UTC

New scripts and tests inspected in full. Revisited changed sections in previously read files.

| File | Lines | File hash |
| --- | --- | --- |
| Dockerfile | 1-71 | 98553a59299e1c69 |
| scripts/check-mobile-archive.mjs | 1-79 | f5fab308675cdbed |
| tests/mobile-archive.mjs | 1-65 | 245c41372ae986cd |
| scripts/manifest.mjs | 1-64 | 216f461245eb38cd |
| .github/workflows/checks.yml | 1-259 | f8905c798fff2a92 |
| apps/api/schoolRegister.ts | 1-445 | f55a939eff314158 |
| apps/api/register.ts | 1-535 | 7912b65940a20ef1 |
| tests/register.mjs | 1-152 | a82a5e418be1605a |

- 660 source files, 125806 lines with matching normalized hashes.
- Documentation edits separate from source counts. docs/administrator.md d94e03617c49c999 and docs/ops/cloud-release.md 5671980cae5545f1.
- Read historical evidence/docker-update.txt through v9-accounting-9.23.0.txt in filename order including the contents of every populated row in the ten synthetic weekly workbook tabs. Accounting 9.21–9.23 control lines viewed as changes from the last unique record and references to exact repeats. No automated comparisons counted as source coverage. These logs mix old contracts and synthetic restores. v9-38-local-controls.json reports API 9.37 and database 124. OCR improved to 365/365 numeric tokens on five tuning pages with conflicts, no independent holdout. Old npm audit results do not describe the current locks.
- Reproduced a missing bootstrap command in the API image layout. GCE already builds invites separately with the ops profile. The six-image ECS set now inherits the invitation modules in the API stage and checks refusal with missing target settings. Offline Linux layout checks passed both missing target and unapproved ECS refusal after clearing a conflicting disposable fixture flag. The complete production Dockerfile was not built. Production ECS delivery and bounce processing remain separate acceptance gaps.
- Manifest and CI now require an exact Android export inventory, linked metadata and intact Hermes file length, magic and compiler checksum. Corruption tests and archived export passed with Windows and Linux tar. This checks format only, assumes no external assets, and does not validate native runtime or signing.
- Comparing school registers to the guide exposed omitted Sunday rows for activity without sets or cash. Weekly and Sunday sheets now derive class, loose, card, return, pickup refund and net cash values from the daily records. Existing class and cash positions retained. Main workbook includes school cancellations and avoids creating school weeks for unrelated shop returns. Original failing fixture passed after fix. TypeScript compilation, four register tests, mobile archive test, handoff, and tracked whitespace checks passed. PostgreSQL and browser retest of changed queries pending. Used ExcelJS for historical workbook and compiled tests under .local/weekly938 because host Python lacks openpyxl and tsx failed user lookup.
- Checked the five new column labels in Hindi and Bengali. The school integration retest should include tests/staff-documents.mjs and bash scripts/test-work-orders.sh school-register. Read v9-actions-ui-9.18.0.txt and both v9-attribution 9.25.0 logs with the same compact control comparisons. Expense remainders of 101 and 525 paise were visible even though ordinary checks passed. These amounts alone do not establish a posting error. Resume at evidence/v9-bank-changes-9.22.0.txt line 1. Monitor session 95830 via .local/audit938soak.log each heartbeat, round 381 reached. Expect completion around 05:13 UTC. Record scope and reconciliation with 03:17 archive hash. After soak verify installed inventories and fresh mobile export plus scripts/check-mobile-archive.mjs with changed installer, web packaging against fresh Next builds, and rerun school register PostgreSQL and browser flows. Avoid heavy competing tests. Production HOLD.

## Checkpoint 29 December 2026 at 04:39 UTC

Revisited changed sections of previously read sources.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/catalogue.ts | 1-293 | 88715159fc966b45 |
| apps/api/sales.ts | 1-919 | 7264a6b423db0964 |
| apps/mobile/App.tsx | 1-929 | c20257e4217f4e5d |
| tests/catalogue.mjs | 1-77 | e881fee118aaad41 |
| tests/mobile-tools.mjs | 1-232 | 23e3adb1d395c641 |
| packages/mobile-tools.ts | 1-204 | 2d02a20671a94f64 |
| packages/sku.ts | 1-44 | 215e0d28b221187f |
| scripts/docker-drill.ps1 | 1-116 | 6f4f49b5fd0f7498 |

- 660 source files, 125860 lines with matching normalized hashes.
- Inspected consecutive historical evidence v9-bank-changes-9.22.0.txt through v9-exchange-bank-9.19.0.txt, including cash, custody, cipher and catalogue plans. Repeated reconciliation data viewed as field changes and exact repeats. Plans inspected by node, predicate, buffers and actual timing, omitting planner estimates. The old broad typo result improved from 640.249 to 51.840 ms, while Geograpy rose from 11.413 to 17.993 ms. No current performance inference. The first v9-docker.txt run failed sale reconciliation and the second passed.
- Reproduced a padded Geography query losing its literal match and suppressing suggestions in isolated PostgreSQL. Fixed exact scan trimming, pasted title whitespace and shared literal pagination rules. The mobile counter now recognizes valid ISBN separators consistently with the server and preserves exact proprietary barcode and offline grant rules. Passed CPU-limited PostgreSQL tests with 121 synthetic titles, page boundaries, misspellings and exact codes, plus Sunday IST cutoff and shop exclusions using small fixture tables. No current full database or browser claim.
- Server and mobile TypeScript, four register tests, 49 unit, checkout recovery, mobile and intake tests, handoff and tracked whitespace passed. Unit mock required APP_ENV=test and permission for loopback after EACCES. No external service.
- Docker recovery previously compared reserialized totals and accepted malformed field types. The drill now freezes writers after restart smoke checks and compares complete reports with recovery digests for dump and restore. PowerShell parser and mocked valid and malformed controls passed after preserving the function parameter block in the harness. Full Compose run pending. Next verify drill behavior with mocked complete launcher, compare scripts/reconcile.mjs with all recovery controls and check available offline images.
- Resume evidence/v9-finance-ui-9.19.0.txt line 1. Monitor session 95830 via .local/audit938soak.log, round 430 reached. Expect finish around 05:13 UTC and record scope and reconciliation with 03:17 archive hash. After soak verify installed inventories, fresh mobile export with changed installer and archive checker, fresh Next web packaging and tests/catalogue.mjs, catalogue-intake, tests/staff-documents.mjs and school-register browser flows. Avoid heavy competing tests. Production HOLD.

## Checkpoint 29 December 2026 at 04:49 UTC

Read new test and revisited changed sections of previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| tests/docker-drill.ps1 | 1-83 | a572b73ecca2bfb2 |
| .github/workflows/checks.yml | 1-262 | 68cc79e984211dc6 |
| scripts/recovery-controls.mjs | 1-362 | b0f35cdf479482ee |
| scripts/reconcile.mjs | 1-1361 | db42c4d9f0370eb1 |
| scripts/restore.sh | 1-19 | 52db6155f1ec3e36 |
| scripts/live-drill.sh | 1-79 | 4166c098c7a43196 |
| tests/recovery-controls.mjs | 1-106 | 30c4de05835d4740 |

- 661 source files, 126022 lines with matching normalized hashes.
- Manually inspected historical evidence v9-finance-ui-9.19.0.txt through v9-fulfilment-9.34.0.txt with repeated reconciliation JSON shown as deltas. Both fulfilment logs record eight passes and identical pre/post restore totals.
- Added complete PowerShell launcher mocks to CI. All six valid and malformed cases passed locally. Actual Compose run pending because current base image unavailable offline.
- Restored rows can match while identifiers are stale. Recovery reconciliation now also validates all 21 owned counters, default binding and next values without advancing them. Physical restore opts in separately to keep hosted permissions unchanged. Updated disaster recovery guide. Two isolated offline PostgreSQL 17 runs with 126 migrations checked digest ordering across 280 tables, time zones, key coverage, stale, cycling, exhausted and unbound counters and read-only reconciliation. Bash syntax, handoff and tracked whitespace checked. Rerun full live-drill with WAL and logical restore after soak.
- Manually read v9-full-validation.txt lines 1-359, v9-gap-audit-124.json lines 1-64 and v9-hosted-9.3.0.txt lines 1-14. Worker termination is consistent with the deliberate outage drill in ops. Historical audit flags a missing queue pilots file, still absent but no active link in docs or README. Its ok result coexists with unresolved bank and physical exceptions. No production acceptance inferred. Resume evidence/v9-https-9.10.0.txt line 1. Monitor session 95830 via .local/audit938soak.log, round 477 reached. Expect finish around 05:13 UTC and record scope and reconciliation with 03:17 archive hash. After soak verify installed inventories, fresh mobile export with changed installer and archive checker, fresh Next web packaging and tests/catalogue.mjs, catalogue-intake, tests/staff-documents.mjs and school-register browser flows. Avoid heavy competing tests. Production HOLD.

## Checkpoint 29 December 2026 at 04:59 UTC

Read the new tests and revisited changed code in previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| tests/ingress.mjs | 1-62 | b48258989b118d2b |
| .github/workflows/checks.yml | 1-262 | 6c0e158416fec2db |
| scripts/check-ingress.mjs | 1-59 | de73c4a57e540385 |
| scripts/test-edge.sh | 1-35 | 9ee296929d6510ba |
| apps/admin/pages/_document.tsx | 1-13 | 2bc427869eb143df |
| apps/customer/pages/_document.tsx | 1-13 | 463054897a3cb0c6 |
| scripts/package-web.sh | 1-25 | fc37f73d98c34250 |
| scripts/check-handoff.mjs | 1-365 | b84d5f8db1b49bbd |
| tests/handoff.mjs | 1-171 | bb1e41755f0f7171 |

- 662 source files, 126119 lines with matching normalized hashes.
- Manually reviewed historical evidence v9-https-9.10.0.txt through v9-order-recovery-9.23.0.txt. Display grouped identical lines and showed control changes. Individual timings omitted for order cases from 9.19. Historical 9.7 HTTPS connection refusal preceded a successful retry. Old CI guest p95 reached 10,772 ms, checkout 3,670 ms. Those timings do not measure this candidate. Order log 9.23 ends after restored bank and credit balances, without the 9.22 damaged-copy recovery section.
- Historical summary 9.37 line 36 labels postMergeRecovery as migration 123, but structured records at 270 and 346 show postMergeRecovery at 124 and recoveryAt123 at 123. Preserved the evidence. Handoff now validates both sets of 14 pairs, rejects repeated source digests, changed historical HOLD, duplicate JSON keys and inexact counts. Direct handoff and both test groups passed with altered fixtures. These are internal consistency checks only.
- The public route probe accepted swapped staff and guest Next sites, partial protection header matches and exposed private probes. Added distinct site markers, checked those during web packaging and health, and moved the private route checks from fixture-only to the shared probe. Documented compatibility with rollback builds in the deployment guide. Old unmarked builds fail these checks. Passed 12 ingress tests, shell syntax, offline synthetic packaging for both sites including wrong and absent markers, image byte comparison and tracked whitespace.
- Prepared 628 source inputs in .local/edge938-recheck.tar SHA-256 3034d3c5bea942e96e25af190da8d3100869cf2b10d526c42e8d4b9f3e4980c8 for real Next, Caddy and live recovery runs after soak. Cached staging and live images have older dependencies, no pdfjs or canvas and some PostgreSQL transitive integrity differences. Rehearse separately from installed inventory verification. Use fresh source directory with jsqr mounted and local-only network.
- Read v9-packing-9.6.0.txt and both planning logs 9.12 and 9.13. These report no stock drift and include concurrent edit checks. Resume evidence/v9-preview-9.10.0.txt line 1. Session 95830 at round 529, check .local/audit938soak.log, expect finish ~05:13 UTC. Record final reconciliation against the earlier 03:17 archive. After soak run isolated HTTPS and live recovery rehearsals, installed inventories, fresh mobile export and archive check, catalogue, catalogue-intake, staff-documents and school-register browser flows. Production HOLD.

## Checkpoint 29 December 2026 at 05:09 UTC

Revisited changed sections of previously reviewed source files.

| File | Lines | File hash |
| --- | --- | --- |
| apps/mobile/App.tsx | 1-939 | 121a830143fa09e2 |
| apps/mobile/app.config.js | 1-32 | 35c8940ace9fcb38 |
| scripts/build.sh | 1-36 | e288d76777907032 |
| .github/workflows/checks.yml | 1-262 | 79c12fe6ed722098 |
| scripts/check-mobile-archive.mjs | 1-85 | 22911b98d9d33a60 |
| tests/mobile-archive.mjs | 1-78 | 839e41d8b752c949 |
| scripts/v9.test.mjs | 1-288 | a7d0b35f5ad7c728 |
| scripts/check-performance.mjs | 1-125 | 85d2fb6ef3ae96ee |

- 662 source files, 126215 lines with matching normalized hashes.
- Manually reviewed consecutive evidence v9-preview-9.10.0.txt through v9-recovery-ui-9.3.0.txt and separately v9-soak-123.json. Identical lines grouped, reconciliation objects shown by differences, progress bar graphics and individual timings in procurement, profit and recovery summaries omitted. Expo exports record 592 modules, without native device evidence. Historical profit 9.26 retains a 2900 commission overpayment, recovery 9.24 includes one open investigation and five unsigned shifts in its custody case. Passing ordinary reconciliation does not clear those issues.
- Local Android export could inherit a hosted address and missing address injection could default a release build to an emulator. Pinned local builds to the emulator, limited development addresses, blocked disabled injection, added a no-address screen before counter startup and documented recovery in frontend progress. Local Android archive checks now require the installed compiler’s version 96 and an emulator string, rejecting known hosted endpoints. These string checks cannot prove runtime routing. Real Hermes compiler smoke accepted emulator bytecode and rejected staging. Mobile TypeScript passed in the cached Linux environment.
- Cross-checked historical monitor windows, trial resources and published tables. Handoff rejects hidden alarms, changed CPU limits, wrong peak figures and repeated table rows. Both trial files and migration 123 soak remain unchanged. 36 V9, lock and mobile packaging tests, direct handoff, shell syntax and tracked whitespace passed.
- Installed offline npm 11 inventory for cached mobile dependencies passed against the current lock (549 components). The older server image failed correctly at pg-int8 without current distribution metadata, with 243 components in total. Check a clean current Linux install separately. Prepared .local/mobile938-recheck.tar SHA-256 0985a14546a1f87e7d26ade41a508b9c2d3a34026ed9526e5f4d1ce19792959f before the performance-only changes.
- Reviewed v9-regression-9.0.0.txt through line 249 using the same grouping. It records four staff sessions even at 100 concurrent requests and 197 receipts at watermark 324. Resume evidence/v9-regression-9.1.1.txt line 1. Session 95830 reached round 579. Check .local/audit938soak.log and final reconciliation around 05:13 UTC. Rechecked .local/desktop938.tar digest matches 03:17 record. Then run the isolated HTTPS and Next packaging rehearsal and live WAL and dump restore from 04:59, full offline Expo export, installed server inventory, catalogue, catalogue-intake, staff-documents and school-register browser checks. Production HOLD.

## Checkpoint 29 December 2026 at 05:18 UTC

Revisited changed sections of previously reviewed source files.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-performance.mjs | 1-159 | 641c68b26c43a52f |
| scripts/check-handoff.mjs | 1-366 | a5c2d076c872e211 |
| scripts/v9.test.mjs | 1-288 | 1b901bf21eaa26ec |
| tests/handoff.mjs | 1-175 | 58c30f40cfdf1578 |

- 662 source files, 126254 lines with matching normalized hashes.
- Manually read historical evidence v9-regression-9.1.1.txt through v9-unit.txt in filename order. Viewed repeats and long reconciliation records as differences, grouped latency and pass totals, omitted individual timings, repeated build progress and request IDs. The 9.34 regression records 127 test passes. Its stopped restore matches 211 receipts at movement 941 with one pending replacement and eight unsigned shifts. The SES record covers loopback only.
- Session 95830 finished successfully. Verified the 03:17 input archive and all 600 sequential rounds automatically. Saved [migration 126 measurements](../evidence/v9-soak-126.json) with archive and log hashes and updated [performance report](V9_PERFORMANCE_REPORT.md). The synthetic two-hour trial had 5,400 checkouts, 4,800 family orders, zero failures, 93 ms checkout p95, 189 ms approval p95 and 1,863 ms queue p95. No jobs pending. Final ordinary reconciliation matched all 10,200 receipts and invoices and 534,000,000 paise with zero cash and stock differences. This snapshot predates later review changes. It establishes neither production capacity nor cutover approval.
- Handoff now checks the new report and snapshot separately. Corrected the historical duplicate-row test to select migration 123 explicitly after adding the new section. All 29 V9 and handoff tests and tracked whitespace checks passed.
- Using the 04:59 archive, the isolated hosted fixture correctly refused the local drill flag. Removing that flag exposed the cached image's missing PDF library. Mounted local pdfjs-dist and jsqr read-only. Fresh Next production builds, Caddy TLS routing, both site markers, header and private path checks, test invitation and secure session, both web packages and customer image comparison passed offline. This does not verify a clean dependency installation.
- Live recovery succeeded with the same source archive. Physical WAL replay restored all eight receipts without the later marker. Logical restore matched the three-receipt snapshot and identified five later sales. Sequence checks passed and the temporary changed receipt was detected.
- Full offline mobile export from the 05:09 snapshot passed using copied installed modules. Both Expo profiles, Metro install and image reads, TypeScript, 549 inventory entries, 619 bundled modules, archive structure, local endpoint and Hermes checksum passed. Disposable bytecode SHA-256 7234f9e8f10dbcd01075136565ad54e6ac148572c9da0f00165f16f26107dc6e. No physical or signed app test.
- Resume evidence/v9-verification-9.35.0.txt line 1. Offline clean server install found no cached zod. Poll disposable public registry session 60326 with scripts disabled. Next run catalogue, catalogue-intake, staff-documents and school-register browser checks. Production HOLD.

## Checkpoint 29 December 2026 at 05:29 UTC

Revisited the changed catalogue test at lines 36–46 of the previously reviewed file.

| File | Lines | File hash |
| --- | --- | --- |
| tests/catalogue.mjs | 1-80 | 76d0a9887f615b57 |

- 662 source files, 126257 lines with matching normalized hashes.
- Read the remaining historical verification evidence from v9-verification-9.35.0.txt through verify.txt, including 9.36 differences, 9.37 and 9.38 contract histories, the work order and UI logs and 811–816. Compared repeated records by unique content and ledger changes, omitting individual case timings. This is a grouped artifact review, outside the source line count. The 211-receipt rehearsal had eight unsigned shifts and one pending replacement. Earlier restores cover smaller sets of controls. No historical evidence or original hashes changed.
- Local Chromium and PostgreSQL exposed an invalid whole-response comparison for padded catalogue titles. Checked both pages by items and cursor with distinct request IDs. Rebuilt both sites, passed both school register browser checkpoints, six document checks, four catalogue and three intake tests. Ordinary reconciliation matched one receipt and zero cash and stock differences. Tracked whitespace check passed.
- Clean npm 11 Linux installation with lifecycle scripts disabled and inventory comparison passed twice. Archived 262 installed packages in .local/clean938deps/installed.tar SHA-256 b24de6e99fe110fcd48cd32b0ae141f94b5cda5ccac2f5def0cb53d1d055bdfb. Started disconnected full verification, restore and school register from 966-file .local/full938-recheck.tar SHA-256 62daacc4a0f305c33c60489f1ce6096c3f21430e68def12b6fd1512d21150184, Node 24.24.0.
- Resume with session 49447 and .local/full938-recheck.log, then .github/workflows CI test matrix from line 1 against ops, scripts/test-work-orders.sh and restored suites. Verify coverage of newly added tests, run missing groups and trace failures to implementation. Production HOLD.
- Cross-check started with .github/workflows/checks.yml lines 1–100. All 12 work-order selections have CI calls including the default. Resume line 101. Validate script prerequisites and whether the local detached run reproduces the same build, restore and ledger coverage.

## Checkpoint 29 December 2026 at 05:39 UTC

Revisited changed sections of these previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| .github/workflows/checks.yml | 1-260 | 2a0cc2f6f94a0a2a |
| scripts/test-v934.sh | 1-78 | 52212f7e0be5b012 |
| scripts/test-fulfilment-recovery.sh | 1-172 | 76af97d0f0a46578 |
| scripts/recovery-controls.mjs | 1-364 | 06ec3927e7640cb1 |
| tests/recovery-controls.mjs | 1-111 | ebbc3e29bc59bace |

- 662 source files, 126262 lines with matching normalized hashes.
- Cross-checked .github/workflows/checks.yml from line 101 to end against the shell runners, workflow dispatch, native restart imports and ledger recovery assertions. The controls job skipped restore. It now checks the independently reviewed historical observations and statement snapshots after restore. Added isolated planning, catalogue query plans, supplier controls and seal-close jobs and included staff purchasing in the portal suite. Parsed all 24 distinct isolated matrix entries locally. The detached shell exercise reuses installed dependencies instead of installing again.
- Recovery now checks sequence and column types and requires the default for a serial column to use the actual next value. Added a temporary shifted-default regression. Every isolated ledger restore now requests sequence verification. The updated physical and logical live drill passed with 8 and 3 receipts respectively. Checked altered receipt detection, sequence cases and all 17 controls tests with matching stopped-copy controls in session 85077. Tracked whitespace passed. No historical hash changes.
- Initial 966-file run missed demo/legacy.json. A nested mount created a root-owned directory. A separate fixture mount resolved that. With lifecycle scripts disabled PostgreSQL needed its included link hydration step. Applied that step only to the temporary extracted packages. New 968-file archive .local/suite938-review.tar includes demo, both CI changes and the sequence checks, SHA-256 54cc5d9b8839329b3a1c93a72d3751ea26632e9d2ffde0ad6bbbb1f5a828a390.
- Resume by checking sessions 81636 (.local/full938-recheck-pg.log, verification, restore and 12 work-order selections), 73702 (.local/full938-recheck-matrix.log, 6 isolated suites then portal) and 16130 (.local/suite938-review-finance.log). The first two used the earlier sequence checks. Database initialization on the disk-backed volume takes around two minutes each. After finance run supply using the 968-file archive and temporary database filesystem. Then continue cross-check of release identifiers, starting at .github/workflows/release.yml line 1 against scripts/release.mjs. Lightsail workflow, monitor and host use 81 characters, generic build and manifest accept 91. Check whether the paths overlap. Production HOLD.
- Follow-up read release.yml lines 1–76. Generic dispatch accepts 91 characters and package requires staging. Resume line 77. Catalogue matrix completed the query-plan exercise.

## Checkpoint 29 December 2026 at 05:49 UTC

Revisited changed sections of previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/release.mjs | 1-908 | 48f56932b27cee7d |
| scripts/release.test.mjs | 1-517 | 82f25abd078a4886 |
| scripts/lightsail.mjs | 1-109 | 350f7e6d4e08254f |
| scripts/check-ingress.mjs | 1-71 | f0936d8fa8002316 |
| tests/ingress.mjs | 1-84 | 14127795a0fc5be0 |
| scripts/test-fulfilment-recovery.sh | 1-181 | da5ac70f8cdc0122 |

- 662 source files, 126337 lines with matching normalized hashes.
- Reviewed release.yml from line 77 to end and compared the release validators with database configuration, the two rollout scripts, Terraform listener paths, site headers and anonymous endpoints. The generic verifier could accept a Lightsail host mismatch or an ID too long for that host. Added matching host, region and ID validation and kept the separate 91-character ECS limit. The ECS check now rejects the PREVIOUS_ID placeholder before approval. Documentation update separate from source totals, docs/ops/cloud-release.md 4d4252705150473c.
- ECS activation and smoke checks previously accepted two HTTP 200 responses even if sites were exchanged. Added checks for distinct site markers, API response identity and cache protection, denied cross-site requests and private paths. Retained the stricter Caddy header checks. All 89 local release, ingress, V9, cutover and handoff tests passed with mocked ECS responses. Prettier and tracked whitespace passed. No cloud run.
- Session 16130 passed 93 finance tests and seven restores. Its eighth restore compared the final expense state against an intermediate allocation. Traced SCH101 through USEEST, FREEEST and FIXEST. Now verifies both the earlier 101-paise remainder and final 1,001-paise balance with the remaining 400-paise school estimate. Session 44054 passed seven tests and the corrected attribution restore. Session 14534 passed 67 supply tests, four restores and 12 reconciliations.
- Full offline verification in 81636 passed 198 Node tests. Stopped restore matched the same 212 invoices and receipts, digest 65dc4cf24f7c9a1471fea6e0205988ba1c90c02e1f97bf3d82ff84556cf28533, in 3,332 ms. Zero stock or cash difference, nine unsigned shifts and bank reconciliation still open. During the worker outage with other local jobs running, 100 sessions had zero request errors, search p95 261 ms and checkout p95 4,426 ms. This exceeds the two-second pilot target in a different workload. Recheck separately without competing jobs.
- Resume with 81636 (.local/full938-recheck-pg.log, remaining work-order browsers), 73702 (.local/full938-recheck-matrix.log, 37 checks complete and portal pending) and 44367 (.local/updated938-review-finance.log, full finance rerun). Latest 968-file input .local/updated938-review.tar SHA-256 6cfec4c203d997fe87a2d20b40039b66a7b52d55da1e4dde5d44284c4c2524da. Next verify the shared ingress changes against the disconnected TLS gateway, then follow the worker-outage workload from tests/load.mjs line 1 through the checkout path. Production HOLD.
- Read tests/load.mjs lines 1–83. Staff mode uses 100 separate users and devices. Only setup permits one rate-limit retry. Resume at line 84. School register browser and its reconciliation passed in 81636. Portal build and finance checks still active.

## Checkpoint 29 December 2026 at 05:59 UTC

Revisited changed sections of previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/sales.ts | 1-935 | f4ce3e9a11401aae |
| tests/counter.mjs | 1-541 | 24773638694d5be2 |
| tests/load.mjs | 1-191 | d1f8017025b17d56 |
| scripts/v9-load.sh | 1-80 | 81c5ae615b98637e |
| tests/receivables-ui.mjs | 1-234 | f992754a56e057aa |
| .github/workflows/checks.yml | 1-261 | 4f90de0b9a059ceb |

- 662 source files, 126406 lines with matching normalized hashes.
- Followed tests/load.mjs from line 84 through the end, including concurrent reporting, outbox sampling, latency and failure accounting. Cross-checked the cashier quote, checkout, tender, commission, movement, audit, command replay and posting paths. Sale intents are opaque text. A quote previously issued one query per item, up to 1,000 queries with potentially different snapshots. Now reads price and availability for all requested SKU and location pairs in one ordered query, retaining repeated SKUs across groups without exposing cost fields. Checkout still revalidates prices and stock. Session 11324 passed compilation, four counter tests and eight pickup tests on separate fixtures with both reconciliations. The new test checks order, missing product, sibling demand and private fields.
- Session 44367 completed all 93 finance tests and eight cold restores including attribution. All 17 ledger checks passed. The updated shared gateway probe passed in 58253, including TLS expiry signals, role restrictions, staff and guest headers and paths, invitation and logout against the local fixture and both web packages. No external traffic.
- The follow-on work-order browser check in 81636 failed at the interrupted credit-note response after full verification and school register had passed. The old assertion discarded the HTTP status. The new assertion reports status and application code while withholding the body. The rebuilt rerun in 57403 passed the same credit note, return, payout, reversal and retry scenarios. Its local test runner supplied a disposable verified marker after compilation and both site builds to run the remaining work-order scripts independently. The earlier response failure has no confirmed cause. Repeat on a fresh fixture.
- The load test now records quote latency separately, checks receipt and invoice identifiers and supports a standalone worker outage in scripts/v9-load.sh --staff. This verifies 179 distinct pending checkout resources before restarting the worker. Session 57272 passed, see .local/counter938-review-staff.log with the 968-file .local/counter938-review.tar SHA-256 f05c50d7aea49411c8f6a71d27ef3c999b9822aa4c02fe1c5772d6f04ee206f7 and updated scripts/v9-load.sh SHA-256 81c5ae615b98637e1f43a1cab8144d503d42a1a762daba3c64dba2409d9bdc6c. Browser jobs overlapped this functional check. At 100 staff sessions search, quote and checkout p95 measured 719, 678 and 780 ms with zero reported errors. The restarted worker processed all 458 queued jobs and the subsequent database restart preserved reconciliation. This temporary filesystem run differs from the disk-backed verification. Added the independent outage to CI and checked parsed YAML and tracked whitespace. Resume by checking 57403 (.local/updated938-review-work.log) and 73702 (.local/full938-recheck-matrix.log). When idle run the worker outage separately and rerun mixed load including PostgreSQL restart. Next trace receivables retry timing from tests/receivables-ui.mjs line 60 and verify all remaining browser outcomes. Production HOLD.

## Checkpoint 29 December 2026 at 06:09 UTC

Revisited changed sections of previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/settlements.ts | 1-290 | fadc14659a92492d |
| apps/api/customerActions.ts | 1-453 | 98edcb8858dc2ecc |
| packages/ui/shared.tsx | 1-214 | 56108bb9d3f7ce28 |
| tests/customer-actions.mjs | 1-439 | 459a398b7bdd206a |
| apps/admin/SchoolLinks.tsx | 1-250 | 6528ab26f7c6a745 |
| apps/admin/TradeSchools.tsx | 1-228 | 256f1ae8022a5451 |
| apps/admin/SaleCosts.tsx | 1-257 | 5da10d04cd5d8f7e |
| apps/admin/Attribution.tsx | 1-476 | add9ded9a7597899 |
| tests/profit-ui.mjs | 1-704 | e6be95f9e6e86da8 |

- 662 source files, 126490 lines with matching normalized hashes.
- Session 57403 passed the remaining 11 work-order selections. Session 66200 passed three fresh rounds of the work and receivables browser tests with reconciliation. Reviewed tests/receivables-ui.mjs from line 60, both settlement screens, posting and review handlers against migrations 044, 045, 051 and 103 and scripts/reconcile.mjs 547–565. The earlier interrupted credit-note failure did not repeat. Its cause remains unproven.
- Application, payout and reversal paths now verify the original independent approval, journal count, account sides, location and amounts before relying on a posted customer document. The original splits remain authoritative after partial use. Cancelling an unpaid refund releases the hold without moving money. Session 18135 passed 27 customer action, receivable and exchange tests, including missing, short and extra journal cases, with six reconciliations and three matching restores.
- Traced the routed profitability browser test through TradeSchools, SchoolLinks and Profit. In 73702 the earlier branch timed out at profit-ui.mjs line 397 despite the same check passing separately. Added an explicit assertion on the selected school response and routed invoice before checking the displayed total. Also prevented Enter in evidence fields from choosing the first review decision for trade links, school links, sale costs and attribution. The first three previously interpreted missing submitters as declines. Added browser coverage for implicit trade link submission. Node syntax and tracked whitespace passed. Session 88851 is rebuilding and rerunning portal tests using .local/journal938-review.tar SHA-256 fd6bb9461f4d32484220f68ac0b1c732402d1afef1592ee9c4d5aaf657a0ec6e. TypeScript passed for the admin build.
- Resume at apps/admin/CollectionHistory.tsx 113–206 and ReturnHistory.tsx 174–224. Both decisions still treat absent submitters as declines. Check implicit submissions also in BankChanges line 153, Commission 68 and 433, Costing 38 and ShiftControl 89, 192 and 307. Verify explicit keyboard choices remain usable. Check 73702 (.local/full938-recheck-matrix.log) and 88851 (.local/journal938-review-portal.log), then run disk-backed staff and mixed outage checks separately when idle. Production HOLD.

## Checkpoint 29 December 2026 at 06:19 UTC

Revisited changed sections and read the new shared browser helper in full.

| File | Lines | File hash |
| --- | --- | --- |
| apps/admin/CollectionHistory.tsx | 1-240 | 1e947433bc17392f |
| apps/admin/ReturnHistory.tsx | 1-314 | 3d66c79d1daa071a |
| apps/admin/BankChanges.tsx | 1-192 | bdadd08bfaaaa89e |
| apps/admin/Costing.tsx | 1-493 | 0348dc0487b631ff |
| apps/admin/Commission.tsx | 1-469 | aa4435d4812492bd |
| apps/admin/ShiftControl.tsx | 1-347 | 08e8fec2378d234c |
| apps/admin/pages/index.tsx | 1-1887 | b7cbb2d96e664746 |
| tests/explicit-decision.mjs | 1-10 | f5a5ea8d89492641 |
| tests/accounting-ui.mjs | 1-341 | d7b4f2e836a06991 |
| tests/attribution-ui.mjs | 1-102 | 0840a41588222606 |
| tests/custody-ui.mjs | 1-90 | 964d6c1e170fcdb4 |
| tests/profit-ui.mjs | 1-704 | a5fb32e981cb159a |
| tests/routing-ui.mjs | 1-421 | 41f8a1b234237a46 |
| tests/service-ui.mjs | 1-917 | eb3d8b0ed3983f0f |
| tests/shift-control-ui.mjs | 1-106 | 17467bf313702fbd |
| apps/api/custody.ts | 1-266 | 59ecf655f59af28d |
| apps/api/shiftControl.ts | 1-234 | a143af0bbd30b14f |
| tests/shift-control.mjs | 1-405 | 6d87a7129ba598cd |
| packages/ui/shared.tsx | 1-215 | 33dd99b633afaea6 |

- 663 source files, 126592 lines with matching normalized hashes.
- Reviewed CollectionHistory through the reversal request, all of ReturnHistory and payouts.ts, Commission's payment and correction decisions, BankChanges and Costing reviews, ShiftControl and shiftControl.ts, custody deposit handling, migrations 051–052, reconciliation 1213–1217 and 1241–1245. Cross-checked the payout, physical return and shift procedures in both staff guides. Updated docs/administrator.md (normalized prefix fc8b5aead40f8996).
- Enter in evidence fields no longer submits the default review for commission payments, corrections, costing or collection actions. Collection reversal and return proof reviews ignore missing decisions. Cash custody already guarded its nested forms. Shift review now checks all investigators against the server's signing rules. The original proposer no longer sees approval controls, replacing a proposal clears old review evidence, and editing a payout reference or reason clears verification.
- 73702 finished with the earlier profitability timeout as its sole failing selection. In 88851 the new test looked for trade evidence during a commission correction because I attached the assertion to the wrong approval helper. Corrected both sites. The other 12 portal fixtures reconciled. Session 63545 passed all seven rebuilt browser selections with seven reconciliations, including the selected school response, routed invoice and displayed sales total. This independent runner used a temporary verified marker to start the fixture, not as proof of release readiness. 81266 has passed simulated previous-investigator restrictions, live independent sign-off, edited proof verification and distinct administrator rejection. Whitespace check clean.
- Added pre-posting validation for the accepted safe drops, total, location and conflicting deposits. Deposit correction requests and approvals also check the original independent review and precise Bank/Cash journal. Declining a bad request remains possible. Added a rollback-only fixture with missing members and a different original slip. Archive .local/deposit938-review.tar SHA-256 64179046297aa1e28ad2c86eef953fd73720100832f91988dca18199069ce275.
- Session 65925 passed eight shift-control tests including the conversion fixture and matching restored controls. Resume by checking custody recovery in 65925 (.local/deposit938-review-recovery.log) and routing and profit in 81266 (.local/signoff938-review-ui.log). When idle run the disk-backed staff outage followed by mixed load using the verified deposit snapshot. Continue manual review at apps/api/custody.ts from recountCash and the bank match reopening logic against historical and subsequent drawer counts. Production HOLD.

## Checkpoint 29 December 2026 at 06:29 UTC

Reviewed changed ranges in existing files and read the new shared SQL predicate throughout.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/family-report.ts | 1-386 | 9f3a622a186cc663 |
| apps/api/familyReturns.ts | 1-70 | 4ccf039513a6b8ce |
| apps/admin/FamilyJourney.tsx | 1-821 | 7682ad782409289c |
| packages/shiftEvidence.ts | 1-25 | 093684db6107dd1e |
| scripts/reconcile.mjs | 1-1358 | eff32129416e1041 |
| tests/family-report.mjs | 1-298 | e5b97575e245fe11 |
| tests/load.mjs | 1-202 | d6b1c8d6f5e36792 |

- 664 source files, 126678 lines with matching normalized hashes.
- Finished custody.ts from recountCash, traced bankChanges.ts through the REOPEN insertion and compared migration 052 with shiftControl.ts and both guides. The physical count remains locked after first sign-off. Reopening the accounting review must retain each prior signature. Traced family-report.ts drawer, refund and event queries, familyReturns.ts and FamilyJourney. The previous timeline displayed only the last signature, even on a reopened review. It now shows sign, reopen and sign again in sequence without review proof or notes. The shared predicate checks earlier signatures against the locked count and investigation history, detects invalid reopening sequences and applies to sale, payout and merchandise return shifts as well as reconciliation. Administrator manual f40241dddd493d50.
- Session 65925 completed 13 shift and custody tests with four reconciliations and two matched restores. 81266 passed the four rebuilt sign-off, service, routing and profit browser selections and their reconciliations. Session 88606 passed TypeScript, rebuilt admin, family report and both browser fixtures, eight shift-control tests, four reconciliations and one matched cold restore. The transaction-only report fixture checked a wrong count, reassigned investigator, two signatures and a reopening. The actual bank reversal and re-sign path ran in the shift-control suite.
- Disk-backed disconnected load tests used the deposit snapshot with two CPUs and 4 GiB limit, with no concurrent browser work during either timed wave. Staff outage 85645 passed with 179 distinct checkout jobs, 458 jobs drained and 21,854 ms maximum lag including downtime. At 100 staff, search, quote and checkout p95 were 278, 1,006 and 2,677 ms. Mixed 16952 at 100 staff plus 100 families had p95 of 217, 1,004 and 2,072 ms and 4,844 ms for the four-step guest journey. Peak sampled connections 18, peak memory 1,520 MiB, CPU 112% of one core, 995 jobs and maximum lag 1,206 ms. Both had zero reported request errors and identical reconciliation after database restart. No hosted latency target inferred. Logs .local/deposit938-review-solo.log and .local/deposit938-review-mixed-solo.log.
- Reviewed tests/load.mjs, scripts/v9-load.sh and guest admission in main.ts. Added per-step guest latency, distinct receipt checks and staff resource sampling. CPU sampling now ends before queue drain and final verification. Updated docs/V9_SCALING_GUIDE.md (ddef298081f4f9cf). Node syntax and tracked whitespace passed. Session 13563 running new mixed checks (.local/phases938-review-steps.log) from archive .local/phases938-review.tar SHA-256 0b24f049f395814a23c7fe8219330a00822f8dc9e755ac0f2b0535034acd20df. Its setup overlapped the end of the shift restore.
- Resume by checking 13563, then run the instrumented staff outage on disk separately. Follow the slower guest steps into apps/api/orders.ts. Read draft and guestBill through line 269, orderStatement.ts and printSale.ts 177–240. Next check refund-only pre-collection bills, partial releases and subsequent handovers against tests/guest-service.mjs and the printed totals. Verify any further edits with fresh local fixtures. Production HOLD.
- Followed printSale.ts 241 through EOF and guest-service.mjs 21–41, 363–387 and 407–461. The unissued full refund checks only the PDF header. Next verify the actual reference, amount and absence of an invoice in that fixture using localizedPDF.

## Checkpoint 29 December 2026 at 06:39 UTC

Revisited changed sections in the existing coverage set.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/orders.ts | 1-678 | e6d2bd01a4e7e8d7 |
| apps/api/printSale.ts | 1-265 | 96b8d3ae9502fbf5 |
| apps/api/orderStatement.ts | 1-42 | 09e81463bbb304fa |
| apps/api/telemetry.ts | 1-218 | a500d553dd01c645 |
| tests/admission.mjs | 1-145 | e9da4b82d832a996 |
| tests/guest-service.mjs | 1-2233 | 61060b6a77c87c58 |
| tests/unit.mjs | 1-739 | f1ba5378f223168c |

- 664 source files, 126775 lines with matching normalized hashes.
- 13563 passed the instrumented mixed run at 100 staff and 100 guests. Search, quote and checkout p95 were 316, 783 and 1,885 ms. Guest journey p95 was 4,568 ms, with session, draft, estimate and submit p95 of 4,157, 1,353, 1,319 and 1,198 ms respectively. 995 jobs drained, maximum lag 1,216 ms. Staff outage 32868 at 100 sessions measured 239, 527 and 1,738 ms. It confirmed 179 distinct queued invoices and 458 jobs drained with maximum lag 17,863 ms including deliberate downtime. No reported request failures. Both database restarts produced identical reconciliation. These are local observations.
- Followed the guest admission queue, telemetry and release in main.ts. Added a distinct guest_session histogram for the slowest measured request, keeping admission limits unchanged. Five admission and telemetry checks and local TypeScript passed. Updated scaling guide 7e3419db54b63e37.
- Followed orders.ts from guest bills through approval, reprice and handover to EOF, guestService.ts, statement arithmetic, invoice rendering, the customer print link and migrations 067, 073, 116 and 121. Replaced per-title product queries with a single ordered lock per school approval, amendment or handover. Sibling titles share the same price read. Refund-only slips now verify the original receipt and show total received, refunded and still due for collection. They omit the invoice until actual handover. Added inconsistent quantity and closed-state checks. Updated family guide d88b65efd65eb698.
- 86368 passed 36 tests. After adding stale sibling price and statement checks, 57809 passed 29 guest-service and eight pickup tests, three reconciliations and one matching restored ledger. Covered English, Hindi and Bengali refund slips, staged repayments and subsequent sibling handover. Local unit run needed APP_ENV=test and loopback access for its mock. All 25 then passed. Tracked whitespace clean.
- Resume by checking session 18923 (.local/session938-review-recovery.log, snapshot .local/session938-review.tar 716629e5b59303f229a96c7fb4ed2fbd26d4ab3f098659e39e48003fdb3892a5). Review tests/checkout-recovery.mjs from line 1 and match the live recorder at apps/api/telemetry.ts line 146 onward against guest and checkout probes. Check the guest session admission, authenticated read paths and disconnected-request behavior against the staff and family recovery instructions. Production HOLD.

## Checkpoint 29 December 2026 at 06:49 UTC

Revisited changed sections in the existing coverage set.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/admission.ts | 1-52 | 421d7524919e0cca |
| apps/api/main.ts | 1-639 | 9beefd0e09676de1 |
| apps/api/orders.ts | 1-684 | 923df58339431aaf |
| apps/api/guestAccess.ts | 1-127 | 2e7e99f0ddb6b3f7 |
| apps/customer/pages/index.tsx | 1-1269 | 2a769563fc27240e |
| apps/customer/pages/collection.tsx | 1-745 | f482ca8649abd168 |
| tests/collection-retry.mjs | 1-149 | b3a0e84d2060e26d |
| tests/service-ui.mjs | 1-919 | 44514512bf53be23 |
| tests/admission.mjs | 1-161 | d603b78ac0f8101e |
| tests/checkout-recovery.mjs | 1-397 | 83a0ead55c629d11 |
| tests/guest-service.mjs | 1-2240 | 7c0cc51ba2aaf441 |

- 664 source files, 126927 lines with matching normalized hashes.
- 18923 passed the previous checkout restart and recovery tests. Reviewed checkout-recovery.mjs through EOF, telemetry.ts from 146 to EOF, admission, API response headers, session creation, authenticated reads, replay and transaction cleanup. Reviewed guestAccess.ts, customer screen polling and recovery, the family and employee instructions and the assisted-access browser sequence.
- Disconnected guest session requests now vacate queue positions. If the API already knows the browser has gone before session creation commits, it rolls back the replacement and keeps the old family session. A lost response after commit is still possible. 28886 passed 31 unit/admission tests and the restart suite. The new disposable PostgreSQL fixture interrupts one queued and one blocked replacement while seven other guests succeed and verifies the original session and aggregate metrics. Payment commands retain existing retry rules.
- A recovery hold now checks the actual receipt and accepts uppercase UUID spelling. Approval rechecks payment. While held the family receives limited status, switcher labels omit class and language and earlier commands cannot replay private details. 84173 passed 29 guest tests, a matching restore, checkout recovery and three reconciliations. 20159 passed the service browser sequence and the older collection retry scenarios. Its final storage checks were still running. Tracked whitespace clean.
- Both family screens now clear stale details on access denial during polling while preserving the order reference. Family guide updated (925882d5a3d93838). Resume with 20159 (.local/hold938-review-ui.log) and 91456 (.local/expired938-review-ui.log) testing the new denial paths. Latest source archive .local/expired938-review.tar SHA-256 f301ffda626ae0fed680afba105e995937271285308b33ed71e230387351b856 predates the guide edit. Next inspect collection.tsx from line 119 and index.tsx from 200, checking saved reference recovery, blocked storage and shared-device logout across tabs. Verify that a disconnected initial recovery cannot consume the only valid secret before commit. Production HOLD.
- 20159 has now exited successfully, including storage-disabled browser checks and both reconciliations. Continue with 91456.

## Checkpoint 29 December 2026 at 06:59 UTC

Revisited changed sections in the existing coverage set.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/main.ts | 1-641 | ab0cde1960e85b7b |
| tests/checkout-recovery.mjs | 1-424 | 4c0e3e1b6045b5fd |
| apps/customer/pages/index.tsx | 1-1272 | 859d3348351714c7 |
| apps/customer/pages/collection.tsx | 1-766 | ea05c42a1240a3a7 |
| apps/customer/PrivateSlip.tsx | 1-98 | be8f6c35644e60a3 |
| tests/collection-retry.mjs | 1-189 | d5a687beec61cc84 |
| tests/storage-denied.mjs | 1-74 | 5e983b125c7b3996 |

- 664 source files, 127033 lines with matching normalized hashes.
- Reviewed saved-reference and shared-device flows across both pages, private slip, request helpers, checkout recovery and browser tests. 91456 passed the prior expiry checks. 41782 passed rebuilt service and collection suites with two reconciliations. Saved collection orders reopen independently of directory availability. Both screens recheck finished orders on reconnect, visibility and once per minute. Tests simulate directory failure and an expired session following terminal status.
- A known disconnect before commit now cancels guest recovery, family restoration, secret rotation and supervised recovery approval. 59268 passed 31 tests plus checkout restart, worker recovery and reconciliation. The interrupted-request fixture confirms the old session and original slip survive the first three operations. Supervised approval was tested normally, not in that interruption fixture. Lost responses after commit still need separate recovery.
- Both pages validate stored order IDs and the collection list deduplicates normalized IDs. Home clears inaccessible details following a failed mutation and denied refresh. 14894 passed collection retry, hold, access loss, normal, read-disabled, write-disabled and malformed storage checks including server sign-out and reconciliation. Tracked whitespace clean.
- Resume with 46328 running ops verify and a clean restore in disconnected Linux (.local/sessionstore938-review-full.log, source .local/sessionstore938-review.tar SHA-256 43e0bbe6a7ae201a97f699ed5712009809a7ab4cc08eee4d978a1dccc7632477). Compare scripts/family-control.mjs with apps/api/guestService.ts from line 1 and family-report.ts around 189. Check recipe metadata, revised prices and grouped lines against historical records before changing drift rules. Revisit tests/family-access.mjs lines 16–55 then continue from 56. Production HOLD.
- Follow-up through guestService.ts 102, bookshop.ts 75 and SQL 027 confirms child groups retain original recipe fields and the parent copies the first child's metadata. Versioned lists are immutable. Check unversioned history before enforcing language, academic year, section and recipeVersion equality. Revisit the shadow-order test and check both grouped and single records. 46328 still running.

## Checkpoint 29 December 2026 at 07:09 UTC

Reviewed the shared acceptance check and revisited the affected source and packaging paths.

| File | Lines | File hash |
| --- | --- | --- |
| packages/familyEvidence.ts | 1-18 | ada5a8822b28b1c8 |
| scripts/family-control.mjs | 1-82 | 24a5aeee0883aa46 |
| apps/api/family-report.ts | 1-375 | 57759d584b5d00fd |
| tests/family-access.mjs | 1-319 | d10c73fec704a786 |
| tests/family-report.mjs | 1-309 | 94ada3b814935b0e |
| Dockerfile | 1-74 | 06025b33bec20e58 |
| tests/warehouse-ui.mjs | 1-572 | 090df9ad5bf2edd3 |

- 665 source files, 127095 lines with matching normalized hashes.
- Cross-checked SQL 004 and 027, seeded and versioned lists, estimate, amendment, release and refund mutations, family-access through the final draft-cap test and the acceptance and sign-off fixtures. The shared SQL now compares saved acceptance with order identity, metadata, exclusions, revisions, groups and lines. It tolerates sorting and fulfilment counters. Both the administrator report and strict reconciliation flag missing acceptance on paid legacy rows for review without rewriting history. Reconciliation also checks each child's original list and the first child's parent fields. Updated docs/ops/family-bookshop.md (7824bc15f9efcdd6).
- 73884 and 17228 exited successfully in disposable Linux. Each passed eight family access tests, one bookshop test and reconciliation. 17228 also passed the report suite including rolled-back mismatches, sales, two pickups, refunds, returns and drawer evidence. No actual legacy data tested.
- 46328 stopped at warehouse-ui.mjs line 204 waiting eight seconds for publisher return approval while another fixture was running. Root cause unconfirmed. The test now asserts the decision response separately and allows 20 seconds for the multi-request stock refresh. Restore did not run in that attempt.
- The report Docker stage omitted shiftEvidence.ts and also needed the new familyEvidence.ts. Added both and an offline entry-point import check. Reviewed maintenance, health checks, Compose service settings and dependency imports. Local simulation 31612 mistakenly interpreted file COPY destinations as directories. Corrected the simulation. 83008 passed the import check with the report file set and cached modules. This is separate from a production image build. Tracked whitespace clean.
- Resume with 83008 (.local/packaged938-review-retry.log, verify then restore, archive SHA-256 32a155a1244fea1caca4043db19499408659367b417fb5850053db37760546c4). Watch the publisher decision, family checks and restore. Next cross-check report packaging against other deployment and release scripts. Revisit scripts/check-locks.mjs from line 119 against nested overrides, tests and production-only installs. Production HOLD.
- Node 24 validated 340 root and 610 mobile dependency pins. All eight local dependency-lock tests passed. Continue with tests/dependency-locks.mjs from line 1, scripts/check-archive.mjs and scripts/local-artifacts.mjs. These are automated dependency results only.

## Checkpoint 29 December 2026 at 07:19 UTC

Revisited packaging and dependency checks, then the affected stock desk and counter test sections.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-locks.mjs | 1-250 | 6ea67a928f40f943 |
| scripts/local-artifacts.mjs | 1-183 | 821e4693348a4d03 |
| scripts/manifest.mjs | 1-101 | 7ca635f401562ab4 |
| scripts/build.sh | 1-53 | b5c0312c339dfc38 |
| scripts/check-archive.mjs | 1-118 | 14c201ea7417bb44 |
| scripts/package-web.sh | 1-28 | c12e046a5f9c62fc |
| tests/dependency-locks.mjs | 1-396 | a7e1505c25b3e810 |
| apps/admin/StockDesk.tsx | 1-761 | 570a3cdb51a700a6 |
| tests/counter-ui.mjs | 1-124 | 7f838a6fc2a778ab |

- 665 source files, 127316 lines with matching normalized hashes.
- Cross-checked both lockfiles, dependency tests, local inventory checks, archive validation, the build and manifest, and the CI verification and load paths. Scoped pins now follow every installed ExcelJS consumer, including nested copies. A shared distribution URL cannot have inconsistent integrity pins. The fixture originally also invalidated the package URL and now isolates the override. All ten local dependency and receipt tests passed.
- Builds record the source revision once, recheck clean source and bind the four archive hashes to the local manifest. The server archive must include both evidence modules. Web packaging rejects links and special entries outside the cache. README.md (616ddd832cb77b1e) updated. Tracked whitespace clean. No signed release or complete clean Git image build attempted.
- 30270 passed eleven tests with synthetic Android archive coverage, root installed and mobile lock-only npm inventories, Linux server packaging with both embedded fonts, both rebuilt web packages, rejection of inserted links and exact public artwork. Source .local/archives938-review.tar SHA-256 51824fb6f0d140362b0945c4387f94feee81172775f0147bd4738ce66bff409d predates the stock desk update.
- 83008 passed the warehouse claim decision and follow-up flows but timed out opening counter discount rules while packaging ran concurrently. No restore in this run. The desk previously chained up to eight reads. It now loads independent panels in pairs, cancels remaining work on error and keeps actions blocked until all permitted panels load. A new counter test interrupts sample loading and requires a successful refresh. The timeout cause remains unconfirmed.
- Resume 31202 (.local/stockdesk938-review-full.log, source SHA-256 ca91192f459c773a42f55b2e3f4a07625627d9d46ca17e28ec6554396f1c7b48 before README edit), running full verification and then restore. Avoid parallel heavy jobs. Follow the stock desk refresh and counter rules. Continue .github/workflows/release.yml from line 1, especially 82 onward against scripts/build.sh, image IDs and local release receipts, then lightsail.yml. Production HOLD.

## Checkpoint 29 December 2026 at 07:29 UTC

Reviewed new image receipt checks and revisited changed release, approval and test paths.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/image-receipts.mjs | 1-77 | 8dbfdc7023bd14c9 |
| tests/image-receipts.sh | 1-76 | dd953edaa4997547 |
| scripts/build.sh | 1-59 | 7f900f9c94003402 |
| .github/workflows/release.yml | 1-147 | f7e80d9dda803ea3 |
| .github/workflows/checks.yml | 1-262 | 1223a624c60e99ba |
| tests/dependency-locks.mjs | 1-449 | 9cad91636543ddee |
| scripts/lightsail.mjs | 1-126 | 1b394ff6a3dcb656 |
| scripts/release.mjs | 1-936 | a2a5a4d179e0a25a |
| scripts/release.test.mjs | 1-562 | 7e92f719f2fe03bc |
| scripts/health-signals.mjs | 1-30 | e910bb8e058cc413 |
| tests/admission.mjs | 1-165 | ccb6eee419498685 |

- 667 source files, 127639 lines with matching normalized hashes.
- 31202 exited successfully. The independent restart of the full run passed 200 Node tests, browser journeys including the warehouse decision and interrupted supplementary stock panel, the 100-session worker outage and both reconciliations. Restored the stopped disposable database on port 55433 in 2764 ms with identical totals. The synthetic dataset includes open work and nine unsigned shifts. This is a recovery test, not approval for accounting close. The snapshot predates this checkpoint's workflow and monitoring edits.
- Cross-checked release.yml, lightsail.yml, build.sh and protected release checks. The build now captures Docker image IDs by service and revision. The workflow pins the receipt digest across steps, scans by ID and verifies the tagged and registry references against that ID before signing. The disconnected simulation in 81298 passed all six fake publications and refused a replaced registry reference and a changed image list. Added the simulation to checks.yml. The actual registry and signer were never contacted. Updated docs/ops/cloud-release.md (ef57b3bdce6c277c).
- Lightsail rechecks the original target, Compose file, Caddyfile, manifest and applicable key and approval after long-running operations. ECS also checks target and manifest bytes again at critical transitions. 81 tests passed in .local/review0728-release.log including target changes during a simulated freeze. The monitor now rejects malformed duplicate gauges and accepts CRLF. Six admission and telemetry tests passed.
- Resume with scripts/check-ingress.mjs from line 39, scripts/v9-monitor.sh and scripts/v9-backup-watch.sh against the operational guides and Caddy routes. Review diagnostics when more than one health signal is present, failed notifications and stale recovery files. No current background checks. Registry digest resolution on the actual runner, signatures, external notifications and hosted acceptance remain unverified. Production HOLD.
- Final checks for this pass parsed all three workflow YAML files and syntax-checked fourteen Bash run blocks. Git whitespace checks passed.

## Checkpoint 29 December 2026 at 07:39 UTC

Revisited cross-host checks, recovery scripts and document archive handling.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/check-ingress.mjs | 1-80 | eaa2f1873812996f |
| tests/ingress.mjs | 1-93 | 702fdc4b1353b28b |
| scripts/v9-backup-watch.sh | 1-57 | 0f8a99c928153f7d |
| scripts/v9-backup.sh | 1-20 | 9383f754342d15b0 |
| scripts/v9-restore.sh | 1-40 | 581eb61ec98a66f9 |
| tests/backup-check.sh | 1-99 | c5f03401360c531a |
| tests/archive-restore.sh | 1-99 | 265e0dfc1b769015 |
| scripts/document-check.mjs | 1-112 | 6d60b5b5d3dd78ac |
| tests/document-check.mjs | 1-64 | ca7a9fa0334b39ca |
| tests/unpack-documents.py | 1-44 | 97db8b2050a37a0a |

- 667 source files, 127725 lines with matching normalized hashes.
- Checked ingress against Caddy, ECS listener rules, Host checks in main.ts and the health monitor. Caddy probes now require the API to reject both wrong hosts with 403 HOST. ECS retains 404 at its listener. Invalid API media types and cookies on denied probes fail. 23 tests passed. 46116 used the wrong local path for fixture certificates. 31834 restored the expected /app/.local mount and passed the disconnected TLS, staff and guest probes, certificate notices and hosted authentication fixture. No external host was contacted.
- Backup monitoring now signals invalid roots and failed timestamp updates. It bounds marker size and reads the clock after the marker. Empty transfers fail. Offline shell simulations passed including concurrent locks, stale and future markers, failed replacement, multiple health signals, unknown codes and undelivered alerts. Reviewed deployment and recovery guides (b640b2b8de36219b and 0650ad521692ffff). Tracked whitespace clean.
- 66962 (.local/archiveproof938-review-live.log) recovered eight receipts at the named point and three at the earlier snapshot. Real local age and PostgreSQL 17.10 with mock storage rejected the wrong key and valid encryption of unrelated bytes before creating the database. The operator restore reported matching controls in 5623 ms and refused overwrite. Collect the final exit status after cleanup.
- Reviewed document-check, document-archive and unpack-documents. A literal backslash in a Linux source filename now fails before sealing because the extractor refuses it. Resume 77713 (.local/documentproof938-review-routing.log, source SHA-256 c507f26cb744b9f017c337767e4f62b6fc6e02628b8f53e05e149e885893a54b) checking the paired encrypted document and routing database restore. Next inspect scripts/test-fulfilment-recovery.sh from 20, tests/document-archive.sh from 1, the route controls, recovery manifest and reporting permissions. Production HOLD.

## Checkpoint 29 December 2026 at 07:49 UTC

Revisited recovery, report packaging and closing controls. Updated hashes reflect edits to previously reviewed files.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/live-drill.sh | 1-81 | b4132805ccb2f6b3 |
| tests/archive-restore.sh | 1-107 | cad78c1ed3b8e4c4 |
| Dockerfile | 1-74 | 4e811367e8979557 |
| scripts/hosted-auth-test.sh | 1-175 | c918aa113fad63ea |
| scripts/v9-backup.sh | 1-23 | 5c67d5ae11c734c9 |
| tests/backup-check.sh | 1-102 | e13abea537ac2de6 |
| scripts/reconcile.mjs | 1-1368 | 568f95786ce9ca39 |
| tests/live-drill.mjs | 1-180 | a7378450017b2549 |
| scripts/cutover.mjs | 1-220 | 277cbaf3eb4a714e |
| tests/cutover.mjs | 1-310 | 0814c912f2081ad6 |

- 667 source files, 127780 lines with matching normalized hashes.
- Finished scripts/test-fulfilment-recovery.sh through EOF, tests/document-archive.sh, tests/archive-restore.sh, scripts/recovery-controls.mjs, tests/recovery-controls.mjs and the live drill. Rechecked the report role against database/target.mjs and the recovery guide (5f6997a95e056cf2). 77713 exited 0 including paired route evidence, wrong manifest rejection, publisher corrections, suspended authority, selective reversal and ledger controls. 66962 failed during shutdown after its restore checks passed. Increased shutdown allowance and made cleanup try every cluster. Rerun 46786 passed with private memory-backed storage, which does not reproduce slow disk conditions.
- Included document-check in the report stage. 63445 passed disconnected report COPY and import simulation, hosted role checks, TLS ingress, staff and guest builds and authentication. Empty evidence produced a failed summary for report. App access produced no summary. No actual hosted image or service tested.
- 11033 and 12140 passed local PostgreSQL and age tests with mock object storage. A working socket service without TLS was refused at preflight. Verified TCP TLS transfer, readback, wrong identity, unrelated payload and occupied database rejection. The live drill now compares the exact exported dump snapshot across five newer sales and concurrent worker activity. 12140 restored three earlier receipts, eight at named replay, checked ordering and sequences, detected changed operators despite unchanged totals and completed the encrypted operator restore in 3343 ms. Nine local invalid snapshot contexts rejected before connection. Production still requires a write freeze.
- Cross-checked scripts/cutover.mjs against database/114.sql and 063.sql lines 1–39. A completed handover with rejections now requires a received replacement, allowing repeated rejections on one chain. Windows ran 71 passes with one Linux filename test skipped. Tracked whitespace clean.
- Linux 81691 (.local/closeproof938-review-seal.log, source SHA-256 920639B9428550764EE9F8FFD6C06F8A598D51DF1D421DF1A12A8F9D16AEA5EE) passed all 72 tests and report import simulation. Resume by collecting the remaining upgrade and seal-close results. Read tests/seal-close.mjs from 19, then tests/delivery-returns.mjs, database/063.sql from 40, release and close gates for incomplete replacement chains. Production HOLD.

## Checkpoint 29 December 2026 at 07:59 UTC

Rechecked rejection evidence, delivery reports and supplier credit journals across previously reviewed sources. Updated hashes follow.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/reconcile.mjs | 1-1403 | 4b27881808b9d460 |
| tests/cutover-db.mjs | 1-354 | eacf54ad587ece39 |
| apps/api/deliveryRegister.ts | 1-170 | a2d145892b52cf0e |
| apps/api/fulfilment.ts | 1-114 | 49374606301c543d |
| apps/api/deliveries.ts | 1-249 | 2e4999b5c04cc0d2 |
| tests/delivery-returns.mjs | 1-816 | d3a2e99b6ef760f5 |

- 667 source files, 127879 lines with matching normalized hashes.
- 81691 exited 0 including the upgrade and 100-seal rehearsal with final reconciliation. Read tests/seal-close.mjs from 19 and database/063.sql from 40 through EOF. Revisited tests/delivery-returns.mjs, apps/api/sealed.ts, fulfilment, delivery register, deliveries and workflow.ts 127–166 against physical_control and the relevant delivery exception controls.
- The return check now distinguishes original receiver observations from the later warehouse recount. It rejects missing titles, duplicate counts, overcounts, false shortages, unrelated observations and same-grade, wrong-year or wrong-type substitutions. 57190 caught an editing error in the SQL template. Corrected it before rerunning. 94849 passed PostgreSQL cutover tests including six inconsistent histories and a valid reordered shortage, then upgrade and two delivery tests. Browser case intentionally skipped there.
- Aligned displayed seal confirmation and workbook totals with physical_control by requiring matching staff identities. Temporary table tests independently change each actor, leaving immutable originals untouched. Full regression and restore 43067 in progress (.local/sealactor938-review-all.log, source SHA-256 4BDDD8EB698D03D3D2422D8CE34238BA3BB607B2F975949BCEDC456492158F0B). Check both actor and Chromium tests before accepting. This archive predates the variance change.
- Compared database/065.sql and credited_goods in 053.sql with inspection.ts and the journal checks. Inspection drift now compares both directions of the full credit posting set, including differences above and below inventory cost. Added balanced unsupported entries and missing-source fixtures. 74992 caught a duplicate local test variable, corrected before restart. Guides updated in docs/ops (purchasing-and-counts f291ec47fd60a9d3 and cutover-9.38 e0499dad1b16a274). Tracked whitespace clean.
- Resume 36506 (.local/creditjournal938-review-cases.log, source SHA-256 360D5A6EF392645CFEEFFCB7F5379EBDA7BBC29588A81FACD77EE53090B7E2CB) for the latest cutover and procurement checks, plus 43067 above. Read apps/api/publisher.ts from line 16, check replacement reviews, resends and references against scripts/reconcile.mjs and supplier histories. Production HOLD. No deployment or remote validation.

## Checkpoint 29 December 2026 at 08:09 UTC

Revisited replacement custody and statement history. Changed hashes for previously reviewed files follow.

| File | Lines | File hash |
| --- | --- | --- |
| scripts/reconcile.mjs | 1-1438 | a36f54204fdf8f3c |
| tests/cutover-db.mjs | 1-389 | 2e39f9b8a9c3027b |
| apps/api/partyStatement.ts | 1-224 | 40949da07ce3a3f4 |
| tests/settlement.mjs | 1-333 | ae80325ce4c9056c |
| apps/admin/PartyStatement.tsx | 1-176 | 458f99a756ba22bf |
| apps/admin/statementLabels.ts | 1-202 | 2c706aa8c7913566 |
| tests/finance-ui.mjs | 1-354 | 3b41d0b21149c961 |

- 667 source files, 127989 lines with matching normalized hashes.
- Collected 36506 (cutover fixtures and 13 procurement/upgrade tests passed) and 43067 (202 passes, including wrong seal actors and mobile-width replacement checks, 100 concurrent checkout sessions at p95 608 ms with zero errors, 212 receipts, identical physical restore in 2132 ms). This was the pre-variance source. Synthetic open work remains distinct from a cleared production cutoff.
- Rechecked apps/api/publisher.ts, inspection status and supplier statement logic. Reject impossible parcel order, overlapping reviews, reused publisher receipt references and wrong publisher. 73652 passed cutover negatives and eight settlement/upgrade tests. Supplier histories now include dispatch, refused copies, replacement receipts, reviews and resends without additional postings. Updated the printed mapping cutoff in English, Hindi and Bengali. Admin type check passed.
- 60617 passed the latest cutoff fixtures, both translated labels, 17 controls tests and isolated restore of approved and rejected statements. Added checks for saved journal uniqueness, amount, period, running balances and gross totals. Updated purchasing-and-counts (35e68d2d25dc4b92) and party-statements (4ef8c8ad232c8aa4). Tracked whitespace clean.
- Resume 7784 (.local/parcelhistory938-review-all.log, prior to statement checks, supplier history test passed) and 48544 (.local/statementbrowser938-review-all.log, latest code SHA-256 C3522276CEABC89454467FDD773380EE1EBD1AE560C91943E15AA23DD323BC10) for full verification, recovery and finance browser checks. Continue tests/finance-ui.mjs from 221 against printed statements and customer transaction history. Finish within ten minutes of 08:29 UTC and stop scheduler. Production HOLD.

## Checkpoint 29 December 2026 at 08:19 UTC

Reviewed physical return eligibility and finance workflows against the guides and prior source ranges.

| File | Lines | File hash |
| --- | --- | --- |
| apps/api/customerActions.ts | 1-458 | ed8ee9373ffe7a05 |
| tests/routing.mjs | 1-1019 | 8b991d939c28960d |

- 667 source files, 128005 lines with matching normalized hashes.
- Completed tests/finance-ui.mjs from 221 to EOF and rechecked the physical return, refund, exchange and reversal paths in customerActions.ts against settlements, routing, approval screens, database/051.sql and 059.sql. The customer action list now withholds invoices with an open dispute or pending physical return and restores only the eligible balance after resolution. Added routing tests for both conditions and a second dispute after a partial return. Updated administrator (be292d57c9faeb2e) and accounting (2db5e4436f4bee47) guides. Employee guide unchanged (1240ba22a0d4f439).
- 7784 and 48544 both exited successfully with 202 test passes each and matching isolated restores. The second run (.local/statementbrowser938-review-all.log) included the latest statement checks, multilingual printable exports, supplier parcel histories and independent cutoff checks. Its worker outage exercise recorded zero errors at 100 staff sessions, checkout p95 725 ms. The stopped copy restored in 2667 ms with 212 receipts. Nine unsigned synthetic shifts and open operations remain in that fixture. A successful rehearsal is not cutover approval.
- After the final eligibility change, 88892 passed all 20 routing tests and restored the document references and reconciliation controls. 41959 rebuilt both web apps, passed the finance browser workflows including translated statements, the ₹90 to ₹110 exchange and interrupted UPI import, and checked zero statement and exchange drift. 46947 passed all 89 Linux release, dependency, document, guide and cutoff checks including the socket test skipped on Windows. Generated contract and lock checks passed. These runs used source SHA-256 108D2D0C4E6721594622ADE44CAA337449C180646A8F69F4F2D928C8B89DC892 before the last documentation edits. The full suite and the earlier two-hour synthetic trial were not repeated for the final eligibility change.
- Final inventory check against the 991 release workspace paths found all 667 reviewed source, configuration and test paths and no changed normalized hashes or line counts. Totals are cumulative across review windows. The remaining 324 paths cover documentation, historical evidence, generated API description, dependency locks, checksums and binary assets. Their separate inspection, parsing or build checks do not add to the manual source total. All 18 relative file links in the five rechecked guides resolved.
- No local test sessions remain. Preserve original archive hashes, prior approvals and review records. Production HOLD remains for hosted deployment and recovery, actual provider and notification checks, independent audit storage, signed business records and physical device acceptance. Next review should compare any subsequent edits against the latest hashes and rerun full verification on the release candidate before accepting new evidence. No remote service, physical Android, deployment, commit or push in this review window.

## Follow-up on the 324 remaining paths

See the [artifact inventory](audit-v938-artifacts.md) for the original hashes, automated checks and regression scope. Updated contract, register and guide checks in the existing handoff suite.

| Path | Lines | SHA-256 prefix |
| --- | --- | --- |
| tests/handoff.mjs | 1-245 | 452edfccfb3cfa4e |
