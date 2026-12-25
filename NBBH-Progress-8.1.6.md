# NAVIN BHARATI BOOK HOUSE ERP V8
## 23 December 2026 · Pickup review and escalation

**Production decision — HOLD.** Local rehearsal only. The v1.6.0-local bundles use revision afb18a3d955aa475d7835a76b1af827bff75c81d. Contract 8.1.6 has 74 operations across 71 paths.

### What staff can do

Cashiers can see when a paid collection needs review. Administrators can open Pickup review, check the outstanding amount and quantities, and record follow-up notes. Refresh to see status changes. The local policy schedules review seven days after payment and escalates one day later. These are configurable assumptions requiring business approval. No external messages are sent.

A review, partial issue or replacement code leaves the deadline unchanged. Payment stays credited to the customer. Final collection removes the invoice from the active queue. Finance exports include Pickup review and Review history.

### Verification

- Migration 009 ran twice on a separate copy of V8.1.5. All 147 invoices and prior control totals matched. All eight historical pickups received deadlines.
- 55 automated tests and 12 Chromium workflows passed with disposable PostgreSQL 17.10. Tests used accelerated deadlines. A cashier was denied administrator access. Two concurrent reviewers produced one accepted note and one stale revision. Retry with the same key produced no duplicate. A ₹200 escalated balance fell to ₹100 on partial collection and cleared on final collection.
- Reconciliation matched 147 invoices and receipts, ₹22,507.50 gross, with zero cash, allocation, stock and pickup discrepancies. Restart, stopped-cluster physical recovery and independent logical restore passed. Both restored controls matched watermark 274. Live recovery with in-flight transactions remains untested.
- Short bursts across four synthetic sessions measured the following server times. The build ran concurrently. At 100 requests checkout p95 rose from 190 ms in the last release to 406 ms. The cause is unconfirmed. These bursts cannot establish sustained capacity.

| Concurrent requests | Search p95 | Checkout p95 | Errors |
|---|---:|---:|---:|
| 4 | 14 ms | 15 ms | 0 |
| 25 | 42 ms | 71 ms | 0 |
| 100 | 109 ms | 406 ms | 0 |

### Release limits

The web, server and Android Hermes development bundles passed digest validation. The Docker image build failed because Docker Engine is unavailable in the workspace. No signed mobile installer, staging deployment, paid provisioning or production operation was completed. Production identity, offline billing, split payments, cancellations and integrations remain open.

See evidence/verify-816.txt, evidence/upgrade-816.txt and evidence/build-816.txt. Deliberate transaction failures and worker termination exercise recovery. The full gate register is in docs/backend/progress.md and docs/ops/release-status.md.

Extract to a fresh private folder on Windows. Preserve the previous installation, hidden files and volumes. Read WINDOWS-START-HERE.txt and run Verify-Docker.cmd for an isolated rehearsal. See docs/employee-guide.md and docs/administrator.md.
