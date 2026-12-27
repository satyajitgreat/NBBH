# NBBH

ERP solution for NBBH

**9.37.0 local candidate · Production on hold.** [Release decision](docs/V9_PRODUCTION_READINESS.md) · [Verification](evidence/v9-verification-9.37.0.txt) · [Family guide](docs/family-guide.md) · [Counter guide](docs/employee-guide.md) · [Payment review](docs/ops/service-9.37.md) · [Incident pause](docs/ops/incidents.md)
**[Google Cloud deployment guide](docs/ops/gce.md)** covers the offline plan, private startup, backup verification, staff invitations and eventual cutover. Cloud spending and DNS changes are on hold.

**[nbbh.shop pilot](docs/ops/nbbh-shop.md)** · School registration and intake, family orders for siblings, carrier updates, carton exceptions, school shortages, draft purchasing, approved school receiving points, offline bag returns and supplier bank checks. Run migrations through 079 before starting this build. Finance shows school receipts, returns and dock status alongside supplier balances. Public launch remains on hold.

**[Carton sorting and procurement](docs/ops/carton-sorting.md)** · After migration 062, open **Carton sorting** in the staff web app to plan school and class bins, check incoming cartons against approved orders and review shortages. Use synthetic data for the pilot.

**[Packing, dispatch and school receiving](docs/ops/school-fulfilment.md)** · Open **Packing & dispatch** or **School receiving** in the staff portal for class booklists, QR labels, independent checks, manifests, seal verification and receipts.

**[Mobile handover](docs/ops/school-fulfilment.md#mobile-handover)** · Scan a bag in the staff web portal, verify the separate physical seal and follow acknowledgements by school and class. Use a camera, a QR photo or a printed ID.

**[Live workflow and replay](docs/ops/live-workflow.md)** · Follow carton arrivals, bin placements, packing checks, dispatches and school acknowledgements. Replay the saved history by school and class, search the activity log and export receipts.

> **V9 continuation · contract 9.37.0 · production HOLD**
> [Post-merge gap assessment](docs/V9_POST_MERGE_GAPS.md) · [Family billing, opening balances and controls](docs/ops/controls-9.36.md) · [Offline conflicts, family orders and receipt lookups](docs/ops/reconciliation-9.35.md) · [Progress and evidence](NBBH-Progress-V9.md) · [Booklists and packing](docs/ops/booklists-and-packing.md) · [Purchasing and counts](docs/ops/purchasing-and-counts.md) · [Lightsail staging](docs/V9_DEPLOYMENT_GUIDE.md) · [Release gates](docs/V9_PRODUCTION_READINESS.md) · [Android and staging tests](docs/ops/staging-and-android-tests.md). The original V8 notes below remain applicable to local use. Existing ECS deployment steps refer to the optional profile.

# NAVIN BHARATI BOOK HOUSE ERP V8

**HOLD · Synthetic rehearsal only**  
This repository contains working local workflows and a partial implementation of V8. Do not use it for actual billing, production data, cloud rollout or external messages. Read docs/backend/progress.md and docs/ops/release-status.md first.

Read NBBH-Progress-V9.md for current evidence. On Windows use WINDOWS-START-HERE.txt. Before upgrading, stop services and back up both the original folder including hidden files and its Docker volumes. Keep the original .local directory private.

For the 23 December Docker and recovery update see NBBH-Docker-Check.md. Run Verify-Docker.cmd from the extracted Windows folder for an isolated rehearsal before starting a persistent instance.

## Run locally

Use an unprivileged Linux x86-64 user with Node 24.24.0, npm 11, Bash, Git, flock, curl, tar, OpenSSL, an executable Chromium, Python with openpyxl, and pdftotext. PostgreSQL 17.10 for this platform is pinned in the lockfile. The .local directory holds disposable secrets, databases and receipts. Never send or commit it. Run from the project root.

```sh
npm ci
./ops doctor
./ops up --env local
```

Doctor also checks the optional cloud and container tools and returns nonzero when absent. Local startup builds both sites, initializes a loopback-only PostgreSQL cluster on 55431, applies migrations in a separate process, generates synthetic users on first run and starts the worker, API and sites. The API never seeds itself. Check http://127.0.0.1:4100/readyz and use the staff site http://127.0.0.1:4101 and guest site http://127.0.0.1:4102/?event=A. Keep this terminal running. Stop with Ctrl-C before verification or rebuilds. Restart retains the local data.

Look up the required temporary password privately in .local/local/users.json. Use cashier for BK1 at shop, bags to seal A-5-Hindi, reviewer to claim and approve, school to receive cash, packer for pickup and admin for reports. See docs/employee-guide.md and docs/administrator.md.

## Verify and reproduce

```sh
export CHROMIUM=/usr/bin/chromium
APP_ENV=test bash scripts/identity-test.sh
./ops verify --env test
./ops restore-drill --env recovery --release v1.6.0-local
node scripts/history.mjs demo/legacy.json .local/history-review.json
```

Use a working executable for CHROMIUM. The test harness runs a dedicated browser without its internal sandbox, so run in an isolated disposable runner with no sensitive access. Test data is separate on port 55432. Run identity-test.sh on a fresh test environment before ops verify; it seeds staff invitations, MFA and leased offline cash cases. Verification moves the stopped prior test directory aside, restarts the API after browser checkout, injects a database error and kills the worker during the load test. A P0001 diagnostic and worker termination line are intentional. Check test counts and final reconciliation. The web Staff access view and the mobile Offline cash section use contract 9.3.0. Use synthetic accounts only and keep unencrypted device data out of shared computers. The recovery command copies the last stopped test cluster into a new isolated directory on port 55433 and compares independent totals. It never targets a live ledger. Review disk usage in .local after repeated runs.

For a clean build with revision tracking, clone the repository in a new location.

```sh
git clone https://github.com/satyajitgreat/NBBH.git rehearsal
cd rehearsal
npm ci
(cd apps/mobile && npm ci)
./ops build --release v1.6.0-local
```

Build requires a clean Git checkout and a new release directory. The Docker stage fails closed without a daemon. Local archives in release/v1.6.0-local contain compiled web, server and Android Hermes development output and CycloneDX inventories. They omit dependencies. Use the exact lockfiles. Hermes output requires a compatible SQLCipher-enabled native runtime. No APK, AAB, iOS binary or signed image was produced. The mobile readme is docs/frontend/progress.md.

## Map

- apps/api contains NestJS bootstrap, request authorization and domain handlers. apps/worker drains PostgreSQL events and expires holds.
- database contains ordered checksum migrations and disposable fixture generation. packages/contracts and packages/api-client are tied by node scripts/generate.mjs --check.
- docs/backend/operations.csv lists the 90 registered operations. docs/frontend/screens.csv maps screens. docs/backend/handoff.md records the contract and the staff identity and offline grant rules.
- infra, compose.yaml, Dockerfile, .github/workflows, scripts/release.mjs and docs/ops contain the deployment design and fail-closed controls. No active cloud target exists.
- Consult the supplied V8 documents alongside the acceptance matrix. An unlisted or untested flow has no acceptance claim.
