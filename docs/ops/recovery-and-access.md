# Offline restart, supervised recovery and invitation incidents

These are rehearsal procedures. Use synthetic records. No outside communication or deployment is part of the local test.

## Phone restarted without connectivity

1. Use an individually assigned phone with only the assigned operator enrolled for biometric unlock. While online, sign in with MFA, open the shift, reserve stock and select **Enable biometric restart on this phone**. Repeat for each new allocation. Sign-out removes restart permission.
2. On restart enter the same staff ID and select **Resume offline with biometrics**. Expect a local-only session. Match the grant ID, pending receipt numbers, copies and expiry against the counter record. A local unlock cannot open a new shift, make online sales, sync or release stock.
3. If a previous online sale is unresolved, the device clock regressed, the cursor differs, or protected storage cannot unlock, stop and retain the phone. Never clear app data, change the clock, disable the screen lock or reissue the last receipt. Escalate to the identity owner and till supervisor.
4. Expired allocations cannot issue new receipts. Sign in online as the original cashier and sync existing receipts before returning stock. A device without a connection cannot learn about revocation until it contacts the server. Isolate the device and physical stock immediately when reported missing.

## Missing or revoked phone

1. The duty administrator pauses the affected counter, opens Staff access and revokes the assigned employee with the incident reference. Refresh and check DISABLED and QUARANTINED. Record the allocation ID, shift, device, expiry, next receipt, sealed bag IDs, loose balances and last known custodian. Preserve the original encrypted queue and physical till sheet.
2. Secure the device and stop all billing on it. If it is still missing, do not mark it secured. Review cannot start before the lease expires in that case. Expiry by itself never releases stock. A lost phone can contain unsynced receipts. If the original receipt evidence is unavailable or disputed, leave quarantine in place and escalate to the business and accounts owners.
3. Match receipts already posted to the server. For a recovered phone, inspect **Recovery record** under Unsent offline receipts. Enter the original array of records starting at the displayed next receipt. Omit only earlier numbers proved posted. Keep the original timestamp precision. Each timestamp must be within the allocation window and at least as late as the previous sale. Never fabricate an ID, device timestamp, amount or quantity. Use an empty array only after independently establishing that every receipt has posted. Keep the recovery record private.
4. Count remaining copies by original allocation line, including zero. Check intact seals and separate loose leftovers. Resolve pending handovers. Record physical quantities by denomination including the float. Compare the drawer against net cash receipts, refunds and signed transfers or drops. Record evidence references and submit for independent review. Quantity, frozen price, sequence, cash or pending refund conflicts leave the grant quarantined.
5. A different ADMIN signs in, enters a fresh code in Staff access if necessary, checks the evidence and approves or declines with a reason. If there is no second ADMIN, leave the case pending. Decline keeps the allocation and decision history. Approval posts only verified missing sales, returns unused stock, retires opened bag IDs and closes the counted drawer together. The account stays disabled.
6. If the screen offers **Retry offline recovery action**, use that control to resubmit the unchanged instruction. Renew administrator verification first if prompted. If the screen says the action was saved, choose **Refresh allocations and conflicts** to read back the result. After leaving the screen, check the register before submitting anything again. Check Staff access, Drawer control, invoices, offline sales and audit decisions. On a configured read-only test target run `node scripts/reconcile.mjs`. Expect zero cash differences, stock drift and offline drift. Check quarantined_grants independently. An unexplained missing receipt or a discrepancy requires escalation even when arithmetic balances.

## Missing invitation or privileged action refused

Use Staff access to inspect the current status. QUEUED awaits an approved operator send. SENDING means delivery may be in progress. FAILED can mean an unknown delivery outcome. Check the provider first. A SENT record confirms provider acceptance only. BOUNCED, REVOKED and superseded links cannot activate an account. Never forward a link or copy an authenticator seed into an incident.

For approved staging operators, follow [the deployment guide](../V9_DEPLOYMENT_GUIDE.md). Match a verified bounce to the exact delivery ID. Use Invalidate and requeue after checking the address. If the initial administrator cannot activate, the operator can use `APPROVED_INVITE=<id> node scripts/staff-invites.mjs retry-bootstrap <id>` for a failed, bounced, expired or interrupted initial invitation. A SENDING claim must be at least five minutes old. This operation only requeues and requires that no staff identity has been activated. Review the delivery attempt history before authorizing any further send.

For FRESH_MFA_REQUIRED, open Staff access, enter an unused current authenticator code and choose **Verify administrator session**. The current session receives a five-minute freshness window. Check the original transaction state before repeating it. Repeated failures, unexpected activation or revoked access go to the identity owner.

## Reproduce locally

Use the [staging and Android test guide](staging-and-android-tests.md) for the SQLCipher process tests, biometric simulation, loopback SES test and HTTPS rehearsal.

Use separate disposable Linux containers with no external network, current repository files, Node dependencies, Chromium, OpenSSL, the embedded PostgreSQL tools and writable temporary storage. Run commands from the repository root with APP_ENV=test. The isolation harness expects a fresh .local for each of the following tests.

- `bash scripts/identity-test.sh` exercises the fake mailbox and recovery API. Expected final fixture totals are five receipts, INR 3,150, zero cash differences and no quarantined grants.
- `bash scripts/recovery-ui-test.sh` builds the staff client and uses two separate browser sessions. Expect a counted closed shift and zero outstanding allocations.
- `bash scripts/hosted-auth-test.sh` requires Docker with `--network none --add-host fixture.ap-south-1.rds.amazonaws.com:127.0.0.1 --tmpfs /run/secrets:rw,uid=1000,gid=1000,size=1m` for the non-root test image. It creates temporary keys and a TLS PostgreSQL database on loopback. The API uses the staging configuration and a fake mailbox. No public proxy, external database or email provider is contacted.

