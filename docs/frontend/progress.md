# Frontend checkpoint · HOLD

Both Next.js clients and the Expo counter import the same generated API client. Contract 9.12.0 at SHA-256 `60fce7c3325a6ba8883c6dc9dd41a23800e9544f49a0e964b8415f7d32dc62c2`. See screens.csv for individual operation coverage. Two browser entry routes, with role-specific views, and one native cashier screen with online and leased offline cash. No third-party analytics or service worker.

## 9.12.0

The web counter and online mobile results label similar names. Staff must choose the SKU. The Restock tab gives managers and administrators a pupil estimate and local supply details. Administrators can set the target, minimum order, pack size and deadline. The administrator workbook includes Restock drafts and Incoming supply. See [planning instructions](../ops/purchasing-and-counts.md#restock-and-incoming-supply).

## 9.11.0

Staff can follow multiple refused parcels against one case and see the quantity still outstanding. Disposal certificate references and financial amounts stay restricted to administrators. Warehouse forms accept one parcel at a time. The packing bench asks for the replacement seal ID at dispatch and arrival. A failed comparison leaves custody unchanged. See [warehouse procedures](../ops/booklists-and-packing.md).

## 9.10.0

Checkout adds **Payment method**: Cash, Card and Split cash and card. Cash keeps the existing Cash received flow. Card asks for Card amount and Card reference. Split asks for both tenders and shows Return change before confirmation. The receipt lists each tender and the card reference. A counter discount note shows the rule, saved amount and loose items after discount when an approved rule applies; a below-minimum note shows the required minimum. The note stays hidden when the sale has no loose items.

Stock control adds **Counter discount rules** for administrators. It lists locations with the active rule and any pending draft. An administrator proposes Percent of loose total or Fixed amount off with a minimum and reason. A different administrator approves or declines the draft. The [9.10.0 Linux regression](../../evidence/v9-regression-9.10.0.txt) passed the browser checks for rule proposal, independent approval, split payment with change, card-only payment and receipt tender lines. The [focused counter checks](../../evidence/v9-counter-9.10.0.txt) passed the API checks on a fresh database. The [Android preview export](../../evidence/v9-preview-9.10.0.txt) and [Linux SQLCipher restart](../../evidence/v9-cipher-9.10.0.txt) passed with simulated biometrics.

## 9.9.0

Stock control adds **Independent sample openings** for managers and administrators. A reviewer scans or enters the selected sample bag, counts every line, declares the seal intact and records a new seal ID. A failed check stays visible for a recount. Administrators can also submit a supplier disposal certificate against a refused claim for independent review. Packing bench now shows pending sample openings for each bag. Dispatch requires a passed opening for the chosen destination; the first submission requests it. An administrator or manager records the check under Stock control before the warehouse can send. The [9.9.0 Linux regression](../../evidence/v9-regression-9.9.0.txt) passed the browser checks for a packed-batch opening, a dispatch opening request, the pass step and dispatch after approval. It also passed the school bag sale after an independent opening. The [Android preview export](../../evidence/v9-preview-9.9.0.txt) and [Linux SQLCipher restart](../../evidence/v9-cipher-9.9.0.txt) passed with simulated biometrics.

## 9.8.0

Stock control adds per-line rate changes, supplier refusal evidence, return receipts, reinspection and independent seal counts. The staff web app can request the camera for supported native BarcodeDetector formats. Scan results populate editable fields. Cashiers still confirm products and bags. Warehouse staff still confirm custody. A denied permission or unsupported browser leaves manual and keyboard entry available. No camera or signed Android hardware was used in the local checks.

## 9.7.0

Stock control now lists adjustment proposals, their financial impact, independent review actions and outcomes. Administrators can propose negotiated notes and whole or split supplier invoice reversals. Warehouse staff can dispatch an intact seal from Packing bench, track arrival and record a matching physical receipt.

## 9.6.0

The staff desk supports split bills, partial credits, independent curriculum approval and a warehouse packing bench. Guest set selection includes published variants and edition details. [Booklist guide](../ops/booklists-and-packing.md) and [purchase guide](../ops/purchasing-and-counts.md).

## 9.5.0

Stock control includes multi-line drafts, partial receipts, invoice corrections, role-specific exports, stock history, independent count decisions, damage inspection and publisher returns. Supplier ledger allows administrators to record verified evidence and apply advances. See the [operating procedure](../ops/purchasing-and-counts.md). Warehouse views and exports omit cost and bank details.

## 9.4.0

Staff can save and review catalogue revisions, search by local name or ISBN and hold, resume or cancel server-side drafts. Cash and confirmations clear on resume. A session change reloads other staff tabs. The counter refreshes the allocation snapshot on reconnect and persists its cursor with queued receipts. The guest site checks its own event stream and refreshes order details on a reset, a newer revision or a periodic check. Submission pauses on loss of status.

## 9.3.0

Staff access supports administrator MFA renewal and independent review of quarantined allocations. The phone can opt into biometric restart for an existing lease. The local session cannot perform online sales, returns or synchronization. See [operating procedures](../ops/recovery-and-access.md). Expo's SQLCipher source passed a [native Linux process restart test](../../evidence/v9-cipher-validation.txt). [Preview configuration](../../evidence/v9-preview-validation.txt) and the Android bundle passed. Backup is disabled. The biometric prompt, OS keystore, in-place upgrade and cold launch on an actual Android phone remain unverified.

## Historical 9.2.0

The phone builds an allocation list of loose products and sealed bags, shows set savings and change, and validates intact seals and loose counts at close. The SQLCipher acknowledgement table stores confirmed receipts in the transaction that removes them from the queue. The cashier can review the last 20 on this phone. The staff site shows outstanding bag IDs and review drawers. Both paid pickup cancellation and delivered-item returns can use a later drawer of the original cashier at the original location. See [employee guide](../employee-guide.md) and [API notes](../backend/handoff.md).

## Reproduce

Use the repository runtime and run npm ci at the root. Both browser applications use the root lockfile. Use a fresh disposable test DB and API for E2E. The test posts one synthetic invoice and creates a guest draft. Browser builds expect an API at port 4100. Set NBBH_WEB_API to a private origin at build time for a container network. Never put user credentials there.

```sh
npx next build apps/admin --webpack
npx next build apps/customer --webpack
npx next start apps/admin -H 127.0.0.1 -p 4101 &
npx next start apps/customer -H 127.0.0.1 -p 4102 &
APP_ENV=test CHROMIUM=/usr/bin/chromium node apps/admin/e2e.mjs
cd apps/mobile
npm ci
npx tsc --noEmit
npx expo export --platform android --max-workers 2
```

Web TypeScript and optimized builds passed locally after enabling externalDir for shared source imports. A later bag checkout extension passed TypeScript. Browser test results are recorded separately by the integration runner. Initial execution failed on missing system Chromium binary. Use CHROMIUM to supply a working executable. The harness tests the 360px cashier flow with a dropped response, 320px guest entry, and ADMIN receipt lookup. Do not count these as physical phone tests.

Expo TypeScript and local Android Hermes export succeeded. The export in apps/mobile/dist is a development endpoint bundle, requires a compatible native build, and is neither a signed APK nor store evidence. No accounts or certificates provisioned. No release milestones claimed.

## Native distribution

Android emulator development origin defaults to 10.0.2.2 port 4100. For a physical device supply EXPO_PUBLIC_API as a reachable, protected HTTPS test origin before bundling. The loopback API prohibits remote production usage. Never expose production data to this fixture runtime. Separate app IDs use .development and .preview suffixes. SQLCipher needs a custom build, Expo Go is unsuitable. Set NBBH_CHANNEL through the declared EAS profile and EXPO_PUBLIC_API independently per profile. With explicit service authorization, build each platform using an operator-controlled signing account and protected credentials. Distribute an internal Android preview via a private test track. For iOS use the matching team, bundle identifier and provisioned devices or approved TestFlight group. Disable OTA and require compatible binary rebuilds. Retain old signed artifacts and never uninstall to resolve a pending sale.

Before signing off, install the exact previous binary, interrupt a checkout, upgrade in place and recover with the same user. Test a wrong user, cancellation, loss of network, reboot, permission changes, screen lock, OS text scaling and secure key loss. Reconcile DB effects against the paper record. Block downgrade on storage incompatibility. SQLCipher stores uncertain online commands, offline ledgers and synced receipt acknowledgements. An enrolled signed-in cashier can use leased loose products and sealed bags while disconnected. A full sign-in still needs connectivity. Device execution and upgrade recovery remain unverified.

## Supplemental UI evidence · 22 December 2026

After bag integration, both optimized builds and the two browser cases in apps/admin/e2e.mjs passed a rerun in an isolated directory with real PostgreSQL and Chromium. The initial Chromium launcher failure was resolved using a packaged headless binary. A separate fresh test database was used for `APP_ENV=test CHROMIUM=/tmp/chromium node apps/admin/school.mjs`. Keep this test separate from the API suite because it consumes school stock and creates an active shift.

The supplemental flow switched from class 6 to 5, verified third-language removal, removed Geography, submitted the ₹700 set, claimed and approved, selected and received cash, packed, verified partial pickup and finished the remaining release using a fresh proof. On the first attempt the automation selected the outgoing packing checkbox before the release form mounted. The empty release was refused. Changed the selector to the SKU input and waited for the staff queue update after proof regeneration. The rerun passed. These tests used separate browser contexts, synthetic staff and no merchant connection. No real data was used.

The same supplemental runner also passed a separate web warehouse path on a fresh database. An assigned packing account sealed the class 5 Hindi bag. The school cashier loaded it by ID, unchecked Geography, collected ₹700 and checked the excluded line on the receipt. The four observed browser outcomes are in browser-results.txt. Stock and journal assertions belong to the separate database suite.

Browser observations above were recorded against 8.0.1. Version 8.0.2 adds ADMIN Trade actions. The updated staff TypeScript check and Android Hermes export passed. The combined run on b8268f2 checked the trade balance display in Chromium. Trade data entry and signed-device validation remain outstanding. Recheck dependency overrides in a clean build before distribution.

## 8.1.1

Chromium checks now include the family reviewing a removal before fresh consent, a second review claim, dispatch and independent receipt, blind count, restricted cost visibility and per-event intake pause. The 360-pixel warehouse check uses desktop Chromium. Mobile device validation remains open.

## 8.1.2

The administrator can propose, review, decline and disable a recipe discount. The web cashier sees the discounted total or a revised total and signed difference on review. The browser test covers proposal, approval by a second administrator, full-set savings, removal, payment and receipt at 360 pixels. The native counter still handles loose items only.

## 8.1.3

Web checkout supports separate handover for in-stock loose titles and bags. The receiving desk accepts typed or keyboard-scanned codes, displays included items only and suppresses further issue after completion. Replacement is available through Paid pickups. The Android development client retains immediate cash checkout.

## 8.1.4

The web handover screen supports quantity entry for loose books and selection of whole bags. The cashier list shows remaining items. Old codes open the historical visit without an issue button. The 360-pixel Chromium scenario collects two copies across two visits and checks both codes again. Mobile device behavior remains unverified.

## 8.1.5

A07 web cashiers can request a loose backorder with separate handover and confirm uncertain arrival. Paid pickups and the receipt distinguish ready and waiting quantities. Chromium exercised payment, a blocked pickup, receipt of new stock and successful issue. Native checkout remains immediate only.

## 8.1.6

Web administrators can refresh Pickup review and append an audited note. Cashiers see the priority and deadline under Paid pickups. Deadlines are based on database time. An open page must be refreshed to see transitions. Native review and push notifications remain outside the current implementation.

## Historical 9.0.0

Contract 9.0.0 at SHA-256 `facd8f2a20952f28f3fa07304b39c06fad1d8d9cd6ab3cf47e3249077da3308e` adds staff invitations, activation, MFA sign-in, device pairing and leased offline cash. The staff sign-in form accepts an optional authenticator code. The Staff access view lets an ADMIN queue invitations, see status and pairing, revoke access or invalidate and requeue an invitation, and view outstanding offline allocations. A link containing `#invite=` opens the activation form, shows the beginner seed once, and sets the password and first code; the hash is removed from the address. The mobile counter now sends a device secret kept in SecureStore, accepts the authenticator code, and shows an Offline cash section for a leased allocation: reserve copies, record a provisional offline receipt in the SQLCipher ledger before display, sync pending receipts with the same key, and return unused copies. It keeps unsent receipts on sign-out, revocation, quarantine and closed leases, and blocks new sales on an expired lease.

Verified locally on 23 December 2026 in disposable containers: the Chromium case in tests/identity-ui.mjs queued an invitation, activated the account with a generated code, signed in with a new code and confirmed that revocation ended the session. Mobile TypeScript and the Android Hermes export passed with the new screen. See evidence/v9-regression-9.0.0.txt and evidence/v9-mobile-9.0.0.txt. Not verified: physical phone and SQLCipher native runtime, offline restart without network because sign-in needs the server, barcode or bag leases, and the web counter has no offline allocation screen. Native device evidence remains required.
