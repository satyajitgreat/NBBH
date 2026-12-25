# Rehearsal incident procedures

| Observation | Immediate action | Verification and escalation |
|---|---|---|
| Failed health or interrupted database | Stop billing. Keep every device and original command. For local rehearsal restart the same directory with ./ops up --env local | Request /readyz. Technical lead checks schema, original receipt and counts before any new write. Use cloud-release.md for failover |
| Missing response or uncertain tender | Do not collect again or issue a replacement sale. Reconnect the same identity and use Recover receipt | Confirm the original command and invoice. ADMIN checks receipt, stock, customer claim and bank evidence |
| UPI or invitation delay | UPI is disabled. Check [invitation status and recovery](recovery-and-access.md). Do not enter a claim as cash or share a login | Escalate to ADMIN. Confirm no automated sends and investigate any external evidence separately |
| Lost phone | Pause the affected shift, retain its allocations, and preserve pending documents. Isolate the device and disable staff access through the identity owner | Use [supervised recovery](recovery-and-access.md). Require independent review and keep disputed cases quarantined |
| Expired claim or hold | Refresh Orders. An expired claim returns to queue and unpaid holds release under the worker | Technical lead checks worker health and order version. Never re-create a funded order |
| Worker interruption | Stop intake if unresolved obligations grow. Restart against the same database and allow committed jobs to drain | For a configured isolated connection run node scripts/reconcile.mjs. Require pending and mismatch fields zero. Escalate persistent retries without deleting the outbox |
| Stock or journal difference | Stop affected writes immediately. Freeze movement watermark and retain bags, slips, receipts, cash, devices and queue | Follow [purchase and stock exceptions](purchasing-and-counts.md). Warehouse independently counts loose and sealed stock. ADMIN compares movements and journals. No automatic balancing |
| Compromised secret | Stop affected clients. Restrict access to the host and protect evidence | Security owner rotates credentials, revokes affected sessions and verifies reconnection before resuming. Do not replace a password file alone or include credentials in tickets |
| Event pause | There is no tested per-school pause control. Stop intake operationally. If integrity is uncertain stop the local stack and keep the data | Technical lead and operator jointly verify the recovery point and control totals. No production release is enabled |

## Backup and rollback rehearsal

Use only the stopped disposable database in .local/test. After a successful verification run ./ops restore-drill --env recovery --release v1.0.0. This takes a cold filesystem archive, unpacks into a fresh restricted directory, starts a separate server on 55433, runs a read-only comparison and stops it. Output must match the control file byte for byte. Protect drill data like the source. No provider, client or cloud application runs in recovery. Never apply this method to a live data directory. Production procedures require a separate backup account, encryption, object versions and point-in-time recovery as described in cloud-release.md.

There is no previous approved deployment. Do not run an automatic downgrade. Preserve the current database and keep intake stopped. With a future validated prior version, the rollback command checks target, task revision, evidence, approval and health. Keep incoming payment evidence and local commands. Verify reconciliation again before reopening.
