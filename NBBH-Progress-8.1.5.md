# NAVIN BHARATI BOOK HOUSE ERP V8
## 23 December 2026 · Prepaid backorders

**Production decision — HOLD.** Use synthetic data only. Local build v1.5.0-local uses source revision 478c41ba9889d52b806354f16caf6492b7c4b79c and API contract 8.1.5. The archive also contains the later documentation and evidence commit.

### Counter and warehouse

The web cashier can take one cash payment for loose copies with an uncertain delivery date after confirming customer consent. Staff can see which copies are ready and which are waiting on the receipt and in Paid pickups. New stock goes to the oldest paid invoices for that title at that location. Collection is limited to ready quantities. Uncollected value remains in advances. A partial release creates a fresh pickup code. No second payment is due.

For the V07 test, two invoices covered three prepaid copies. With a free-stock target of 20 and five timely incoming copies, one replenishment draft stayed at 18 throughout receipt and collection. Separate tests verified rollback on an allocation failure and prevented two simultaneous deliveries from overfilling an order.

### Local verification

| Check | Observed result |
|---|---|
| PostgreSQL migration 008 | Existing controls matched for 143 prior invoices on a disposable copy |
| Regression | 55 automated tests and 11 Chromium workflows passed |
| Reconciliation | 147 invoices and 147 receipts, ₹22,507.50 gross. Zero stock, allocation, pickup, price or cash differences |
| Recovery | Restart, stopped-cluster restore and separate logical restore passed. Both restores matched watermark 274 |
| Short bursts across four synthetic sessions | Zero errors at 4, 25 and 100 concurrent requests. At 100, p95 was 196 ms for search and 190 ms for checkout |
| Build | Server, two web bundles, Android Hermes development export and manifest digests verified. Docker image stage failed because the workspace lacks Docker Engine |

An early browser test closed the page before the simulated lost response finished. The revised check waits for that response and passed on rerun. Database exceptions and worker termination in the verification log are deliberate failure tests. The physical drill used no in-flight writes. Sustained load, live recovery and performance on real devices remain unverified.

See evidence/verify-815.txt, evidence/upgrade-815.txt and evidence/build-815.txt. Gate details are in docs/backend/progress.md and docs/ops/release-status.md. Open work includes production identity, cancellations, overdue escalation, offline billing, split payments, external integrations, signed mobile releases and staging validation. No paid infrastructure or live operations were performed.

### Windows rehearsal

Extract privately and read WINDOWS-START-HERE.txt. Preserve the previous folder including hidden files and back up Docker volumes before upgrading. Run Verify-Docker.cmd for an isolated rehearsal. The local bundles omit dependencies. The mobile export requires a compatible development client. See docs/employee-guide.md and docs/administrator.md for operating procedures.
