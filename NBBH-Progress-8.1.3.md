# NAVIN BHARATI BOOK HOUSE ERP V8
## 23 December 2026 · Separate counter handover

**Production decision — HOLD.** Use generated transactions only. The v1.3.0-local bundles were built from fc53256dd62717c452a0ed57689f9be13cb3c26d. Contract 8.1.3 contains 72 operations on 69 paths. The documentation commit follows the tested application revision.

### Workflow delivered

Web checkout still defaults to immediate handover. A cashier can now collect cash and reserve the entire in-stock invoice for a different employee. Loose titles and sealed bags can share one invoice. The packer or warehouse employee verifies the customer code and the physical items at the same location. Only the first confirmed release consumes the reservation. An excluded item returns to loose stock and carries no pickup entitlement.

The customer code appears once and its digest is stored. The original cashier can replace it with a recorded reason. A replacement invalidates the old code. Command recovery omits the code. Codes never appear in PDFs or the finance workbook. See docs/employee-guide.md for the counter steps and docs/administrator.md for reconciliation.

### V04 last-copy check

| Checkpoint | Physical copies | Available copies |
|---|---:|---:|
| Before payment | 1 | 1 |
| Paid and reserved | 1 | 0 |
| First confirmed issue | 0 | 0 |
| Duplicate scan | 0 | 0 |

Two concurrent releases returned the same issue timestamp. Only one stock movement and one sales posting occurred. A forced database failure during issue left the reservation intact and no issue journal behind. The tests also checked a stale version, an invalidated code, cashier self-release, a wrong-location scan and a return before collection. The Excel export showed the reserved invoice before handover and the issued items afterwards.

### Verification and limitations

- 52 automated tests and nine Chromium workflows passed on synthetic data. The deliberate database exceptions and worker termination in evidence/verify-813.txt exercise recovery.
- 142 invoices matched 142 receipts. Gross collections were ₹21,507.50. The measured inventory, pickup, cash and journal discrepancies were zero.
- The restart test retained one sale after a checkout retry. Physical recovery and a logical restore into an independently initialized PostgreSQL cluster reproduced the full workload control totals at watermark 251.
- Short bursts of 4, 25 and 100 concurrent requests across four synthetic sessions had zero errors. At 100, search p95 was 171 ms and checkout p95 was 158 ms. Sustained device load remains unverified.
- The server, both websites and Android Hermes development bundle passed checksum verification. The server package includes migration 006. The image phase stopped because Docker Engine was unavailable here. Windows startup, hosted CI and staging remain unverified. No signed installer or production deployment was produced.
- Separate counter handover releases the full invoice in one step. Backorders, partial POS pickups, timed escalation and cancellation before issue remain open. The Android development client still uses immediate checkout. Production identity, offline controls, split tenders, provider integration and the wider release gates remain incomplete. See docs/backend/progress.md and docs/ops/release-status.md.

### Windows rehearsal

Extract into a fresh private folder and run Verify-Docker.cmd with Docker Desktop in Linux mode. After that isolated test passes, follow WINDOWS-START-HERE.txt for the persistent environment. Back up previous volumes and keep the original .local credentials before applying migrations. For the new workflow use the synthetic school and packer accounts in separate browser profiles. No paid provisioning or live production action was taken.
