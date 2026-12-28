# Recovery runbook

Keep writes paused during cutover. Record the last committed watermark, pending payments, receipts, device queues, object versions and inventory controls. Establish recovery objectives and custodians before go-live. [Lightsail automatic history](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html) covers seven days. The existing RDS profile requests 35 days and deletion protection. Require explicit acceptance of any change. Daily copies cannot provide continuous point-in-time recovery.

On a separate approved backup host use a private PostgreSQL service definition with verify-full, scoped credentials, an independent account bucket with versioning, retention and restricted deletion, and an offline age private key. Set PGSERVICE, AGE_RECIPIENT and AWS_PROFILE. Create /var/lib/nbbh-backups/staging owned by the backup account with mode 0700. Schedule `bash scripts/v9-backup-watch.sh staging run BUCKET` daily and before migrations from the release directory. It runs v9-backup.sh, verifies the re-downloaded ciphertext and replaces a local success timestamp atomically. From the same account run `bash scripts/v9-backup-watch.sh staging check` hourly, without cloud or database credentials. Provision /etc/nbbh/staging/alert.curl on the backup host for the approved HTTPS channel. Use corresponding production paths only after release approval. The local freshness signal goes overdue after 26 hours. Set independent job failure and host heartbeat alarms as well. The marker proves the wrapper finished at that time. Verify retention, key access and restoration separately. Record the emitted object key in independent evidence. Monitor failures, backup age, retention and key rotation. Keep versioned document copies and their manifest independently. This script covers PostgreSQL only.

Restore only to an empty isolated local cluster with a dedicated nbbh role and no external effects. Set RECOVERY_PORT, AGE_IDENTITY and a read-only AWS_PROFILE. Run bash scripts/v9-restore.sh BUCKET KEY. It checks the encrypted object digest, creates a fresh nbbh_recovery database, restores transactionally and runs reconciliation. A failed restore needs investigation and a fresh isolated target. Preserve evidence.

Compare restored controls to the exact source watermark, restore document versions separately, exercise worker recovery in isolation and measure time and data loss. Verify receipts, ledger, advances, allocations, outbox and physical custody. Reconcile all later writes before business sign-off. Never overwrite live transactions. Managed failover, independent copy restoration and document recovery remain unverified.

## Local interruption checks for 9.37

Use disposable, offline Linux workspaces with the matching database client. Start each drill with a fresh database. The [validation guide](ops/external-validation.md) covers the commands and their boundaries.

- During checkout before commit, recovery must find no invoice, receipt, journal or inventory change. Retry the original intent and command key.
- After commit, check the command result first. Replaying the same key must return the existing receipt and invoice. Compare net till cash and stock, then drain outstanding work.
- Restore the live snapshot and replay archived WAL to the named point on separate copies. Verify the receipt sets and the absence of transactions outside each watermark.
- Before reopening, compare payment evidence, unapplied credits, unsettled cash proof, offline allocations and unresolved holds to the preserved operator register. An unresolved external payment needs independent verification even if the ledger balances.

Apply the [incident stop](ops/incidents.md) before maintenance. A restored database can predate a pause. Keep clients isolated until the restored operating mode, migration signature, offline device inventory, provider evidence and journal sequences have been rechecked. A prior image with a different ledger digest fails startup. Use a compatible release or a tested forward repair. Replaying a database snapshot alone cannot restore disconnected queues or external documents.

## Route agreement and identity files

The route workflows retain document fingerprints in the database. Preserve original file bytes separately in a restricted, versioned archive. For each approved snapshot use a dedicated read-only directory containing evidence files, without symlinks, hard links or empty files. Compare matching database and file watermarks. Run `node scripts/document-check.mjs /absolute/path/to/snapshot` with the approved report role or an isolated recovery connection. The command reads the route checks and agreements and hashes files locally. Retain the resulting manifest digest with the backup evidence outside the backup host. Repeated references can share the same original bytes.

For a restore supply both NBBH_RESTORED_DOCUMENTS and NBBH_EXPECTED_DOCUMENT_MANIFEST to the restore script. It first reconciles PostgreSQL and then checks file contents against both the restored references and the saved manifest. Without those settings the result covers only the database. Missing files, older references without fingerprints and a changed manifest fail verification. An empty set of references cannot prove a document restore. Review additional files before accepting the source manifest. The check covers contents and references, not names, authenticity of signatures, archive access permissions or retention history. Test other document categories separately.

## Comparing financial records after recovery

Capture source controls with the matching report build and `NBBH_RECOVERY_CONTROLS=1 node scripts/reconcile.mjs` during an approved write freeze. Require a successful report and preserve its controlDigest, timestamp, receipt count, movement watermark, database revision and backup key in independent restricted evidence. Keep writers and maintenance stopped through the backup, or use a source copy at exactly the same recovery point. A report captured during concurrent posting can represent a different point. Run this additional scan during a planned window.

Set `NBBH_SOURCE_CONTROL_SHA256` to that 64-character lowercase controlDigest on the isolated recovery host before running v9-restore.sh. An invalid value or mismatch stops verification. Without the source digest the script prints a warning and a new comparison value. That run cannot prove equivalence. Elapsed milliseconds include retrieval, database creation, restoration, reconciliation and any document check. Record provisioning and business reopening times separately.

The comparison includes stable reconciliation fields plus ordered row hashes of 86 tables covering child handovers, trade invoices, customer receipts and credit allocations, return decisions, bank matching and corrections, supplier payments and bank reviews, as well as saved statement snapshots and reviews, offline grants and sales, counter claims, inspections, payment proofs, receipt tenders, disputes, receipts, invoices, journals, stock movements, school orders, family access requests, decisions and redemptions, callback evidence, conflicts, payment decisions and batches, guest refunds, counter returns and exchange postings. A pending assisted access review blocks strict close. A mismatch in custody or approval history fails ordinary reconciliation. The three overdue counts depend on the clock. Review those counts separately on both reports. The digest excludes those counts and is not a full database or document checksum. Use matching application, schema and PostgreSQL versions. The expanded recovery scope changes the comparison value. Retain older source records with the matching verifier and generate fresh source evidence before a new drill. Preserve independent archive integrity and document evidence. Compare the last known live receipts and watermark to the recovery point and investigate all later transactions even when these checks pass.

## Encrypted agreement and identity snapshot

Use Linux with age, GNU tar, Python 3, Node and the release dependencies. Start with a frozen, private evidence tree containing only approved files. Use the dedicated report role at the same database recovery point. Set the recipient public key in AGE_RECIPIENT. Keep the decryption identity off the backup host. Use an absolute source path and a new directory under a protected parent outside the source.

```sh
bash scripts/document-archive.sh seal /private/frozen-evidence /private/new-export
```

This compares the source documents against the database before and after encryption. Record both output lines in independently protected evidence. The first contains the manifest and counts, the second is the ciphertext checksum. Retain documents.tar.age separately with versioning, the paired database archive key and the recovery point. The script creates a local archive. It does not transfer it to independent storage.

On the isolated restored database set APP_ENV=recovery and DATABASE_URL for the loopback recovery database. Set AGE_IDENTITY to the private key file, NBBH_DOCUMENT_ARCHIVE_SHA256 to the approved ciphertext checksum and NBBH_EXPECTED_DOCUMENT_MANIFEST to the source manifest. Use an empty private parent with free space for the full snapshot and a new target name.

```sh
bash scripts/document-archive.sh restore /private/incoming/documents.tar.age /private/restored-evidence
```

A successful exit requires an exact encrypted object, authenticated decryption, safe extraction and a matching database manifest. The extractor accepts ordinary files and folders only and never restores archived ownership. Keep failed or interrupted directories quarantined and retry with a new directory. Never merge into an existing store. Verify approved names and custody separately. The manifest covers database links and content, while the archive checksum binds the tree and names. Use the database-only restore first for this separate workflow. Retain both successful reports before declaring evidence restored.
