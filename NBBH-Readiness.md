> Historical report for v1.0.0. See NBBH-Progress-8.1.1.md for the latest check.

# NAVIN BHARATI BOOK HOUSE ERP V8
## Release decision • HOLD

22 December 2026 · Local rehearsal · Candidate label v1.0.0  
Tested software revision `b8268f2986fcabcd6d2e9f0dfd95782b5e4cd58f`  
OpenAPI 8.0.2 · SHA-256 `b0d376ee5157a3d57c8fa2ce4ce3a4bc8b37554d9eca1baee92311e4b8d83f45`

**No pilot authorization.** The working milestone is a local synthetic cash sale with recovery across browser reload and API restart, plus selected school, warehouse, import, trade and accounting workflows. The full V8 gates remain incomplete. No paid infrastructure, live migration, production transactions, invitations, provider calls or deployments were performed. No prior approved release exists.

### Verified evidence

A fresh Git clone and npm ci ran the application on Linux x86-64 with Node 24.24.0, PostgreSQL 17.10 and headless Chromium. There were 22 release verifier tests, 5 unit checks and 12 database and API tests. All 39 passed. Five additional browser workflows passed. The isolated test database started with 5,000 products, 105 publishers, ten school records and four active school assignments. A separate 5,000-title batch was published in the import test. All records are fictional.

| Check | Observation |
|---|---|
| First shop sale | Two copies before, one after. One invoice, one cash receipt for ₹100, ₹70 cost and one copy remaining after a deliberately lost response |
| Concurrency and atomicity | One last-unit checkout won. One claim and one release won their races. Injected journal failure rolled back. Retrying the original command recovered the same receipt |
| School | Browser changed class, omitted Geography, submitted a ₹700 order and completed approval, cash, packing and two releases. API case recognised ₹500 first and retained ₹200 as advances until final pickup |
| Economics | ₹700 sales less ₹500 cost, ₹50 commission and ₹30 expense gave ₹120 contribution at 17.14%. These are synthetic policies |
| Agent settlement | ₹3,75,000 direct supply left ₹1,75,000 owed and ₹50,000 custody after ₹2,00,000 collection and ₹1,50,000 remittance. No stock movement |
| Closing controls | 137 retail and guest invoices and 137 receipts. ₹16,300 gross receipts before refunds. Inventory value ₹3,97,880 matched the ledger. No stock drift, unmatched receipts, missing cash journals, counted drawer differences or pending outbox events in the measured snapshot |
| Recovery | Stopped synthetic cluster archived, restored and compared on isolated port 55433 in 348 ms. Same movement watermark 198 and identical controls. No writes in flight. This does not establish production RTO or RPO |
| Exports | pdftotext read the receipt. openpyxl checked Excel values, broken sets, standalone items, return and trade balances. The included workbook is an intermediate synthetic sample |

### Performance

One burst per level used four authenticated synthetic till sessions, with concurrent API requests sharing those sessions. The worker was deliberately stopped and restarted after the bursts. Each request searched BK6, quoted one unit and checked out. Timings use client-observed milliseconds on the same host. The virtual CPU identified as AMD EPYC 9V74 with 9 processors available to the runner. No external payment latency was involved.

| Concurrent requests | Search p50 / p95 | Checkout p50 / p95 | Errors |
|---:|---:|---:|---:|
| 4 | 11 / 22 | 13 / 26 | 0 |
| 25 | 59 / 68 | 61 / 67 | 0 |
| 100 | 379 / 423 | 147 / 175 | 0 |

**The 100-request search missed 300 ms.** Before the indexed lookup change the full-run p95 was 574 ms. Three additional runs against fresh 5,000-product databases returned 111, 186 and 145 ms at 100 concurrent searches. They did not include the second catalogue import. These are short bursts, not the required 15-minute device test. Approval p95, stream latency, saturation, sustained queue lag and physical hardware remain unverified.

### Security and operations

Role and location checks, ownership after guest recovery, payment gating, two-person verification, blind counts, immutable record triggers and command replay are present in the tested subset. API, staff and guest clients are designed for local rehearsal. No independent penetration assessment or fraud-proof assurance is claimed. A first audit identified dependency findings. The final npm audits reported zero known findings for both lockfiles after overrides. This does not cover operating system images or provide native compatibility evidence.

Docker Compose configuration, Terraform formatting and actionlint passed. Terraform provider validation was blocked by the environment's Unix socket restriction. Docker Engine was unavailable. The build returned nonzero after generating local archives, two SBOMs, input digests and a BLOCKED manifest. Neither image builds nor GitHub workflow execution nor cloud provisioning were verified. The two Next.js builds and server output are packaged with an Android Hermes development bundle. Native installation requires a separately built SQLCipher runtime. No signed Android or iOS binary exists.

All cloud commands rejected the absent protected target before accessing infrastructure. No infrastructure diff, cost approval, staging proof or actual recovery rollback is available. PREVIOUS_ID is an unresolved example, never a release reference.

### Required work before a pilot

1. Complete contract coverage and production identity including invitations, MFA, device grants, session recovery, separate database credentials, audit retention and revocation. The current server refuses production configuration.
2. Complete outstanding stock, purchasing, transfer, approval, offline allocation, sync, guest exception, financial, import and reporting workflows. The detailed matrix is in docs/backend/progress.md. UPI, OCR and AI are disabled.
3. Obtain verified legacy data, independent business and accounting rules, privacy decisions and approved document samples. Rehearse migration twice. Verify backups, keys, private documents, identity, client reconnection and out-of-band copies.
4. Run the remaining J, V and P scenarios on real devices, sustained load and a signed candidate. Validate AWS Terraform and run image, configuration and supply-chain checks. Resolve failures before any deployment.
5. Obtain an authorized target, spending limits, operating team and exact window before provisioning. Require target-side staging evidence and independent approvals before any live operation. Reconcile one school and one shift before expansion.

The archive includes README.md for setup, docs/administrator.md and docs/employee-guide.md for operators, docs/ops for recovery and rollout, and evidence/verify.txt for measured output. The full software revision above is independently recoverable from history.bundle. Later commits contain documentation and evidence.
