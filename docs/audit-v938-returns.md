# V9.38.0 return and pickup review

This continues the [supervised access review](audit-v938-access.md) on the working tree based on 34cc1e4.

## Findings and changes

- A counter payout could reuse the card slip or cash exception that authorized it. The cash and terminal paths now share case-insensitive reference checks and a transaction lock. Independent approval locks both the handover and verification references in sorted order. A declined verification does not consume evidence. Existing records remain unchanged.
- A lost exchange response could leave the cashier looking at the previous receipt and an active handover button. The screen clears stale actions on an uncertain response and directs the cashier to check the posted result. Refresh retrieves the replacement receipt when the exchange is present. The return-history lookup remains available outside the recent exchange list.
- Modern separate pickup used the reservation number and quantity without checking the stock location or SKU. Inspection, release and cancellation now check the invoice against the reservations, including bag location, allocation bounds and backorder status. Legacy invoices continue to use SKU and location matching.
- Ordinary reconciliation reports conflicting payout references, inconsistent attestations and modern pickup line differences. The recovery comparison covers 72 tables including payout decisions, pickup proof hashes, allocation and release records, cancellations and card exceptions. Use the same revision to generate both controls. Investigate discrepancies before release.

## Verification and scope

The manual review covered the return request and approval paths in apps/api/office.ts around lines 128–306, apps/api/payouts.ts, cashEvidence.ts, cardEvidence.ts, the guest refund path, the pickup reservation and cancellation paths in pickup.ts, and the return reporting logic in familyReturns.ts. It also covered apps/admin/ExchangeQueue.tsx, payout actions in ReturnHistory.tsx, and the corresponding reconciliation and recovery checks.

The guest-service tests cover payout and card reference reuse in both directions and cheaper replacements. The pickup tests inject inconsistent reservation rows into inspection and cancellation without rewriting historical records. Both workflows use disposable PostgreSQL. The Chromium scenario drops a committed exchange response and checks for one completion request and the correct recovered receipt.

The repository inventory is automated. Manual review of the rest of the repository remains incomplete. These checks do not verify a physical payment terminal, real cash handover, Android device or hosted deployment.
