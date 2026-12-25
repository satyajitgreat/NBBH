# NAVIN BHARATI BOOK HOUSE ERP V8
## HOLD for production · 22 December 2026

Use only synthetic data. The local build v1.1.0-local uses API contract 8.1.1. Tested source revision 72e6cc39f414cff1621a02d938f75cabd3978aaa. The accompanying documentation and log update follows that revision. No production operations, paid provisioning or external messages took place.

## What changed

- The contract now covers 65 operations across 63 paths. Request examples, a local mock, generated client and selected response validations are included.
- Purchasing supports independent approval, partial delivery and invoice matching. In the test, 140 of 150 copies kept the invoice disputed. The last 10 triggered one payable. Replaying the receipt left it unchanged.
- Independent transfer receipt of 98 out of 100 left two units in transit. Blind counts preserve the first count and require a different reviewer for discrepancies. A movement during counting invalidates the cutoff.
- An administrator can pause intake for a single school. Staff can propose removals or refresh prices. Families see the change and must accept the new quote before approval. Editing an unpaid approved request frees the original stock hold.
- Migration 004 asks families to reconfirm older submitted and claimed requests. A PostgreSQL fixture starting at schema 002 verified both transitions, retained approved and funded states, preserved the journal amount and created no historical consent.

## Observed results

| Check | Outcome |
|---|---|
| Disposable PostgreSQL 17.10 and Node tests | 29 unit and release checks, 12 ERP tests and 6 warehouse, consent and upgrade tests passed |
| Chromium | Seven workflows passed, including lost checkout response, school revisions, dispatch and blind count |
| Short bursts across four synthetic sessions | Zero errors at 4, 25 and 100 concurrent requests. At 100, search p95 was 99 ms and checkout p95 was 212 ms |
| Reconciliation | 137 invoices, 137 receipts and ₹16,300 billed. Cash and journal cash matched. No outstanding mismatch in the measured controls |
| Recovery | Stopped test cluster copied and started in isolation. Control totals matched at watermark 215. The measured restore step took 799 ms |
| Local build | Both Next.js bundles, server, Android Hermes export and two CycloneDX inventories completed. Image stage failed because Docker Engine was unavailable |

The recovery exercise used a stopped synthetic dataset. Online backup, point-in-time recovery, sustained load, real terminals and production recovery objectives remain unverified. The deliberate journal error and worker termination in evidence/verify-811.txt are failure-injection checks. See evidence/build-811.txt and evidence/doctor-811.txt. Earlier logs and audit snapshots describe previous runs.

## Open gates

- G0–G3 remain partial. Complete response schemas, production identities, MFA, device controls, full supplier exception handling, catalogue administration, refunds and assisted recovery remain open.
- G4–G6 remain partial. Offline allocation, device restart evidence, full accounting controls, sustained performance and external integration verification remain open. Keep payment providers, OCR and AI integrations disabled.
- D0–D6 remain open. Docker and Terraform were unavailable in this workspace. Windows startup and volume persistence need execution on Docker Desktop. No signed APK, AAB, iOS binary or container image was produced. No staging deployment, smoke test, staging reconciliation or rollback was established for this revision. No approved target or previous deployed release was available.

See docs/backend/progress.md for the working register, docs/ops for release and recovery procedures, docs/employee-guide.md and docs/administrator.md for operating steps, and packages/contracts/openapi.yaml for the API.

## Windows rehearsal

Read WINDOWS-START-HERE.txt before running Start-NBBH.cmd. If upgrading an existing rehearsal, stop the old services and preserve the original folder, private .local files and Docker volumes together. Back them up before applying migrations. A new folder cannot recreate an existing volume's password. Never delete the volume to fix a startup failure.
