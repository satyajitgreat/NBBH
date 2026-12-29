# V9.38.0 guest recovery and settlement review

This pass continues the [quotation and guest order review](audit-v938-quotations.md) on the working tree based on 34cc1e4.

## Findings

1. Joining an existing family could redeem a restore secret during a supervised hold or after the assisted code expired. Both entry points now lock the order, check the hold and deadline after lock acquisition, rotate the secret, invalidate the pickup proof and record assisted redemption in one transaction. Both share the existing per-order attempt limit. Joining a family also retains the session limit.
2. Replacing a secret during review could change the revision needed by the independent reviewer. The held guest can still see the hold status. Secret replacement and guest bill access are blocked. Both customer screens suppress private codes and receipt links during the hold.
3. Sorting settlement members could leave an open finding impossible to decide if the initiating payment sorted later. Review now locates that payment anywhere in the stored batch. A payment ID from any member is invalid as separate bank evidence, including for pending findings created before the fix. Reviewers can decline these findings.
4. Recovery controls omitted the three supervised access tables and quote consent. The comparison now covers 57 tables. A pending request blocks strict close. Inconsistent access state also fails ordinary reconciliation. Regenerate source controls using the same revision as the restore test.

## Manual review scope

Reviewed the recovery, hold, payment and reservation paths in apps/api/guestAccess.ts, paymentCases.ts, guestChanges.ts, guestService.ts and apps/worker/main.ts. Traced the relevant portions of apps/api/main.ts around 190–375, orders.ts around 29–145 and 250–505, core.ts around 85–115, and customer session polling and receipt visibility in both customer pages. Checked settlement handling against migrations 070, 075, 076, 095 and 099, the payment register and desk, and the reconciliation, recovery and cutover scripts. Repository-wide parser checks are automated. This is a partial manual audit.

## Local verification

- The guest-service suite exercised both redemption routes, expired and repeated codes, hold revision drift, settlement approval with a non-leading ID, invalid historical proof and independent rejection. All 26 tests passed and a restored PostgreSQL cluster matched the source controls.
- Eight family-access tests passed, including the shared recovery limit. Checkout restart tests covered rollback, committed retries, worker interruption and recovery throttling.
- Chromium exercised interrupted submission, Hindi and Bengali retries, and disabled browser storage. The held-order layout check uses an intercepted response. The API hold tests use real disposable database records.
- Five callback and audit-inbox tests passed against local fixtures. No external provider, cloud service or physical device was used. Existing discrepancies require investigation before release. No historical order was rewritten by the application changes.
