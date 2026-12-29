# NBBH on Google Compute Engine

**Prepared for review. Public launch and spending are on hold.** This is a single-server pilot for families at `nbbh.shop` and staff at `staff.nbbh.shop`. There is no automated cloud deployment on push. The GitHub rehearsal uses a disposable runner, local containers and synthetic data. It needs no Google credentials. It does not issue live certificates.

## Review without cloud access

Run the following from a clean checkout with Node.js. The arguments below are fictitious test inputs. No project, size, retention policy, region or budget has been selected.

```sh
node scripts/gce-plan.mjs example-erp asia-south1-a e2-standard-2 80 7
```

This only prints a proposed set of commands. Never pipe the output to a shell. Running the printed commands would change cloud resources and can cost money. Keep the final HTTP and HTTPS rule separate. The generator checks input syntax only. Check the project, region, quota, IP range, availability, storage location, snapshot retention and names against the actual environment before provisioning.

The plan uses a dedicated network, IAP for SSH, OS Login, a static IP, a protected boot disk and a daily snapshot schedule. No service account is attached to the VM. PostgreSQL 16 listens only on a shared Unix socket. Separate credentials limit the app, migration and reporting roles. Caddy is the only public container. A single VM and disk are a common point of failure. There is no automatic failover, managed point-in-time recovery or external monitoring in this plan.

## Conditions for provisioning

- Obtain the owner's explicit project, spending and launch decisions. Review existing cloud workloads and any effect of reactivating billing. Estimate compute, disk, snapshots, public IP, egress, logs and recovery costs. Configure notifications and agree on who responds to an overrun.
- Agree on recovery time, acceptable data loss and data location. Assign limited provisioning, OS Login and IAP permissions to named operators. Restrict access to snapshots, which contain the database and secrets. Keep a separately encrypted, access-controlled recovery copy off the VM.
- Review the [Compute Engine creation options](https://cloud.google.com/sdk/gcloud/reference/compute/instances/create), [IAP access](https://cloud.google.com/iap/docs/using-tcp-forwarding) and [scheduled snapshots](https://cloud.google.com/compute/docs/disks/scheduled-snapshots). Check API availability and network policy first. Do not enable a service or change billing as part of a rehearsal.
- Use a dedicated, patched Debian host with sufficient memory for builds, space for images, dumps and a second database, [Docker Engine and the Compose plugin](https://docs.docker.com/engine/install/debian/), Git, Bash, OpenSSL, flock, curl and a synchronised clock. Keep public ports closed. Confirm you can recover administrative access over IAP.

## Private installation after approval

Use a root-owned checkout of the reviewed commit. Confirm the exact 40-character SHA against the green GitHub checks. Do not copy a training volume, local environment files, staff logins or a test MFA key. The source ZIP is for inspection. The release script checks Git history, the working tree and the pinned SHA.

```sh
sudo git clone https://github.com/satyajitgreat/NBBH.git /opt/nbbh
cd /opt/nbbh
sudo git checkout --detach "$REVIEWED_SHA"
sudo bash scripts/gce.sh prepare "$REVIEWED_SHA"
sudo bash scripts/gce.sh restore-check
```

Set `REVIEWED_SHA` before use. On upgrades, fetch the approved revision in the existing checkout during a maintenance window. Preparation builds images, creates or reuses credentials, stops writers and Caddy, takes a pre-migration dump and applies migrations without sample data. It checks reconciliation and private service health before recording readiness. An interrupted preparation must be investigated before retry. Do not regenerate credentials on a populated volume.

The restore drill restores a fresh logical dump into a separate database, compares every migration name and hash plus physical and supplier bank controls, checks for inconsistent counts and invalid bank records, and drops only the successful drill copy. Check 126 migrations for V9.38.0. Inspect all control differences, disk use and failed drills. Public startup checks both preparation and restore records for the same SHA. These checks cannot establish that off-host backups work. Restore an independent backup on an isolated host and verify inventory, journal, staff MFA, receipts and bank controls before cutover.

Keep `/var/lib/nbbh/secrets` and `/var/lib/nbbh/before-*.dump` private. Preserve the original MFA key in the protected recovery set. Pre-migration dumps alone cannot recover later transactions. Arrange recurring encrypted backups, retention and capacity alerts. Monitor external HTTPS, service health, worker delays, reconciliation, certificate renewal and snapshot success.

## Staff invitation process

After a verified staff HTTPS route is available, provision the first approved administrator on an empty installation. Set the variables to the approved staff ID and work address. Record the returned invitation ID in `INVITE_ID` and independently check the recipient.

```sh
sudo bash scripts/gce.sh invite bootstrap "$ADMIN_ID" "$WORK_EMAIL" shop
sudo APPROVED_INVITE="$INVITE_ID" bash scripts/gce.sh invite handoff "$INVITE_ID"
```

Handoff returns a delivery reference. A private file at `/run/nbbh/handoff/<reference>.txt` contains the recipient and activation link. The operator must deliver it over a verified private channel, remove the temporary file promptly and confirm activation. No email service is configured by this step. Never paste links in support logs. The link expires after 30 minutes. Enrol the authenticator, invite a second independent administrator through Staff access, then use the same reviewed handoff for each queued invitation. Confirm role and campus separation before releasing any records. Keep family intake paused until staffing and booklists are verified.

## Freeze and independently review the cutoff

After the restore check, pause every external writer and device. Run `sudo bash scripts/gce.sh close "$REVIEWED_SHA"`. This stops the proxy, API, worker and report service. It leaves them stopped while the operator reviews the private file under /var/lib/nbbh. Retain that exact file and its printed SHA-256 separately. A failed close requires investigation and a new capture. Never modify a report to clear an exception.

Have accounting independently verify the digest, outstanding transactions, physical controls and any empty shipment scope against the frozen records. Obtain the required release approvals. Set `APPROVED_CLOSE_SHA256` from the independently approved record. Run `sudo APPROVED_CLOSE_SHA256="$APPROVED_CLOSE_SHA256" bash scripts/gce.sh check-close "$REVIEWED_SHA"` while still private. It verifies the original bytes and compares a fresh strict close for the same PostgreSQL cluster, revision, business digest and physical counts. Both snapshots must be less than one hour old. The socket pilot relies on an operator-supplied digest and cannot authenticate a reviewer's identity. It does not replace signed release evidence or independent approval.

## Public cutover after a separate launch decision

1. Record the prior Hostinger zone, TTLs and rollback values. Verify the allocated IP against the intended VM. Check conflicting A, AAAA, CNAME and CAA entries. Update only the apex and `staff` records to route to the verified static address. Preserve mail, verification and unrelated records.
2. Check public resolution for both names. Allow only TCP 80 and 443 to the web target using the separately reviewed firewall rule. Keep SSH on IAP and every backend port private.
3. From the reviewed checkout run `sudo APPROVED_CLOSE_SHA256="$APPROVED_CLOSE_SHA256" bash scripts/gce.sh publish "$REVIEWED_SHA" nbbh.shop`. Publication repeats the comparison and consumes the close before restarting services. Capture and approve a new close if startup fails. Verify both certificates, redirects and host separation from outside the VM. A failed launch attempts to stop Caddy. Confirm that it stopped. Close the public rule and investigate immediately if either route is unsafe.
4. Verify activation, MFA, school isolation, family consent, pickup, real phone QR scans, seals, rejected deliveries, replacement receipts and finance controls before admitting families. Confirm rollback and incident ownership. Use independently checked opening stock and approved business data.

## Recovery

On failure, block new traffic, stop writers, preserve logs and capture the current database for comparison. Restore the previous DNS records when appropriate. Never use a volume deletion or ledger edit to clear an error. Restore the last verified backup, matching keys and compatible application revision in isolation. Reconcile every transaction since that backup with the warehouse and accounts team. Repeat private preparation, recovery and readiness checks before reopening. Rolling back code alone can break compatibility with a newer database.
