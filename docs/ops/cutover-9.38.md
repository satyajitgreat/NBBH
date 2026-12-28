# V9.38 production controls · HOLD

The current contract is API 9.38.0 with SQL 001–125. Migration 125 adds immutable school quotations. Rebuild the API and clients together for the new contract fingerprint and include the quotation archive in recovery checks. Keep existing device ledgers, browser sessions, pending commands and original evidence. No hosted environment has been accepted.

## Release preparation

1. Use a clean reviewed revision. Build all six services from it. The build passes the full Git revision to backend images as NBBH_RELEASE. The host must have the matching checkout, contract and ordered SQL files. Validate the release manifest against this checkout. Old images without a matching embedded revision cannot start against the Lightsail production profile.
2. Retain the staging rehearsal and all three independent production approvals in the [deployment guide](../V9_DEPLOYMENT_GUIDE.md). Use the approved Lightsail target in Mumbai, separate nbbh.shop and staff.nbbh.shop hosts, verified database TLS, and separate app, migration and read-only report users. The GCE socket approval is separate. Never copy its credentials into the Lightsail profile.
3. The platform custodian provides a read-only file at `/etc/nbbh/production/releases/ID/approved` containing one line with five space-separated values in this order — `lightsail nbbh.shop DB_HOST ID GIT_SHA`. Substitute the exact approved hostname, release ID and 40-character revision. Compose supplies NBBH_RELEASE_ID and mounts the file at `/run/secrets/production_approval` only for services requiring database access. The marker alone cannot authorize deployment.
4. On a fresh database, the report schema must already exist before cutover. Provision an isolated empty target with an independently approved migration job using the scoped migration identity. Do not seed production. Confirm role grants, the migration ledger and approved opening balances before attempting the first close. An existing database must support the candidate report before migration. Stop if it does not.
5. On the approved operator host, use the same runtime settings and read-only mounted secrets for invitation tooling. Use the app role and a verified sender under nbbh.shop. Each SES send requires the exact APPROVED_INVITE. A failed or uncertain response requires delivery review before any retry. Verify expiry, revocation, bounce and fresh activation with real mail before release.

## Capture and review

Pause writes, device sync and background posting after all queues drain. Keep the freeze until final comparison and health checks. The report uses a repeatable-read snapshot. It cannot hold a database-wide freeze across independent processes.

Stop the production Compose ingress, API, worker and report services before capture. The production report rejects outstanding application and migration database sessions. Disable other writers outside this single Compose project separately. The deployment command creates /etc/nbbh/production/deployment.lock, stops the services, checks for running writers before and after the comparisons, and keeps the lock through health and ingress verification. On failure, keep external traffic paused. Confirm no deployment is active, inspect the database and service states, resolve any failed migration and obtain fresh approval before removing the empty lock directory for a retry.

Recovery digest v4 covers 86 tables, including child handovers, the customer and supplier masters, publisher profiles, approved history, batches, decisions and service gate state and history. Regenerate both sides of recovery comparisons and capture fresh signed evidence. An earlier report cannot authorize the revised candidate.

Use the approved, signature-verified report image and the reviewed production Compose environment. Store the result under the release evidence directory with restrictive permissions and a new filename. Never overwrite a prior signed result.

```bash
set -euo pipefail
umask 077
set -C
docker compose -f compose.production.yml run --rm --no-deps -T report scripts/reconcile.mjs --cutover > "$EVIDENCE_DIR/close.json"
sha256sum "$EVIDENCE_DIR/close.json"
```

A nonzero exit or missing report stops promotion. Inspect the blocked list. The normal maintenance report remains available while operations are open. Its success cannot authorize a switch.

| Finding | Required follow-up |
|---|---|
| consistency | Run the ordinary report. Investigate drift, pending work and ledger mismatches. Never edit immutable records to clear a report. |
| bank or unresolved supplier entries | Reconcile bank debits, supplier payments and statement totals. |
| dockClear, returnsClear or handoverComplete | Resolve carton checks, missing or quarantined copies, inspection, school receipts, rejected transfers and replacement obligations. |
| open grants, quarantined grants or offline conflicts | Restore and sync, resolve under supervision, then close allocations. Do not discard a device queue. |
| open or unsigned shifts and investigations | Count, investigate and obtain independent sign-off. Closed but uncounted shifts remain open for this gate. |
| disputes, refunds, protected holds, UPI claims and payment reviews | Review the latest evidence, including batch members and escalations. Obtain independent decisions and payout proof. Do not infer payment from a claim. |

If every shipment counter is exactly zero, noShipments is true. The cutover gate requires an explicit accounting observation of `No school shipments at cutoff`. This records an empty scope without claiming successful school delivery. The standalone --require-school-clear exercise continues to require real handover activity.

## Bind the result to the release

Include the exact report bytes as a manifest check with id `cutover`, role `accounting`, status `PASS`, its relative path, SHA-256 digest, expected result, observed result and timestamp copied from cutoff. The measurement must be less than one hour old, no later than each signature and from the exact production database host, release and revision. Obtain technical, operator and accounting signatures over the final manifest and pin the approved manifest digest. A changed file, stale snapshot or mismatch in the local contract or SQL ledger blocks promotion.

The host compares a fresh read-only report against the signed result before migration and again afterward, before starting services. Rollback compares once and skips migration. If the second comparison fails, keep writes frozen and investigate the migrated state. No automatic downgrade occurs. Capture and approve new evidence after any relevant change. Verify ingress, identity, alarms, backups, document retrieval and independent recovery before reopening.

## Notification custody

The operator relay uses separate HTTPS origins and tokens for alert and archive. For production the protected audit_receivers file must additionally contain environment set to production and releaseId equal to NBBH_RELEASE_ID. Each independent receiver uses NBBH_INBOX_ENV=production for ingestion and verification with a separate private directory and credential. Staging is the receiver default. Never reuse a staging archive. Verify acknowledgements, duplicate handling and delivery to actual on-call staff. Local receipt verification alone cannot establish independent retention.

## Local verification

Run Node 24 with scripts/check-handoff.mjs and the release, v9, handoff and cutover tests. CI uses a disposable seeded database for tests/cutover-db.mjs. The isolated hosting rehearsal runs a real loopback TLS database with synthetic identities, random credentials and no public interface. The production-labelled fixture cannot contact a cloud provider. Rehearse staging and production using scripts/test-staging-container.sh on an isolated Docker host. Keep production on HOLD pending actual external acceptance.
