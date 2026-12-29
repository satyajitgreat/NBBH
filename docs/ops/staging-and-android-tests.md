# Android, email and staging evidence

Run the local tests against disposable data. Use the matching 9.38.0 clients and API through migration 126. The isolated Docker harness runs the staging edge test and separate Lightsail and ECS production configuration tests against loopback fixtures. The following checks do not authorize deployment or sending invitations.

## Reproduce the checks

| Check | Command | What to verify |
|---|---|---|
| Restart controls | `node --test tests/counter-restart.mjs` | The SecureStore test double requires the biometric option. A failed prompt, interrupted setup, wrong ID, wrong origin, stale cursor or logout denies access. A local restart has no bearer token. |
| Expo preview | From apps/mobile run `node ../../scripts/check-locks.mjs .`, `npm ci`, `node ../../scripts/verify-android-config.mjs`, then `npx --no-install tsc --noEmit` | Check the generated preview and production packages, separate channel hosts, biometric permissions, disabled Android backup, SQLCipher Gradle setting, HTTPS requirement and disabled OTA. |
| Native database | From the root run `bash scripts/test-native-ledger.sh` on Linux with GCC, libssl-dev, Python 3.11+ and Node 24 after installing mobile dependencies | Compile the SQLCipher source from the installed Expo SQLite package. A disposable database is opened by separate processes before and after a simulated crash. The test uses the same table definitions, receipt and ledger statements as the app. |
| SES CLI | `node --test tests/ses-transport.mjs` with AWS CLI v2 installed | Only the temporary loopback endpoint sees the synthetic message. It must receive exactly one accepted submission and one rejected submission. Temporary input must be absent after both. |
| Hosted routing | `bash scripts/test-staging-container.sh` with Docker | Build the test image, then start it with external networking disabled. The database, staff and guest names resolve to loopback. Test Caddy with locally issued TLS, actual Next.js builds, the staging API, PostgreSQL over TLS and a simulated mailbox. |

The isolated Caddy test uses the deployment routes with local test certificates and automatic HTTP redirects disabled. The health check in scripts/lightsail.mjs also verifies the staff and guest homepages, cache headers, content policy and unauthenticated API responses. Never override DNS to direct live staff or guest traffic at a test instance.

## Physical Android acceptance still required

Use a dedicated phone with the assigned operator's biometrics, a signed preview build, an approved test host and synthetic records. Record app build, Android version, reviewer, masked allocation reference, pre-test sequence and post-test sequence. Exclude passwords, key material, raw receipt records and biometric data.

1. Open a shift, reserve two loose products and a sealed bag, and enable biometric restart. Sell only part of the bag while disconnected. Record the provisional number and the remaining physical copies.
2. Stop and reopen the app with connectivity still off. Cancel the prompt and confirm no ledger is visible. Attempt a different staff ID and confirm access is refused. Use the original ID and enrolled biometric and compare the saved queue, cash and bag balances. No online functions should be available in the local session.
3. Upgrade the same package in place using the same signing identity while the queue is pending. Preserve all app data. Repeat the unlock, check the same receipt number and make another sale only if the lease is still valid.
4. Reconnect with MFA. Interrupt an acknowledgement, reconnect and sync again. Verify one invoice per intent, one local receipt per number and a matching drawer count. Compare the returned inventory and ledger before closing the shift.
5. On a separate disposable allocation, test expiry, biometric invalidation and revocation. Preserve inaccessible evidence and follow [supervised recovery](recovery-and-access.md). Do not reset a device to clear pending sales.

## Controlled delivery and staging still required

Use an approved staging target and an operator account with the required SES permissions. Confirm the sender identity and controlled mailbox, region, release manifest and deployment approvals. Keep temporary CLI inputs on a private, RAM-backed directory with owner-only access. The CLI helper removes its input after completion. Inspect interrupted sends for unresolved attempts before retrying.

Follow the [staging runbook](../V9_DEPLOYMENT_GUIDE.md) for bootstrap and an explicitly approved invitation. Record only invitation ID, delivery ID, status and timestamps. Confirm mailbox receipt and activation, verify that replacement invalidates the old link, check a controlled bounce against its delivery ID and confirm revocation ends both sessions and offline access on reconnect. A provider success response alone does not establish delivery. Validate public DNS, certificate chain, secure cookies, managed database permissions, rollback and reconciliation on the actual staging environment.

