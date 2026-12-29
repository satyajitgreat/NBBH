# V9.38.0 review of the remaining 324 files

## Scope and limits

This inventory completes file accounting for the 991 paths present at the start of the review. The [source review log](audit-v938-coverage.md) already covered 667 paths. The 324 below include 320 text files with 206,720 lines plus four binaries. The line ranges show automated coverage. Manual inspection was selective. No claim is made that every line was read manually or every historical result independently reproduced.

The SHA-256 values below identify the original file bytes, before the review edits. The source archive was 8074B0B018C400B6004A9ACE78DC4A4CC1A944E88B0176BE107627D3B27FF01A from the local workspace based on 34cc1e4, including pending changes. This new report is outside that baseline.

## Results

- Strict UTF-8 and line checks covered the text inventory. The historical failure at line 4 of evidence/v9-docker.txt precedes a successful retry in the same log. Both records are retained.
- The original 67 Markdown files had 687 local file links including 95 heading references. All resolved. The external acceptance title incorrectly identified migration 069. It now identifies migration 126. The V8 gate review now labels its historical verification clearly.
- The generated contract spans 156,375 lines. All 374 operations on 352 paths agree with the two registers. There were 343 staff, 20 family and 11 public operations. The handoff tests now check unique JSON keys, operation IDs, template parameters, component references, declared security schemes, register headers and guide links. Register references identify test files. They do not establish independent browser coverage for every operation.
- Twelve JSON files were parsed with duplicate-key checking. The two dependency locks were also checked locally. The example bank statement contains a bank receipt, a UPI receipt and its matching outward reversal.
- All 809 historic digest entries matched their original inputs. SHA256SUMS covers 163 blobs from fc627b2 in history.bundle and nine local files. V9-SHA256SUMS covers 636 blobs from cadeac6. The archived CI checksum matches the workflow at 452d37b. None certifies the current build.
- The workbook passed ZIP and XML checks and contained ten sheets with no formulas. The image decoded at 1120 × 747. Both fonts loaded and were checked with sample text. Physical printing remains unverified.

## Local regression

On the original archive, the network-isolated Linux run of ops verify, ops restore-drill and the finance work orders exited successfully. The Node suites reported 202 passes. Browser checks included customer statements, exchanges and UPI reconciliation. At 100 staff sessions during the worker outage, search, quote and checkout recorded zero errors and p95 times of 210, 443 and 675 ms respectively. The stopped synthetic cluster restored in 2,476 ms with identical controls and 212 receipts. Nine shifts were unsigned. No concurrent writes were attempted during this restore.

Production remains on [HOLD](V9_PRODUCTION_READINESS.md). This local exercise cannot establish hosted recovery, external payment or messaging acceptance, business sign-off or physical device performance.

## Original inventory

| Path | Lines or bytes | Method | SHA-256 |
| --- | --- | --- | --- |
| apps/customer/public/books.webp | 336874 bytes | Image decode | 8bb5cab1d4981d51162cd21cb6f71e97a61edb898d3a8a83c56e8ba34780d627 |
| apps/mobile/package-lock.json | 1-7688 | JSON and dependency graph | b2496b61c3d80783b73d31a5239ab4ed223805d49e1592ab8259fada4962dd82 |
| docs/administrator.md | 1-437 | Text and link scan | be292d57c9faeb2ebf05b8c43cab7400634060442d9a13f4e6a3e9f3c232bc61 |
| docs/audit-e0ffff0-followup.md | 1-34 | Text and link scan | e218b664866ad75012f1c1a0f3f453f5a15d29af930c62107d7a88dcdf23ec00 |
| docs/audit-v938-access.md | 1-21 | Text and link scan | f516ab60d1717501e12d58ec31f6f60e5e95de511c47f739826e538ac9bc45b7 |
| docs/audit-v938-accounting.md | 1-26 | Text and link scan | 6a2952206f1ac36a51b8aaca39c45ff37ff84226670f88488ee99186207e3a8a |
| docs/audit-v938-coverage.md | 1-2166 | Text and link scan | 9ab1539acd5f83ab2d0ca93bcd42ed8fb9dcba96ca7fce12f35691a4915390d4 |
| docs/audit-v938-customer-credit.md | 1-31 | Text and link scan | fd9bced0ea57326fb1178564f71a12c1b74a5d085bf7611e8494a1e32097ed92 |
| docs/audit-v938-finance.md | 1-20 | Text and link scan | 321e45fcf88f4ed17f4f487787ea2d57620df45df685291d3b07a4507958af36 |
| docs/audit-v938-quotations.md | 1-21 | Text and link scan | ba519725310565a5b0e63df80908a18cfc7b8c40fd3e534d746ace4fca996d1f |
| docs/audit-v938-returns.md | 1-18 | Text and link scan | 51817fa4a1dc5ff73eb298c76987cceb30800bf95ddf1036679e4126848e83ac |
| docs/audit-v938-staff-migrations.md | 1-24 | Text and link scan | 28003d8f7693a08105465ae043aa9f8908bf08fc362d6aba0649ffab225abedd |
| docs/audit-v938-supplier.md | 1-20 | Text and link scan | 0e2e23579f62d147cc193435aebbbff5332c5073f3575b78507ffbbcedf4d989 |
| docs/backend/design.md | 1-76 | Text and link scan | e40e3584d387cdd6f50c5c58f6814908ac7a64b8b191d8554605938501108e33 |
| docs/backend/handoff.md | 1-353 | Text and link scan | 2492fd04f87935c030e9574e7f5e1eb37192c520a4f0f07d7e0f65936c774465 |
| docs/backend/operations.csv | 1-375 | Operation register | de67c830d8b37f3d20c3e07f805f7de96e5381aaf70c64227790549468620d0e |
| docs/backend/progress.md | 1-178 | Text and link scan | f2c0260988b2f8104fba2287e9af2f35202a2ce2391986da4f0c40cde7b02cf4 |
| docs/employee-guide.md | 1-180 | Text and link scan | 1240ba22a0d4f4394ff00522d20ff599add0bb5c350800dbff9125a757094f22 |
| docs/family-guide.md | 1-35 | Text and link scan | 925882d5a3d938384effc204990e9c907988c5caa75bcbfb88751a6618621226 |
| docs/frontend/browser-results.txt | 1-4 | Text and failure scan | 600070d50bb53460d9250051a0d33c6181eb45580099fa79ce001ada4a05a871 |
| docs/frontend/contract-requests.md | 1-17 | Text and link scan | 0c4261e1d4cc905a2d1e012119f50140970cc183436b47a21c3d33002b143e2b |
| docs/frontend/progress.md | 1-216 | Text and link scan | 9033dfba5b578f5d95bd3468b69896f10a8d423a5c99aa24587479c124ac303a |
| docs/frontend/screens.csv | 1-375 | Operation register | f132e797cd32f47fec6f57d7a55a4a27a0b62d55fa94a0f9759b1f7c61b81a5b |
| docs/ops/accounting.md | 1-153 | Text and link scan | 2db5e4436f4bee470c13465b362fa9d7913206fc6b29441e6bcc7055c15cf8ea |
| docs/ops/architecture.md | 1-37 | Text and link scan | 2fdf7655b75d3ed8b29bdce4bcd2aeebc04f9f6af79d160ff583d5fae1823702 |
| docs/ops/archive-comparison.md | 1-38 | Text and link scan | 5e4f988f42dc115d1b056ce1512dfd82f3b89505ef8362da87f90da324a0ad33 |
| docs/ops/booklists-and-packing.md | 1-72 | Text and link scan | dd1321a92dcf02c7dc3c61faf9bbf3897bae09408a3adee2bc87f319b971028c |
| docs/ops/carton-sorting.md | 1-66 | Text and link scan | 57689c2ab6f852c8737e2e0ae42ff579240dc0c057df299aa344faee6cb59583 |
| docs/ops/cloud-release.md | 1-46 | Text and link scan | ef57b3bdce6c277c090b938cc08d04f33bc5687c02f105093dbaa7f128c3f412 |
| docs/ops/controls-9.36.md | 1-59 | Text and link scan | b9a45e0950b7ee4b6c193ae65790ed84494dfd43f66d5f73e2eddeb5c08bc959 |
| docs/ops/cutover-9.38.md | 1-79 | Text and link scan | e0499dad1b16a2744ea943fb39876203dc33e0141be9eb23f02f7e7fb67939e0 |
| docs/ops/evidence-review.md | 1-27 | Text and link scan | 652e93cb2381fb6879a8d6d0ee8c7592bc5ced7e47d125b3029297e6b8990932 |
| docs/ops/evidence/release.txt | 1-49 | Text and failure scan | 53ae66a9db7a7683ac227c07c0e1a94ee1c8fce9a99fe1192d255f9566b59cbf |
| docs/ops/external-validation.md | 1-68 | Text and link scan | 4e250c97f4763a3a5547473fdf30d51bab132a1ed29e0dce030eab395fd27813 |
| docs/ops/family-bookshop.md | 1-79 | Text and link scan | 7824bc15f9efcdd6892f67934a7a687cb020d65dc3b877cfa6849d8ec7d34e60 |
| docs/ops/gce.md | 1-68 | Text and link scan | 78c033d6b488940954766880ecc1500208de1f6865c3518179681132a8ad2bb9 |
| docs/ops/incidents.md | 1-30 | Text and link scan | e29ce8308d4252577cfe72a7c588f9821a8d11436a533a23ce04ecf318dff900 |
| docs/ops/invoice-review.md | 1-40 | Text and link scan | bfc2c11898823c1e983fe3abde743425e3bff9f387ed3ae3b5e59a5263840a9b |
| docs/ops/live-workflow.md | 1-39 | Text and link scan | 9017da039f6ccec3b94d68d7d385d4433b35506b60e8a436c7d741f7dd07e483 |
| docs/ops/nbbh-shop.md | 1-130 | Text and link scan | bde102b46b948904434559f13caedfb9be8845d189dc093d49d255ef6fa1213b |
| docs/ops/party-statements.md | 1-36 | Text and link scan | 4ef8c8ad232c8aa4579e2cb163ef36e0000f630eb0389c333449cd93f6996d94 |
| docs/ops/printing.md | 1-27 | Text and link scan | 678f5d584379f21c691676009713ef5c82bdcbad635e66c237e02655a42efb7c |
| docs/ops/private-guide.md | 1-19 | Text and link scan | 756bb247fd7b8aae95afb458fed456f02c228483a927e6ef6115d4376a9a9415 |
| docs/ops/purchasing-and-counts.md | 1-115 | Text and link scan | 35e68d2d25dc4b92b9c4e8255c227d6ed3e69d43a52e4412e75758be1532cfed |
| docs/ops/quotation.md | 1-32 | Text and link scan | 9e473d23bcb1adaa20cfaca72d6a2e80dc663e0ce346e9c7d9b518dfa83ef019 |
| docs/ops/reconciliation-9.35.md | 1-29 | Text and link scan | e7f1abafba63725bd89bc7ea72ba7cf188b639afccdaf5080ad8e95855c3eff9 |
| docs/ops/recovery-and-access.md | 1-38 | Text and link scan | c4aac63136a9539626cccfd26bebf43e132be5c6c10c5a1959d0d15a99162492 |
| docs/ops/release-status.md | 1-17 | Text and link scan | a3ba7437b3491d8dc844db48e53eb2188d73fc3a4df41e0071744ae609be753e |
| docs/ops/school-fulfilment.md | 1-56 | Text and link scan | ee0255bdcae1dc3336748b6d132ad8b16ed6527ef537cdadb4837a9535cac95b |
| docs/ops/service-9.37.md | 1-129 | Text and link scan | 9cb98e1186cb25f384a1691e4177eada0d0393263c9ef33136d9fec98a1cf55b |
| docs/ops/staging-and-android-tests.md | 1-32 | Text and link scan | 8d59a27cd8d4c979843f55d5788f2d3ba2064dd965b13ad8e691948ab30d83da |
| docs/ops/statement-example.csv | 1-4 | Statement example | 33130d765de85def723c7c216b1912af355e2c42a26a9107ff426adec32349ad |
| docs/V9_ARCHITECTURE.md | 1-9 | Text and link scan | 7b32806ad72d0859b188f8f581ee076a9c6d6725e1c9e6477ddddd13e47fabc9 |
| docs/V9_COST_ESTIMATE.md | 1-25 | Text and link scan | ed4f9f67ad92f4b017fe5a1d050b8149856f2fcb90480f2384e74da9d99c7b70 |
| docs/V9_DEEP_GAP_AUDIT_124.md | 1-70 | Text and link scan | 96a3aee5a7f7716da9581a5bad7a005b0ecade31d04ba2e2e7187d88aa0abfe7 |
| docs/V9_DEPLOYMENT_GUIDE.md | 1-24 | Text and link scan | b640b2b8de36219b4b4355a365282c9ff503f32d0c7c1f42c13e370bca8a4ebb |
| docs/V9_DISASTER_RECOVERY.md | 1-54 | Text and link scan | 5f6997a95e056cf2566c03d94ce43a946981288f15631d4b5963560c3c2ee910 |
| docs/V9_INFRASTRUCTURE_AUDIT.md | 1-14 | Text and link scan | 390ce3c1155057e4ee2adf583f47ec23bf889c65916e8472a87e3122b634e4cb |
| docs/V9_PERFORMANCE_REPORT.md | 1-258 | Text and link scan | 5d8fa656f6dd7be4cfd1392ec7bf63448d20b35fc6fad799002033392b6d587c |
| docs/V9_POST_MERGE_GAPS.md | 1-53 | Text and link scan | 230aec318e3f78432f991ab1fec21218bbf84f44fbb5d1c6e4022b25c0deb05b |
| docs/V9_PRODUCTION_READINESS.md | 1-21 | Text and link scan | 0f00f0b69ce15b9a267d0ac319c3d0a7a43def39d6fa42bb756721d4a8f218ed |
| docs/V9_SCALING_GUIDE.md | 1-13 | Text and link scan | 7e3419db54b63e37829ca3760fbd441438f9536b398d84cbb3c969be6e99526b |
| docs/V9_SECURITY_REVIEW.md | 1-23 | Text and link scan | 36ff2f0f0d4c665ba388f62f779422a8b87b0f4a3c07aed6fb09d86364e3a04e |
| evidence/build-811.txt | 1-66 | Text and failure scan | c8efeb77b0fbde2baa78085e2b24a05c3c32504926deb9110cb039728e88c5f9 |
| evidence/build-812.txt | 1-66 | Text and failure scan | 5556e3077674e307a810424ac377b25eeea3a50fc4f1989e6a985fbc1d6a8e85 |
| evidence/build-813.txt | 1-65 | Text and failure scan | fd48800283e5f8388f3f557bc9506ddfba63e2ce85931869fffe244437dfa2e6 |
| evidence/build-814.txt | 1-64 | Text and failure scan | 9e162d1df78098c5ea5ae83a6ebcc8e440560fae3d021c7567c396cb8cd79b9d |
| evidence/build-815.txt | 1-67 | Text and failure scan | 71528f3cfa62c4fa40a08353cec5e4523049db8267d48e7a05c6cc3166fb820a |
| evidence/build-816.txt | 1-66 | Text and failure scan | 1a4c1d20adc7b6cce2704b7300042d18dd7fab2d360a82a8647d3976d115bcee |
| evidence/build.txt | 1-64 | Text and failure scan | 4d95507c68c694321369274c1e4f9dd46e1e45102a376267a693aa2b1f9759b9 |
| evidence/ci-final.sha256 | 1-1 | Historical digest | be11a0cf185cb8695001a49ae3e2c823b62192be5ac7d7b58c5499e95bb3d79a |
| evidence/docker-update.txt | 1-214 | Text and failure scan | 74303061ae6ca43dad131fa59b1feff7fe01637418e5caf66fad6a5fa45e4b90 |
| evidence/doctor-811.txt | 1-8 | Text and failure scan | df7f3cc894725aefbdb16209f4902044d454ec426b9b95f40c705a662b364345 |
| evidence/doctor.txt | 1-8 | Text and failure scan | 4159ae9283bea2c44c75783b323dde80f2f6fea77e3a7069a5545f2bba7076f2 |
| evidence/external-069.txt | 1-16 | Text and failure scan | 1e3d8e8e5b09d7314ed11df786979e3fe44b1371ce8d5edc6c8f4bda94c31975 |
| evidence/invoice-review-069.txt | 1-17 | Text and failure scan | a6f1c852dbde18a0ad0627d4f2347ebd15334e9dc08ac2b0183032a70f05658a |
| evidence/load-first-814.txt | 1-6 | Text and failure scan | d7dd6b0c09b9e3c589cff26bc84cbdd29b6810a7bb5903e765e5fc26293d8d94 |
| evidence/local-start.txt | 1-64 | Text and failure scan | d878b169e8dccf134e5c0648ca3097a48f9b9260da25f1cfd2aa0e9a9741fd30 |
| evidence/mobile-audit.json | 1-22 | Strict JSON | bf5ae565fa5bd4f1b90800c190c4cdd34ce1e73173d711cca6dd0fe79afcaf6f |
| evidence/previous-load-ba1be5e.txt | 1-6 | Text and failure scan | 7a134cb3c21deaa2a9dd913bf9949f509f479c5cd7ee5ab1acf6956f65fb97a7 |
| evidence/repeat-1.txt | 1-7 | Text and failure scan | 4a2f43c77bab7ed980d4ef436e479f7b67afaa63c81e181d3782145c73e6f3b0 |
| evidence/repeat-2.txt | 1-7 | Text and failure scan | afd64653ddf89100800300d2d4b414a1b82e01e728ee0ee928a04dd34f557d84 |
| evidence/repeat-3.txt | 1-7 | Text and failure scan | 9ba2ce1c7a1feb30b0fc9625f1d1fa6a35cf4abbf86f967f97fa07ec76b7c383 |
| evidence/root-audit.json | 1-22 | Strict JSON | 11e5f0cc34c6b341a7c929e7f6aa671124e1932b6b23c8a2c4073be550d502a8 |
| evidence/staging.txt | 1-18 | Text and failure scan | 1b4a1a9084e6526162186a25fe1827a38540996f5163dd42ee06f7c525970ebd |
| evidence/synthetic-weekly.xlsx | 13813 bytes | Workbook rows and XML | fbb23658ec275647edd67b612ea62c13810e994501641724ab02ae1b5f00ca99 |
| evidence/upgrade-814.txt | 1-1 | Text and failure scan | 0aecb5bedf2aa07ab036ba6b9d860d4eaf46f95373939058930c6a99e6fff5a7 |
| evidence/upgrade-815.txt | 1-6 | Text and failure scan | ea4f8afb7a6b68d368e6a9ca07a7d97de6cbe2e000e2429a670dcb2f947044ec |
| evidence/upgrade-816.txt | 1-7 | Text and failure scan | 8e19f9dcd0252cff947bdc53b799cdb94f936d674a972dad89b497fcaf5309c2 |
| evidence/v9-38-local-controls.json | 1-183 | Strict JSON | 673b6efd13bd1f886064247ae72493355392622d5e08fab7a1ea13fa9bd1df84 |
| evidence/v9-accounting-9.20.0.txt | 1-61 | Text and failure scan | 646e45a13c61e470d553c4da740f39780d065155a2cda30eb23ad1cdf7cbadcb |
| evidence/v9-accounting-9.21.0.txt | 1-91 | Text and failure scan | 39bd71b974857490439abcd3100c1c9b9e8ac8d44f89284b04536df8fbaaee15 |
| evidence/v9-accounting-9.22.0.txt | 1-91 | Text and failure scan | e639aaf4c9b6d8bfa48e6a0107a4de2760248e5c72effa8062a77efc89f7d211 |
| evidence/v9-accounting-9.23.0.txt | 1-91 | Text and failure scan | fc3ea3c1f8ec8ba62a4492f175a6c5c577495e3a771a3c4ad729d30e56c8402d |
| evidence/v9-actions-ui-9.18.0.txt | 1-45 | Text and failure scan | e7cc33c6ffc54073b246407a194207410f206cfa28cd349a10375586cd09f832 |
| evidence/v9-attribution-9.25.0.txt | 1-28 | Text and failure scan | 717235648c59be5a2f5db169f48dcef8a48c4b50534850be8f6478b99fd456f6 |
| evidence/v9-attribution-ui-9.25.0.txt | 1-40 | Text and failure scan | e99227958ebadfa11143e5c08cecb6e63695397f881629faa4e855e7ac981660 |
| evidence/v9-bank-changes-9.22.0.txt | 1-40 | Text and failure scan | bafe8bb1e630f2f7757026133eecd8380f7f36812b8bd808b219cccba91887bd |
| evidence/v9-bank-changes-9.23.0.txt | 1-96 | Text and failure scan | 5b2a8bbb9a2a2ea64e1bff9bea812555ae8d61e26ac7d801e7d890243cc922da |
| evidence/v9-bank-profit-9.31.0.txt | 1-94 | Text and failure scan | c9fe718d2638e29e8ffaf11994ec199e917b5073cec74f02dae7d06409cb30ce |
| evidence/v9-bank-profit-9.32.0.txt | 1-94 | Text and failure scan | b6dbc07dddffacbb143280cffb8256944b4515f9ce649b2d0419cca12e798744 |
| evidence/v9-bank-profit-9.33.0.txt | 1-94 | Text and failure scan | bb9a5b6eb6f20ee63f27ae3f9ffcf4645ce090e5ce97830de494d89b6933458c |
| evidence/v9-caddy.txt | 1-2 | Text and failure scan | ce122e03d50627daf391346cdd11d1ca8a07d35a7fe4baa109cf0a58d2646992 |
| evidence/v9-cartons-9.16.0.txt | 1-21 | Text and failure scan | 4f7ef544699223ebd5d91e5cf5037da237a00fe6335f945514e157baff974176 |
| evidence/v9-cash-ui-9.23.0.txt | 1-43 | Text and failure scan | f553913da0fb94f798124e66b6fa0a9e25b35528a67d178288da825842186fce |
| evidence/v9-catalogue-9.12.0.txt | 1-334 | Text and failure scan | b37a4f1e553ea63e49344453cccf1e29cfd43f9a10fac84aefbd9939db56a3d1 |
| evidence/v9-catalogue-baseline-9.12.0.txt | 1-343 | Text and failure scan | 8d045d3ccf18fd2680048e382b15ddb5557ace726e1b453027a48118e0121f6b |
| evidence/v9-cipher-9.10.0.txt | 1-12 | Text and failure scan | d7bbcf57ca3dc5e1d42e2c046e3e6ea3797fb18c006bc9d6726b386b4c867362 |
| evidence/v9-cipher-9.11.0.txt | 1-12 | Text and failure scan | 03f348793d62a2515c39c880146267ae8c7d93fa3f9ae0d0b2e9d4fd1a2abc0a |
| evidence/v9-cipher-9.4.0.txt | 1-12 | Text and failure scan | 2d86c46059c7ac787986a5010bcb7c445c865eefde603e71f89d669c97a0ee16 |
| evidence/v9-cipher-9.6.0.txt | 1-12 | Text and failure scan | 53180685cf28c91043cc43677694a60e1c066015a4a15a12f604c685c40eeaa7 |
| evidence/v9-cipher-9.7.0.txt | 1-12 | Text and failure scan | 929a185cec9b439f6ed2bac25c7fd204de891b6cb978c9c01f4df36170127457 |
| evidence/v9-cipher-9.8.0.txt | 1-12 | Text and failure scan | 8b6f9b5cb63004bb237c5d851eb3ca08fd8421ebae3a0ab0eed3a6aefe5d0e42 |
| evidence/v9-cipher-9.9.0.txt | 1-12 | Text and failure scan | 0863d24ba8a5c54771a94645abc7b2f97ad394fe01974f0362683110d7971280 |
| evidence/v9-cipher-validation.txt | 1-12 | Text and failure scan | 6ecd998ed12922741a2512aec30625118a72ae2d31318fefc8ca47ff87c8be57 |
| evidence/v9-cold-9.3.0.txt | 1-45 | Text and failure scan | 52265393b54e452425e3cb359e70abaecc65cb76e692c5a7dbaccf331f0c43f5 |
| evidence/v9-contract-9.11.0.txt | 1-38 | Text and failure scan | 9ee3762fc6ac12071e01ba500d7d1892db5a11cc2d93e2653fac3d470a04e7af |
| evidence/v9-costing-9.21.0.txt | 1-30 | Text and failure scan | 9ce88f14091a931431ea9e1a488a7f634fec6168098a8e26291c737241ebbebc |
| evidence/v9-counter-9.10.0.txt | 1-21 | Text and failure scan | 4e8243769b6786f39edcee15654dd7cfdf5975c5da504b4e82278a97e0ee5a16 |
| evidence/v9-counter-9.11.0.txt | 1-17 | Text and failure scan | 2ca17e1f15265c0ba2969f4d85b58203d398da1fcbe5ce2ab98791d4d5ef5ea6 |
| evidence/v9-custody-9.23.0.txt | 1-49 | Text and failure scan | 52bd5e553cd52369536d691f6087468f99f3e9a9e57d066f50b99f35f98f1075 |
| evidence/v9-custody-9.7.0.txt | 1-17 | Text and failure scan | 1b0741631fe048913dbb8ed909ba83df0310ae7d8a6ec5f40c8989e7d46a18c8 |
| evidence/v9-customer-actions-9.18.0.txt | 1-32 | Text and failure scan | cf341f70fb097ba8ab6b47667574999c9a3f98d2f3ab5b5c451584e7ddd42e18 |
| evidence/v9-docker.txt | 1-11 | Text and failure scan | de6c483c12a327c26b20e77bbd05bef46cbccabbba0778d5e797f7ddaf78d0a5 |
| evidence/v9-drawers-9.2.0.txt | 1-17 | Text and failure scan | e496ba63143473ae05e860ecd5fdecd9675e99d65d7e918ba538fe022d94d698 |
| evidence/v9-exchange-bank-9.19.0.txt | 1-31 | Text and failure scan | 6a57b6a80d84d62b3aec596e595f0b748898cd2b6b30b8632b51b64c983bccb1 |
| evidence/v9-finance-ui-9.19.0.txt | 1-42 | Text and failure scan | 330104e8561a78de738f5d3555c776d24411ed07fbd65b53cd07f6e749d69309 |
| evidence/v9-finance-ui-9.20.0.txt | 1-46 | Text and failure scan | 32d26815c7111a46e6b3dccc14f7ce252a6c1e6b84557fbcc8ca4aec8c2f2ed3 |
| evidence/v9-finance-ui-9.21.0.txt | 1-49 | Text and failure scan | 37b58e5043864e5fafbaab3f55fa4db020dd813afa59a433c55cb84de5b12a00 |
| evidence/v9-finance-ui-9.22.0.txt | 1-52 | Text and failure scan | 1893227af0df561a286f13d4017aa802d262ca26e6b9c535f35af42955f5e9b7 |
| evidence/v9-finance-ui-9.23.0.txt | 1-53 | Text and failure scan | 114d2a5a838f86595bb5fc53753b321b1d74fd25bf4e9c00c00c51060cf247de |
| evidence/v9-fulfilment-9.15.0.txt | 1-30 | Text and failure scan | 4ec938a462bdcdc733d5d03fce9ef2924229471e727e79407fe533843549ab90 |
| evidence/v9-fulfilment-9.34.0.txt | 1-30 | Text and failure scan | f97ec6302bcea8e0d546598cefef0eba5a50cd5a1bfaec5abfefb148561018ec |
| evidence/v9-full-validation.txt | 1-359 | Text and failure scan | 3018d512de19aeaf761f2615a92695265345af47d75344b31afbd3daff1d7a9c |
| evidence/v9-gap-audit-124.json | 1-64 | Strict JSON | c648c5b1243e15e558491c5180f053e5f4df1ffd5cc0013b4cc6245175e2490f |
| evidence/v9-hosted-9.3.0.txt | 1-14 | Text and failure scan | c322f16a13e00d6286941fb271b2e8935069f79606f60ba483cb50e38b79f185 |
| evidence/v9-https-9.10.0.txt | 1-82 | Text and failure scan | ef3898995a91ea600e102b24bc8120c010d7070877ddfa28faae3c1cb5696c90 |
| evidence/v9-https-9.11.0.txt | 1-82 | Text and failure scan | 56d73339777fb8226005b4358983b23932d855b785bf4af93b5f7cc16d4baaeb |
| evidence/v9-https-9.4.0.txt | 1-83 | Text and failure scan | 3ee382fc537e18c244aa872b0eee0d6fcdac2773e065fc45dbc0f62fe946a169 |
| evidence/v9-https-9.5.0.txt | 1-83 | Text and failure scan | 6c9fde26802e6cf9947551a07e10a3e7d2010bce1717e424ecfc613265c388ab |
| evidence/v9-https-9.6.0.txt | 1-82 | Text and failure scan | d3f6ce8b50b318fb7d0a9fddd2ea1477946a1ddbc88a591393a81b21b95fc87e |
| evidence/v9-https-9.7.0.txt | 1-84 | Text and failure scan | cbcc7a1ca3e27095269eed87735defb10fb3a6084424ea01bf12596a12248a35 |
| evidence/v9-https-9.8.0.txt | 1-82 | Text and failure scan | a57d58bb634152aeae63ff85922dc84b97daf454fc5504ea17ad31ab89a9eb0f |
| evidence/v9-https-9.9.0.txt | 1-82 | Text and failure scan | f357d88b98098e5f8fe2a65d1d0a85d08b31e6fe2e14ae37cfee0bfa7371fbbb |
| evidence/v9-https-validation.txt | 1-82 | Text and failure scan | 559918aca4c9402d30d7f48c2426eecc03bb092362b219ee3474863b63a423ef |
| evidence/v9-identity.txt | 1-20 | Text and failure scan | 5eb7b8fc696f5e4d90cb469e10b2e6046806c084fe913644346269650767617d |
| evidence/v9-load-9.11.0.txt | 1-154 | Text and failure scan | df1274ac526e10f1bc097ed4be2a9fd4251b4828d4f65382c11b56cf51a9af36 |
| evidence/v9-load-9.4.0.txt | 1-154 | Text and failure scan | 4e9fd7e589a760069427062508d8e3a7ce890ec8423cdd22ced672ea06a732ce |
| evidence/v9-load-9.7.0.txt | 1-154 | Text and failure scan | 25c1416c5c8fa1a11776c1017dbfbc70bc58623bdbbf10a5827f33e99a66ba3b |
| evidence/v9-load-9.8.0.txt | 1-154 | Text and failure scan | 6d8ba74ca78806d3dc653c7f8573f05c169fe6a4db402caaab54a6f2d43546ed |
| evidence/v9-load-ci.txt | 1-172 | Text and failure scan | 94eb92bb58d193e068f29182c30cd0cbf0aaef3fe44392cc68f201024e9eb1e8 |
| evidence/v9-load-restart.txt | 1-155 | Text and failure scan | ec099762e7bda1ee89fa4c1b396a89db0460af517ac5330bef7513e73bf88a90 |
| evidence/v9-load.txt | 1-103 | Text and failure scan | d56065973f7b48c31fae3b4822b20ad12612051ac9f4644e39ac2996820a64ad |
| evidence/v9-local-check-9.10.0.txt | 1-16 | Text and failure scan | d21e8b7988900785984180e529a4e64eecf1b72199dfb6ff2f2caed343915c0c |
| evidence/v9-local-check-9.9.0.txt | 1-17 | Text and failure scan | d7472f6dfc5681facf78a5b3ebf4eedf4bba6843f1197db311b01491e779598a |
| evidence/v9-local-summary-9.37.0.json | 1-423 | Strict JSON | 7511c4daacb849d18aaa55ea25e64021abd7876deea9f5619d90ebef06784cbf |
| evidence/v9-local-summary-9.38.0.json | 1-19 | Strict JSON | 7e48da50fe73178079b3ad9e8723e39c939c34e73928225499347694163ead21 |
| evidence/v9-merge-9.34.0.txt | 1-6 | Text and failure scan | 9bb6c142fde9c1dac994b19b7f9a1398b3402e5491e58a58c7843fe1cb73efcc |
| evidence/v9-mobile-9.0.0.txt | 1-16 | Text and failure scan | c1fc36941c8e9fb363590a18835b26169329869583e496c22d397d969a5c592c |
| evidence/v9-mobile-9.1.1.txt | 1-15 | Text and failure scan | 58fda90f0dfb985a3ff1eedb1835eab8e26858ec7dd408e42b3b437a476c399f |
| evidence/v9-mobile-9.2.0.txt | 1-14 | Text and failure scan | 69a68bfc6f0fa061f2a9f3129fbb060bfdd43aeaccce5a22b44f71d274199f18 |
| evidence/v9-mobile-9.3.0.txt | 1-14 | Text and failure scan | 669bf42b4da691f84cf34a2ca094b732eba66e841c84188b18e07db080103bc1 |
| evidence/v9-order-recovery-9.16.0.txt | 1-79 | Text and failure scan | 3058988890697b663d37a192ba5b16d32c22eb1017cdb6bcb969420f4647c953 |
| evidence/v9-order-recovery-9.17.0.txt | 1-99 | Text and failure scan | 2abd3d0be8385c4bb07a359ca6fe186e5adf75f03b6b0173de2f4417c9d93be2 |
| evidence/v9-order-recovery-9.18.0.txt | 1-127 | Text and failure scan | b5629b5da1d8a3230b295d8d10de02ae3b7d0ad60dd25c87edfd7a9d8336b434 |
| evidence/v9-order-recovery-9.19.0.txt | 1-158 | Text and failure scan | e76a95d59bc85c7a244b0a30a0670b90e25ed93fa46da241dc89c2d185feecb0 |
| evidence/v9-order-recovery-9.20.0.txt | 1-158 | Text and failure scan | d9f372c59226c561ebbe4203c36d93a1454eee88f1b348ccd0a896cce292ee28 |
| evidence/v9-order-recovery-9.21.0.txt | 1-158 | Text and failure scan | 8d3dc101479c6bdf196ecae070e17c1e9c856aaf3fe8dab9e962e4238953a15a |
| evidence/v9-order-recovery-9.22.0.txt | 1-158 | Text and failure scan | b3ca1962c2407f191edd27116f54f8fbb185e07e64320fef18c15372504bd667 |
| evidence/v9-order-recovery-9.23.0.txt | 1-127 | Text and failure scan | 16ae4ba2e30d1e6066ed9969d49a9717b93e8a5cf49665dcf6c34bbd8345579c |
| evidence/v9-packing-9.6.0.txt | 1-18 | Text and failure scan | 88221fbbad9a030e5ff7b795c40efb325107fef29b087fc3209768f94a7a7e24 |
| evidence/v9-planning-9.12.0.txt | 1-31 | Text and failure scan | 5241469d6f9fc1652539b78ea52e7d6c03c42dfaf97efa76500805e725f71cec |
| evidence/v9-planning-9.13.0.txt | 1-19 | Text and failure scan | c4419f44b4f6081e295c479ef100cbb0a536194cd9290b4e3d84794f881eaacb |
| evidence/v9-preview-9.10.0.txt | 1-15 | Text and failure scan | 00c1dfdea9601d8980e48ec4079b2e3299f73710caa27b79cf1e8a6e093874a0 |
| evidence/v9-preview-9.11.0.txt | 1-20 | Text and failure scan | df65e43eab3040992ab865d07159b31afbd9dd7811d1a9e39e9e96f30ca80bd4 |
| evidence/v9-preview-9.12.0.txt | 1-23 | Text and failure scan | 1e75b3993048be9990622b76c2477178b678172cf0368b5aded8d47b56e4e5e4 |
| evidence/v9-preview-9.13.0.txt | 1-22 | Text and failure scan | d139c5172ac2a71d2c98ca38764f465ce810e20b2730605d0775ddf87972830d |
| evidence/v9-preview-9.14.0.txt | 1-20 | Text and failure scan | f2b90d67515eb8de64af574979576e39f9afce9b5ad2540a92ff2547fb884e0d |
| evidence/v9-preview-9.15.0.txt | 1-17 | Text and failure scan | 056bb5bc9c73acf6d9b23d4785d08507afeddab14628f2be93da77ba969d3695 |
| evidence/v9-preview-9.16.0.txt | 1-18 | Text and failure scan | 95bc1178e8ac8d90eefebd26f22c5ddf414b84c7825a1c7047b2b1dcdc8d8835 |
| evidence/v9-preview-9.17.0.txt | 1-20 | Text and failure scan | 652cd574a5e39dd7be4c545b7da5da2b46a6dc91cc0ded27421417f061b50315 |
| evidence/v9-preview-9.18.0.txt | 1-25 | Text and failure scan | 0860eccc1c18b370e8e49b55628de30eaa288af198a86b0ab6e285413ccaea35 |
| evidence/v9-preview-9.19.0.txt | 1-21 | Text and failure scan | 02ea781d2efbc0b1ebf5102d837d98119017dd447e0dee20c2015363d704cfd0 |
| evidence/v9-preview-9.20.0.txt | 1-19 | Text and failure scan | cfc74d423c3d32516ec3b9a6f44735b5e9be860aed46527d2a8153c268d5e5cc |
| evidence/v9-preview-9.21.0.txt | 1-19 | Text and failure scan | a2e4ca682da2b452e49e1e6ac6ea964e67bc3efe2df6013cda8f527c839b89c0 |
| evidence/v9-preview-9.22.0.txt | 1-17 | Text and failure scan | 6a5e434edb00715d0613c853ccd0b565102766ac899e011e8f52b066002be834 |
| evidence/v9-preview-9.23.0.txt | 1-18 | Text and failure scan | 6dd3ddf6e7b2b8a989f1ac1a50b25646a7fe078c8247e46d4a87d993f4f066d0 |
| evidence/v9-preview-9.24.0.txt | 1-17 | Text and failure scan | 390e6b67832c94759f3d387d15b1f76b296742483d8d69629499682f12991bca |
| evidence/v9-preview-9.25.0.txt | 1-15 | Text and failure scan | 250897443a4955c1238faf9aea4cbddab4fe8efabadffc449237c36fd665c846 |
| evidence/v9-preview-9.26.0.txt | 1-19 | Text and failure scan | 8380f4b2d623cb10bcf8f7f88c3179846da926952938b9ba4a6efa81f4f39e5e |
| evidence/v9-preview-9.27.0.txt | 1-18 | Text and failure scan | dcabab7ca5eeec5e155e71f37c4528e92b9d0e93f62f47e09668c240df990e5d |
| evidence/v9-preview-9.28.0.txt | 1-21 | Text and failure scan | 48e8affa7736eb9efac86dd61f91a2f062a5ff78c29467abbff3df9cc8cbe2a7 |
| evidence/v9-preview-9.29.0.txt | 1-18 | Text and failure scan | b66c942619daa6b8ea481640e772b839444d789c97a96a7ccc34cd69d87dc20b |
| evidence/v9-preview-9.30.0.txt | 1-17 | Text and failure scan | 751077f66ccc0b34cf7922b19cef1cce56047b81e050e2d1f6e5deee5221724f |
| evidence/v9-preview-9.31.0.txt | 1-17 | Text and failure scan | d38520bd44f674e78a46d935fd10712777ab0bcaa8b761a88871df04e4ea9981 |
| evidence/v9-preview-9.32.0.txt | 1-22 | Text and failure scan | a037bc1cdfb14ec69b80b81bccc09578202bb265e124b439a413dd94607c237c |
| evidence/v9-preview-9.33.0.txt | 1-23 | Text and failure scan | d58daf2b91d1cd83d95f9eac5c782aa9524d199025dc48647086693f9d810340 |
| evidence/v9-preview-9.4.0.txt | 1-16 | Text and failure scan | e20813662b4227922fab41d267607aa7fd92db6a3df7e018b2d5c216f67172ca |
| evidence/v9-preview-9.5.0.txt | 1-15 | Text and failure scan | c9585de07cd390877b824bd931e25ebf26bee690eae86ee58aad87c7d836d3d2 |
| evidence/v9-preview-9.6.0.txt | 1-21 | Text and failure scan | 2db114a83276e212a05f78570ace7eb07b35cbe374a5c5d5b9d13730b5895f6f |
| evidence/v9-preview-9.7.0.txt | 1-16 | Text and failure scan | b4414a8d52d54c883bd63c7a516acc8f992988030e437005de4d00a91c399f5f |
| evidence/v9-preview-9.8.0.txt | 1-19 | Text and failure scan | 6177f8e5f4e133585a2a08098f355a6a207813b1cea4dd337b180e0e43bc0e1b |
| evidence/v9-preview-9.9.0.txt | 1-16 | Text and failure scan | aeb29f16fbfdec7c4c2a7067ace0268863a98f0cc568a52fdb9b0eea479b1cb8 |
| evidence/v9-preview-validation.txt | 1-16 | Text and failure scan | 09960c8c759ea32e35fdc479d3c41e10a5d6b278acc3aa693f5ba47dbdaa3546 |
| evidence/v9-procurement-9.5.0.txt | 1-23 | Text and failure scan | 426b91ca8bc9835add4a0005b04ec2bac31f759537b4305516656719b98df01d |
| evidence/v9-procurement-9.6.0.txt | 1-24 | Text and failure scan | 0dd3a28c2bc2b21a84405fb5bd41fdd50e91f1c93a330ecbfc9cd984b4e59b00 |
| evidence/v9-procurement-9.7.0.txt | 1-28 | Text and failure scan | 1f272e9efecb72d71c7b27743a12fe5a4fc01ff3044e048b9a0b1d6106450b48 |
| evidence/v9-profit-9.26.0.txt | 1-31 | Text and failure scan | 5f868f5935971d1c909ee78aa6d9358865f4b6af5b7728cfd5c6c78fbda49b87 |
| evidence/v9-profit-9.27.0.txt | 1-38 | Text and failure scan | b164e3b62aebd9a4c06732b9a706cad112060d9603fab69486832ac25a298b43 |
| evidence/v9-profit-9.28.0.txt | 1-45 | Text and failure scan | cfe9a49300b305e7243c5d603aed0dba7b398b4f687f31677f3908a4bdbbd495 |
| evidence/v9-profit-9.29.0.txt | 1-51 | Text and failure scan | 2634fdb8f1f47b295a0f8fd2b5d218170263cdb2c89aad6750544f8d2cb41bde |
| evidence/v9-profit-9.30.0.txt | 1-55 | Text and failure scan | fcebb211ae7cee9f6879ed15c9e9a257b2f4dc80c4772e7f6e85de9df334e8b0 |
| evidence/v9-profit-ui-9.26.0.txt | 1-43 | Text and failure scan | 9591034c197244520ea27df63144793faab82780ca1b24ad4cba262f4ddbba79 |
| evidence/v9-profit-ui-9.27.0.txt | 1-46 | Text and failure scan | 00835a0c37aad051cadcc7116af41dad215a6782e4874408c220cda952e48c08 |
| evidence/v9-profit-ui-9.28.0.txt | 1-50 | Text and failure scan | 2128977b901facf184a5dcff26b39a2f25a30e8d7eda1ac2811c8e4ba8205098 |
| evidence/v9-profit-ui-9.29.0.txt | 1-53 | Text and failure scan | 15a2781f45451d7d69f603b4b149b7af19e962a955afe3dd6a645e708bb26d53 |
| evidence/v9-profit-ui-9.30.0.txt | 1-57 | Text and failure scan | 5608c0dba4292de8f590d72b9bbb2a8afe1d728997a1da07a5523dc52f114f81 |
| evidence/v9-qr-9.6.0.txt | 1-1 | Text and failure scan | 54edd8bc80b799bd64ad1dec6531d3513e967afee2449b5760bdf2a8bfc241eb |
| evidence/v9-queue-pilots-123.json | 1-171 | Strict JSON | 07cdd060b1c734d73fab20a6fab780e71f2ae1e51f5289e1c04a312fc950e4f2 |
| evidence/v9-queue-smoke-124.json | 1-78 | Strict JSON | d1d05082a6728243536f63124f517385f4bf8e3959fc91ec9433213ef1d8f087 |
| evidence/v9-receipts-ui-9.23.0.txt | 1-52 | Text and failure scan | 4eef100ee964913f4c4e589756f5b2074247e7969711396dbd575e7de71bf877 |
| evidence/v9-receivables-9.17.0.txt | 1-29 | Text and failure scan | 6180a0315c73d0162b50922948c5c732a84798a12c89f7851d4a6a9d2e4f229b |
| evidence/v9-recovery-9.24.0.txt | 1-123 | Text and failure scan | 2e63701d8623b1b553766efd780946f9579dcb636286cfc8e975574b624b50d7 |
| evidence/v9-recovery-9.25.0.txt | 1-87 | Text and failure scan | a3d6b881b34c2f1b24d1e7e0acb68bac294b884f26ca91e5402d94715ccd7fe5 |
| evidence/v9-recovery-9.26.0.txt | 1-100 | Text and failure scan | b44a9e0ffc039d196cd0b9200f2c694012de640b5b887158206c0f2ee0da6faa |
| evidence/v9-recovery-9.27.0.txt | 1-100 | Text and failure scan | 8ecfa709e910ace8a682254758b64e61aca25ee3c97ddeaa7ed4525b5a865b05 |
| evidence/v9-recovery-9.28.0.txt | 1-99 | Text and failure scan | a9d38926d93e8ccfcb2119029d02446a6f44c6d1dc124d3ed9ef351d0a3f9e6c |
| evidence/v9-recovery-9.29.0.txt | 1-88 | Text and failure scan | eee20b85b06a052c2997aaef7aba2dc01f99842fb256db1ccca053b6faef6179 |
| evidence/v9-recovery-9.30.0.txt | 1-88 | Text and failure scan | a0474319bdad6bd1b250a7f78502fa4e6e0e622dcddc9176e80db71a0f32fba8 |
| evidence/v9-recovery-9.31.0.txt | 1-89 | Text and failure scan | d66bc962eef742dd193e30d1a1daf29111b2c819b0e862ad62f9c02e51a47304 |
| evidence/v9-recovery-9.32.0.txt | 1-89 | Text and failure scan | 0c893f22739409042452bb49e729f73352cac4d9f3952dca849628c2b0e7bd91 |
| evidence/v9-recovery-9.33.0.txt | 1-89 | Text and failure scan | 2c848029c3e2fdac72529f7f797c99e76621391b7fdb6ac62f5ef436791fe233 |
| evidence/v9-recovery-ui-9.3.0.txt | 1-40 | Text and failure scan | f1a96b04465da14906846ee028bff7fa37058fa65c42d5ca8892c8622ed98422 |
| evidence/v9-regression-9.0.0.txt | 1-249 | Text and failure scan | 52494bcd45f6fdf8de562ed0a32cf99595c779e9ef72910f805d672bea171dbb |
| evidence/v9-regression-9.1.1.txt | 1-344 | Text and failure scan | af61e35a7eef77b1b121ea1881882b0ec6d04e7d414c0a3c660dfd9c29cbadfd |
| evidence/v9-regression-9.10.0.txt | 1-340 | Text and failure scan | 5ccb8944fca69dbb09065d4a348bf49f46ddabae050ad7ebcbd3d47e9159bcd4 |
| evidence/v9-regression-9.11.0.txt | 1-438 | Text and failure scan | 00506f85575f43ad21d345e147bf2e7d0ba8ff776ab91081a96f40172192f18b |
| evidence/v9-regression-9.12.0.txt | 1-452 | Text and failure scan | 8553a88cbc7dc46c594e794902d7a1714c70a82efa812a84a4e405575f8ec117 |
| evidence/v9-regression-9.13.0.txt | 1-458 | Text and failure scan | 814148f66100242c40073f6087daf52705f5248ce69fe3ccca2ef9da90586ee0 |
| evidence/v9-regression-9.14.0.txt | 1-479 | Text and failure scan | 4ba6f0834e980de4d2886f46610cac37b14a5bca78d3ff9f71d58ad035e816b0 |
| evidence/v9-regression-9.15.0.txt | 1-479 | Text and failure scan | 63e076236001ffca62129849cd5ff56784cc159fea90e34aa7b76b7e706ade8e |
| evidence/v9-regression-9.16.0.txt | 1-480 | Text and failure scan | 58957edbf5196e3b5e04ac61c911847d5ce41a9ec9949c8e6fbfafc17fb65803 |
| evidence/v9-regression-9.17.0.txt | 1-480 | Text and failure scan | 6127cf989b4fbf37d044e82263b3d3fdb0d27acc4191961cec9a9a9ae26617ad |
| evidence/v9-regression-9.18.0.txt | 1-486 | Text and failure scan | ded8d6c9e3a2b2943bc25a0e6e5a77f0375c99049d832111f6540c0781e79d98 |
| evidence/v9-regression-9.19.0.txt | 1-486 | Text and failure scan | 7f44311ef5aa01b61df9202b4118bb868a6b3047384c89c015ab40dfb4109465 |
| evidence/v9-regression-9.2.0.txt | 1-346 | Text and failure scan | 55ffacef7c35d17cb008cd871d39e9d54b1da31be05a3ff2382a512c64fbc06d |
| evidence/v9-regression-9.20.0.txt | 1-486 | Text and failure scan | b034e719a2deb878fc75e6c7814f929c6fcb0f703e376d808c89f7376c3d4648 |
| evidence/v9-regression-9.21.0.txt | 1-486 | Text and failure scan | 1c5d1806a9966a96cbb54c16db81a3b69081915a0e0ef0bfbaad9450fe7c66b3 |
| evidence/v9-regression-9.22.0.txt | 1-486 | Text and failure scan | 894d9c69097366ec0a23209427032082769c0a1792fa861404fe919668a7482d |
| evidence/v9-regression-9.23.0.txt | 1-487 | Text and failure scan | 0505cb4ea0a9a29b5155dc42567ee18ab2c8124ef208d00a04568f429c45a3f7 |
| evidence/v9-regression-9.24.0.txt | 1-487 | Text and failure scan | 73030de3a7628506a7eb5d34703e19a1aa816ef0d3ae0467aea59606ab85b026 |
| evidence/v9-regression-9.25.0.txt | 1-487 | Text and failure scan | eaaf03e0266524baadb6f2f721833aba6cfa14583e6f92166ac1696ae0b80344 |
| evidence/v9-regression-9.26.0.txt | 1-487 | Text and failure scan | 0a7aa97737d505bba2c9724d88698d634a7db9a87e9b18d719d83c558bc1341e |
| evidence/v9-regression-9.27.0.txt | 1-487 | Text and failure scan | e3cb41ca4385f33bc11586a461a86beb637c72e35b652fbeb8d912f1c25ec344 |
| evidence/v9-regression-9.28.0.txt | 1-487 | Text and failure scan | b280e13eb14fa029c1b62ff77562e18b8282c79cb2a59fa59f1c867a1b8d7f1a |
| evidence/v9-regression-9.29.0.txt | 1-487 | Text and failure scan | a743fd92d4a32c340a243ee964257007743ba5a0c52d143655e9e76dd4cda32f |
| evidence/v9-regression-9.3.0.txt | 1-349 | Text and failure scan | f6c5c1f784c18a40d7948753f51c2934cd264a219f15aa7d227dc00e57caec0a |
| evidence/v9-regression-9.30.0.txt | 1-487 | Text and failure scan | 302027bf594b8763f4bde8494e79fcfe28e4cd59ead860b3cd538b65f3182c75 |
| evidence/v9-regression-9.31.0.txt | 1-487 | Text and failure scan | 89f4bf379a6bb30380cb00b075ba575e959363fc0c3d0de1ed37f0d1ade242b9 |
| evidence/v9-regression-9.32.0.txt | 1-487 | Text and failure scan | cf32c42a97d9a53a4339fd8b095d81b5e55c390f9fc03037b5e015062fa5f97b |
| evidence/v9-regression-9.33.0.txt | 1-487 | Text and failure scan | 5e8b718f9b6849b8ca02223a5405cecc3e875da6da780baf4956d1e2603815d0 |
| evidence/v9-regression-9.34.0.txt | 1-520 | Text and failure scan | cd241407f65f7c0273d8f5278e7050d6af3dbe315f0d707c11d88d0160fa710f |
| evidence/v9-regression-9.4.0.txt | 1-362 | Text and failure scan | 0d8781917b09ebceeff6fa8704c04ffb414e3af0dabd9182237f87ffb4c2184b |
| evidence/v9-regression-9.5.0.txt | 1-381 | Text and failure scan | a78580057976d730e6e61c32b6d18847582dbbf62203c30ac3a634b12f8a1a46 |
| evidence/v9-regression-9.6.0.txt | 1-394 | Text and failure scan | c6b57d69534b9c04724f3d2e6c796e5eb10567610ef2057e6ad26deb79fe0d7a |
| evidence/v9-regression-9.7.0.txt | 1-398 | Text and failure scan | f2995f1cbdd9808a11fd946926498ac7dc8d8232637d7567e32270f624ece7e7 |
| evidence/v9-regression-9.8.0.txt | 1-413 | Text and failure scan | 0125a64b42a0ecd639bfedc83975cca0b7f1c895bf4465b5b9a3f93a32417e34 |
| evidence/v9-regression-9.9.0.txt | 1-366 | Text and failure scan | c892d396c7bea7c5551fc39236a6156c7db39fc2bb5fe4e05d1ea3cad412b502 |
| evidence/v9-regression.txt | 1-291 | Text and failure scan | 78344aa18bd2a0c1eddb073fa8a936a8191e3aa3d0d3c68f5b8b3a0972ea9a7e |
| evidence/v9-routing-9.31.0.txt | 1-32 | Text and failure scan | e70329d8f743672788436ffd642358802bdc4898d41e616462c104b425e7f919 |
| evidence/v9-routing-9.32.0.txt | 1-37 | Text and failure scan | 8b21d3078470e596c666311248e74acd26c3326511c31ceb37dcea4877d83bd8 |
| evidence/v9-routing-9.33.0.txt | 1-42 | Text and failure scan | f3780e47544bf206ac1b75004378a99514bc3a26a8584c86aeb4db653c98a64b |
| evidence/v9-routing-9.34.0.txt | 1-42 | Text and failure scan | eafc276e65de049e1c7f5c468df493cf42ce83a2373ca7bbda08eee03ba68735 |
| evidence/v9-routing-ui-9.31.0.txt | 1-44 | Text and failure scan | 40fe5bf49051a084269b7a81dfe43404041e72a35b0050a9831926d001530ff1 |
| evidence/v9-routing-ui-9.32.0.txt | 1-46 | Text and failure scan | d7ecfa9ddd932a0d4788213e8bf399f0908510a8d76fabeb1189648effec97f7 |
| evidence/v9-routing-ui-9.33.0.txt | 1-48 | Text and failure scan | 9ab0bd3780d2ccc26e7a5a54a88626dc2b1932da90e453579885cb7fec47c56d |
| evidence/v9-seal-close-9.11.0.txt | 1-17 | Text and failure scan | bcd81540afc8570286ef1ae6b79c75ee53000f0759422c77a9e4cf8e8d9635fb |
| evidence/v9-seal-close-9.8.0.txt | 1-17 | Text and failure scan | cd162823a799d8ed97cfccdbda3386ada0416b916ecc4bf55fc6fa0575b9648e |
| evidence/v9-ses-validation.txt | 1-20 | Text and failure scan | ada07adfef30015ca271d48579d6eae9443dd3e5ddf07380c8378d2d706a1575 |
| evidence/v9-shift-controls-9.24.0.txt | 1-29 | Text and failure scan | 9025acc976e91c88cfd897b46d5d9de8bdd398a439964abcafaf32092d93f3d2 |
| evidence/v9-shift-ui-9.24.0.txt | 1-49 | Text and failure scan | 1097664ed97ec8b8c11c79b4791456e6e1753c907efbe834f9a44095dcb4a0e6 |
| evidence/v9-soak-123.json | 1-135 | Strict JSON | d71a13a8c310ea83fb18d30e4ee094ae33dab482bb27738c12e21c68b255db39 |
| evidence/v9-soak-126.json | 1-151 | Strict JSON | 8b6ed93378d9a85e828e4af124b4e039d8ed6d4e45fb9ec8a206c944ea1972e2 |
| evidence/v9-supplier-controls-9.11.0.txt | 1-22 | Text and failure scan | 721206396b0627d03b99ad5cc7d8d2e3f030802bf3a2899a15cda574651fae87 |
| evidence/v9-supplier-controls-9.8.0.txt | 1-20 | Text and failure scan | 5a83e7c3f8d5b5dc9ace528ae98b56051908e30dd00a3b4d12d6d5733afc0844 |
| evidence/v9-supplier-controls-9.9.0.txt | 1-26 | Text and failure scan | 5a1e2a85e87f9b87510f0b30fa85e556ecc04b5522b09977dae4aad7434cf598 |
| evidence/v9-supply-credit-9.13.0.txt | 1-25 | Text and failure scan | 01d8854cb0d5e2b7d975fcb92b89f9d4dbdf620bb9150a70e2e90caa01b2af9b |
| evidence/v9-supply-credit-9.14.0.txt | 1-25 | Text and failure scan | 3608a6f4b5b3836754cc2da344cf078334ded948d822b16a6f6968feb364ba22 |
| evidence/v9-supply-credit-9.15.0.txt | 1-25 | Text and failure scan | c8af03d4e3a683016e5e98af8888f36769c273eb7712b059e2256bce1062a3dc |
| evidence/v9-unit-9.0.0.txt | 1-57 | Text and failure scan | 80939cb251ab29ab8249a898b12b3214d9c51665faeb8b1f15eb506ff72e0ef1 |
| evidence/v9-unit.txt | 1-56 | Text and failure scan | ed1b1a6a78953e35d8b8fb9dc4876bed68f24dd40db8b49f003f4fad4d681873 |
| evidence/v9-verification-9.35.0.txt | 1-593 | Text and failure scan | 8449c580a071fc38869e844e3d992cc1531f20ae9fd82be88be4d933dd5b1f27 |
| evidence/v9-verification-9.36.0.txt | 1-522 | Text and failure scan | 09152bafc8c4a78e30ebc0ba7c056bc001f6ca265d7214846a4aec3b5ad8a34c |
| evidence/v9-verification-9.37.0.txt | 1-123 | Text and failure scan | ba47092f75505cbca6ed5cc44f1b91722fc17d8fd36c0ee781186a54cb51ea0b |
| evidence/v9-verification-9.38.0.txt | 1-63 | Text and failure scan | 7b5ced5e05aa012ba1a171aec5b0407f8eae51d6fa954aa345600be555c6c734 |
| evidence/v9-work-orders-9.14.0.txt | 1-26 | Text and failure scan | 76d413d74ec7be7360982a4e35ad25afd7860c5aa55c37f84e6cc8e1abfbc359 |
| evidence/v9-work-orders-9.15.0.txt | 1-25 | Text and failure scan | 4ac1d0af5e93e8471b15fa73a21dcd60ab02d65674b58b30ce3f7cbff2149178 |
| evidence/v9-work-ui-9.15.0.txt | 1-46 | Text and failure scan | fbfa318c3f66ee8e343c2e5a696b3332fae0b59410681ee847950d46f51e7846 |
| evidence/v9-work-ui-9.16.0.txt | 1-47 | Text and failure scan | b1500366f2d39b12d2e1b0ddbb2221d83d358742ff2bfff5630b8672e07775d2 |
| evidence/v9-work-ui-9.17.0.txt | 1-81 | Text and failure scan | 178a2a47448317b2452e26e32f80c7152c3171541484a25ff07b909d6c5b36e8 |
| evidence/verify-811.txt | 1-163 | Text and failure scan | b79c50e45a21794cca1559204ea87eb3cb1ecee3c529647f034214e7a91c959b |
| evidence/verify-812.txt | 1-214 | Text and failure scan | efd6d2e38e58f8c594ce99f55036bc61d9ed5913d61c5e9e884ed93d92be1a53 |
| evidence/verify-813.txt | 1-231 | Text and failure scan | 2e8ea80c00127f5dd590fe7bf61be88dad11d82024d109e37017fe0e9fa0ec44 |
| evidence/verify-814.txt | 1-233 | Text and failure scan | fac4df7f1fa54cfb2225b958bcf88dcbcda07ffee44dbce85808036f92237710 |
| evidence/verify-815.txt | 1-242 | Text and failure scan | 21d1ddbb05a8a3bc0ccfe757ff854d92997860406b5ff6652dd7ab0b83c0efcf |
| evidence/verify-816.txt | 1-243 | Text and failure scan | e03e23c646c8cd7337deda29910538673fbb9a03d8b54703e8de96a169a3aa8c |
| evidence/verify.txt | 1-145 | Text and failure scan | f0d49d8ef9b0657ebd3251e09f1f978281a8f3d48860d69c8ffe00229c8237b0 |
| NBBH-Docker-Check.md | 1-44 | Text and link scan | d7207ab2ab258ab38ff01df8e0ee4a5d2a1bfa4689bbb93791661fe4a6e86734 |
| NBBH-Progress-8.1.1.md | 1-37 | Text and link scan | 2f586d5b7fb0d0607afc848e24c7e053c5c47a5740f3c68586ac05841079aad6 |
| NBBH-Progress-8.1.2.md | 1-35 | Text and link scan | 7d29de8baf53626fd3956cb09174efd11a93b2a07c2f7946adc714a4a3ef7d58 |
| NBBH-Progress-8.1.3.md | 1-34 | Text and link scan | f16158e3f5d79310733a351bc1fde437bb8695c686b531c870d5f13927de9164 |
| NBBH-Progress-8.1.4.md | 1-35 | Text and link scan | 8e35e8c1affe2f077612966f93dad0e2074b8401aa443f19fe6b1f6f1a083894 |
| NBBH-Progress-8.1.5.md | 1-29 | Text and link scan | 08ed55fc6198c95d7a41b181dd291d835f9102b36a07f3948be15f33e623aa37 |
| NBBH-Progress-8.1.6.md | 1-31 | Text and link scan | f3a34ba4dc75df9eba9c010b66f643806fc88f8f08795570930486df04982cf1 |
| NBBH-Progress-V9.md | 1-467 | Text and link scan | a15889d14a58e6fc7e9b822140143feed6a8d98fef4be5054338e6a358b6e4c7 |
| NBBH-Readiness.md | 1-55 | Text and link scan | fc1f6f72470b260811dc203736017890733ce060c7de4071f4f08b9e070c02d0 |
| package-lock.json | 1-4670 | JSON and dependency graph | becd8bd7e533709f5774cc85f57875516526bd69e2636bcd2765c8cdf6828acf |
| packages/contracts/openapi.yaml | 1-156375 | API contract | 5658faa18980ade03f5608a066539f3e68cd5e0f12c4fc1f8cf4bfb63fb77cda |
| packages/print/fonts/NotoSansBengali-Regular.ttf | 200048 bytes | Font load and sample | 6300c5370cd688b0641343de4c786de6d412bb6c578d129dae75e93a0322dcab |
| packages/print/fonts/NotoSansDevanagari-Regular.ttf | 219212 bytes | Font load and sample | 385e78e6359a9d88a0f243d53b1209d7548361ba2194e2b9ec779bcaa7e8949d |
| packages/print/fonts/README.md | 1-8 | Text and link scan | d664adbcb499db8e53e9a074b809babebd3c30ec8b6331288108e421ca76d897 |
| README.md | 1-75 | Text and link scan | 616ddd832cb77b1e049aa94a5ddf4c0d518781b15810723130d3b0aa37cd9a12 |
| SHA256SUMS | 1-172 | Historical digest | 1b382b337c600e4dd5a4188652bd64c8557d2429c928edd8efabefcaacc48883 |
| V9-SHA256SUMS | 1-636 | Historical digest | f1d849ccabe0b48a00b78f7d39bdd7e30ce147c5eb2e9e6efa464c1c1890c43c |
