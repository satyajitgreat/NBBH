# Local architecture, controls and posting rules

## Request and evidence boundaries

Local staff and guest pages send same-origin requests through Next.js to the NestJS HTTP process. The Lightsail proxy routes API requests directly to the API service. Native clients use a bearer session and never access PostgreSQL directly. Cookie and bearer sessions resolve to a server-owned actor and location. A single isolated database represents one business. This is unsuitable for a shared multi-tenant service. The runtime explicitly refuses unapproved environments. No direct connection to any historic billing service exists.

A command validates a strict request, checks the assigned role and takes an advisory lock on the command key. Identical retries return a recorded result after authorization. Reused keys with a different request fail. Sensitive recovery material is excluded from command result records. Session operations and one-time secrets do not have full response replay. For POS the transaction also locks the sale intent and verifies the latest quote, checks stock and price, posts movements, receipt, invoice and balanced journal pairs, then stores the result, audit and outbox in the same commit. Consumers poll their own scope. The worker drains committed events, recalculates shortages and handles timed exits. A database error rolls back the whole unit. No network payment service is called while holding locks.

## Relationships and data dictionary

| Relations | Meaning and units |
|---|---|
| users → sessions, shifts | One assigned location and device label per staff member. The session table stores token digests. Opening float and first blind count use paise |
| products → stock, moves | Synthetic title, publisher, barcode and integer unit price and cost. Stock holds current quantities. Moves supplies an independent rebuild. Held is a subset of on-hand |
| events → recipes → bags | Class and language combinations expand to one recipe. Bag contents move from loose location to a unique container location. Exclusions return to loose stock. Inspection is isolated |
| orders → receipts → invoices | A guest order has private owner, recovery digest, version, reviewer and deadline. A receipt records tender and net paise. Invoices are unique per sale intent and have a distinct document number |
| quotes → invoices → refunds | Immutable POS quote version and price, original grouped units and approved returns. Active-shift returns are quarantined. Invoice references survive reversal |
| debtors → trade → collections | Credit limit, delivery evidence reference, maker and independent verifier. Exposure derives from confirmed collections. Direct routed fulfilment never creates stock |
| journal, audit, commands, outbox | Each journal row debits and credits the same positive integer. Posted evidence has mutation guards. Audit identifies source and denial outcome. Reconciliation compares subledgers |
| policy → shortages | Recompute a draft after demand changes using physical units less holds, explicitly entered inbound and configured target. Propose warehouse surplus first and round residual by supplier pack |
| imports | Text and parsed draft, uploader, SHA-256 and authorizing actor. No private document store is connected |

## Selected posting examples

Each journal row pairs one debit and one credit. See the [posting and correction matrix](../ops/accounting.md) for returns, acquisition cost differences, credited sales and settlement corrections.

| Source | Debit | Credit | Timing |
|---|---|---|---|
| Opening | Inventory | Opening | Synthetic count only |
| Receipt of goods | Inventory | GoodsClearing | Accepted units only |
| Immediate POS payment | Cash or Bank | Sales | One entry per positive tender portion, net of cash change |
| Immediate POS issue | COGS | Inventory | Acknowledged handover |
| Prepaid POS reservation | Cash or Bank | Advances | Recognize sales and cost as goods are issued |
| Guest settlement | Cash | Advances | Verified actual cash |
| Guest pickup | Advances | Sales | Released subset only. First release also invoices the whole order |
| Guest issue cost | COGS | Inventory | Released units only |
| Guest commission | Commission | Accrued | Eligible handover under approved terms |
| Guest event expense | Expense | Accrued | Configured amount on first release |
| POS refund | Sales | Cash | Approved ordinary refund at original net price in an open paying shift |
| Returned POS copies | Inventory | COGS | Original sold cost. Post any inventory standard difference separately |
| Trade sale | Receivable | Sales | Independent confirmation of delivery |
| Trade issue cost | COGS | Payable or Inventory | Payable for publisher-direct supply, Inventory for stocked deliveries |
| Agent receipt | Custody | Receivable | Verified authorized collection only |
| Remittance | Bank | Custody | Independent verification |
| Direct bank collection | Bank | Receivable | Independent verification on the single-invoice collection workflow |
| Customer receipt | Bank | CustomerFunds | Independently approved receipt, including any unused balance |
| Receipt allocation | CustomerFunds | Receivable | Applied portion only |

Tax-free examples only. Prices, valuation, agreement basis, fiscal numbering, tax, cutoff, payment rails and correction policies require independent business and accounting sign-off. The synthetic catalogue supplies a standard cost. Historical sales retain their original cost allocations. Never change a fixture cost to imitate a new commercial agreement.

## Permission and control matrix

| Threat | Preventive control | Detection and reviewer | Evidence and residual exposure |
|---|---|---|---|
| Double checkout | Command key and sale intent, persisted result | ADMIN checks invoice and movement totals | J01, V01. No external merchant integration |
| Access leak | Role-specific endpoints and owner or location checks | Technical reviewer inspects denied audit | Role tests. Invitation and MFA tests use fixtures. Verify hosted access and independent archiving |
| Stock loss | Conditional movement, bag identity and reservations | Warehouse independently counts seals and loose copies | Race and omission tests. Unrecorded sales need physical spot checks |
| Invalid pickup | Separate cashier and packer, private proof digest | Lead compares issue history and outstanding advances | Partial release test. Supervised guest recovery pauses collection pending review |
| Fraudulent refunds | Open shift, linked receipt, cumulative quantity, independent approver | ADMIN compares original receipt against physical inspection | Return race test. No real payment reversal service |
| Collection diversion | Distinct collection, verification and remittance | Controller reconciles authority, debt, bank and custody | V09. References are not independently authenticated by software |
| Altered import | Hash, unique keys and second actor | ADMIN inspects source and row totals | CSV test. No malicious file ingestion support |
| Missing cash | First blind count and signed safe drops | Investigator requests a blind recount before independent sign-off | Verify physical custody and reconcile deposits against bank evidence |
| Evidence destruction | Update/delete triggers and append-only posting | Technical lead compares backup and movement rebuild | No protection against a privileged database operator or lost primary |

## Configuration

| Setting | Owner and sensitivity | Accepted local mode |
|---|---|---|
| APP_ENV, PORT, CONTAINER | Runtime administrator, public configuration | local or test, API 4100, CONTAINER=yes only on isolated Compose bridge |
| DATABASE_URL | Database operator, secret | Generated local credential on loopback or isolated Compose. Never store in source or support logs |
| NBBH_WEB_API | Build operator, internal route | Defaults to loopback 4100. Rebuild the web app after any change |
| EXPO_PUBLIC_API, NBBH_CHANNEL | Mobile lead, public values | Development emulator only. Preview and production require HTTPS and distinct signing profiles |
| CHROMIUM | Test operator, local executable | Working trusted binary in a disposable runner |
| NBBH_TARGET | Release lead, restricted path | Absent locally. Cloud commands refuse an absent or wrong target |

The local pool cap is 16 per process. Hosted API and worker limits are 10 and 2 respectively. A single API and worker may consume 32 connections plus migrations, reporting, operators and system reserves. Recompute before adding replicas. Verify production grants, controlled key rotation and private document storage on the target.
