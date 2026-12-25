# NAVIN BHARATI BOOK HOUSE ERP V8
## 23 December 2026 · Web checkout and pricing

**Decision — HOLD for production.** This update is for synthetic rehearsals. Application revision fc9fe794bd9d130ba1e6512d5acca8e309e17bef is the basis of the local v1.2.0-local build. Contract 8.1.2 has 68 operations across 65 paths. No production or paid operations were performed.

## V05 acceptance case

| Step | Result |
|---|---|
| Complete bag, ₹2,250 at 5% off | ₹2,137.50 due |
| Exclude Geography priced at ₹280 | ₹1,970 due, a net reduction of ₹167.50 |
| Complete the sale | One Geography copy returned to loose stock |
| Return Geography from a separate complete discounted bag | ₹266 refund approved against the original invoice |

Migration 005 creates the pricing history. Rates start at zero. One administrator proposes a change for a recipe and another decides. The checkout rejects a superseded rate. Review the sale again before collecting cash. Existing bag quotes from older versions also require fresh review.

The current rule applies to complete sealed bags at web checkout. Loose books and guest orders use their existing pricing. The Android counter still handles loose items only. Rates remain active until replaced. For repeated SKUs, refunds use invoice order and the original net value. The administrator guide describes these choices and rounding.

## Rehearsal

Run Verify-Docker.cmd in a fresh extracted folder for an isolated Docker check. For persistent local use, preserve the original .local credentials and back up the Docker volumes before upgrading. See WINDOWS-START-HERE.txt. The employee and administrator guides are in docs. The API contract is in packages/contracts/openapi.yaml.

## Remaining work

All development and deployment gates remain open in part. Production identity and device enrolment, offline stock control, split payments, deferred handover, advanced discounts, supplier exceptions, complete accounting and real device validation still need work. The current security checks cover selected authorization, stale changes and financial controls. A production security review is outstanding. See docs/backend/progress.md and docs/ops/release-status.md for the full register.

## Verification evidence

- 50 checks passed across the unit and release suite, PostgreSQL workflows and migration tests. Eight Chromium workflows passed. Concurrent approval and rejection allowed exactly one decision. The database rejected a later edit to the approved rule.
- 139 invoices and 139 receipts reconciled at ₹20,407.50 gross billed. The price, refund journal, inventory, cash and transfer checks reported zero discrepancies. Both a physical copy and a logical restore into a separate cluster reproduced the measured totals at watermark 231.
- A separate test sale retried the checkout, closed the drawer and retained exactly one receipt across a full service restart.
- Short bursts at 4, 25 and 100 concurrent requests across four synthetic sessions returned no errors. At 100, search p95 was 217 ms and checkout p95 was 198 ms. Sustained load and real terminal behavior remain unverified.
- The server, both websites and Android Hermes development export were built and their manifest hashes verified. These are unsigned local bundles. The Docker image stage failed because Docker Engine was unavailable here. No APK, AAB, iOS app, staging deployment or live rollout was produced.

See evidence/verify-812.txt and evidence/build-812.txt in the source package. The forced database error and worker termination are intentional recovery checks.
