# NAVIN BHARATI BOOK HOUSE ERP V8
## 23 December 2026 · Partial paid pickups

**Production decision — HOLD.** Use synthetic data only. The local v1.4.0-local bundles were built from revision 6ba1b495cb1917ae09e1f9dcebf1916f0361643a. The later documentation commit includes the verification evidence. API contract 8.1.4 retains 72 operations across 69 paths.

### New counter workflow

The web handover desk can issue some loose copies or whole sealed bags and retain the rest. Each successful partial issue produces a fresh customer code. Rechecking a used code shows its original visit and cannot release more goods. The remaining prepaid value stays in advances until issue. Cashiers can check the current balance and reserved quantities in Paid pickups and on the receipt PDF. The administrator’s workbook includes a Pickup releases sheet.

For four prepaid ₹100 copies, the test produced the following results.

| Event | Physical copies issued this visit | Still held | Outstanding advance | Cumulative receipts |
|---|---:|---:|---:|---:|
| Payment | 0 | 4 | ₹400 | 1 |
| Two staff submitted the same one-copy release | 1 | 3 | ₹300 | 1 |
| Old code checked again | 0 | 3 | ₹300 | 1 |
| Final collection with the next code | 3 | 0 | ₹0 | 1 |

The new flow keeps each sealed bag together. Staff can defer that bag to another visit. Earlier reservations lack per-line cost records and remain full-pickup only. This avoids reconstructing historical costs from current prices. Backorders, partial refunds on outstanding invoices, cancellations before issue and timed escalation remain open.

### Evidence

- 53 automated checks and 10 Chromium checks passed. The suite covered invalid lines, over-release, concurrent issue, replay, whole-bag enforcement, receipt redaction, Excel visit totals and injected transaction failures.
- Migration 007 applied to an isolated copy of the previous 142-invoice database. The reconciliation output matched the previous revision.
- The new test run reconciled 143 invoices and receipts with ₹22,007.50 gross collections. Stock, issue, price, journal and cash discrepancy counts were zero. The restart check and separate physical and logical recovery drills passed. Both restored datasets matched the control totals at watermark 255.
- Short bursts across four synthetic sessions returned zero errors at 4, 25 and 100 concurrent requests. At 100, search p95 exceeded the proposed 300 ms target in the earlier run at 342 ms. The final run measured 215 ms for search and 193 ms for checkout. Variability remains unexplained. Sustained performance is unverified.
- Both web bundles, the server, the Android Hermes development export and manifest checksums passed local verification. The Docker image phase failed because the workspace lacks Docker Engine. A configuration check alone does not verify live containers. No signed mobile installer, staging deployment or production rollout was produced.

See evidence/verify-814.txt, evidence/load-first-814.txt, evidence/upgrade-814.txt and evidence/build-814.txt. The deliberate database errors and worker termination are recovery checks. The full open-gate register is in docs/backend/progress.md and docs/ops/release-status.md.

### Rehearse on Windows

Extract the archive to a private folder. Use Verify-Docker.cmd for the isolated rehearsal. Read WINDOWS-START-HERE.txt before starting a persistent installation. Preserve existing private .local credentials and back up volumes before migration. Use school and packer in separate browser profiles for the synthetic two-visit exercise. The employee and administrator guides are in docs.

Production identity, native device testing, offline billing, split tenders, integrations, deployment and target recovery gates remain incomplete. No live operations or paid provisioning were performed.
