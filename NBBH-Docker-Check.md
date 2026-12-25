> Earlier Docker checkpoint. For the current partial build see NBBH-Progress-8.1.6.md. The Windows rehearsal procedure below still applies.

# NAVIN BHARATI BOOK HOUSE ERP V8
## Docker and recovery update · 23 December 2026

**Release decision remains HOLD.** Use synthetic data only. The application and API remain at contract 8.1.1. This update changes the verification tools, container packaging and CI. No live service or paid infrastructure was used.

## Windows Docker Desktop

1. Extract the entire package to a new private writable folder. Start Docker Desktop with Linux containers. Use a local named pipe context and Compose supporting the !reset tag.
2. Double-click Verify-Docker.cmd in NBBH. The test does not require your existing ERP password. It downloads dependencies, builds images and starts a randomly named project with no published ports. Allow disk space for images and build cache.
3. Check the last run in NBBH-Docker-result.txt. The expected final line is **PASS disposable Docker rehearsal complete**. Configuration-only success does not establish that containers ran.
4. Once it passes, follow WINDOWS-START-HERE.txt for the separate local practice environment. Before upgrading an existing installation, stop services, back up the original folder and volumes, and preserve its private .local files. Starting the persistent project applies database migrations.

If the launcher fails before creating a result file, check Docker Desktop status, docker version and docker compose version. A managed Windows policy may restrict local PowerShell scripts. Use an approved runner if this occurs. Share only the stage summary or a redacted error. Never share .local, database dumps or cashier credentials.

The test checks the staff and guest sites, sign-in and role restrictions, a ₹100 cash sale, an identical retry, shift closure and worker processing. It removes and recreates the test containers with their volumes intact, compares controls, then uses pg_dump and pg_restore into a separate database on the test server and compares again. Cleanup removes only the generated test project's volumes and local project images. If interrupted, inspect the exact nbbh-qa project in Docker Desktop and keep the nbbh-local project intact.

## Evidence from the development workspace

| Check | Observed |
|---|---|
| Disposable PostgreSQL 17.10 | 47 automated checks and seven Chromium workflows passed |
| New sale and restart test | One receipt on retry, ₹100 cash reconciled, no pending jobs, identical controls after restarting all services and rerunning migrations |
| Full workload | 137 invoices, 137 receipts, ₹16,300 cash. Zero errors in short bursts of 4, 25 and 100 concurrent requests across four synthetic sessions |
| Physical recovery | Stopped cluster copied to an isolated port. Measured controls matched |
| Logical recovery | PostgreSQL 17.12 client tools restored a custom archive into an independently initialized PostgreSQL 17.10 cluster. All measured control totals matched the full workload |
| Docker Compose 2.39.4 and PowerShell 7.4.19 on Linux | Base config validated. The configuration-only launcher checked seven services, isolated volumes, test secret path and zero published ports |
| Live Docker and Windows | Blocked in this workspace. No Docker engine socket or Docker CLI. Windows launch, image builds, Docker volume persistence, container recovery and hosted CI execution remain unverified |

The API, worker, websites and Android Hermes development bundle in release/v1.1.0-local are unchanged from the prior local build. No signed native app or deployable image is included. See NBBH-Progress-8.1.1.md and docs/backend/progress.md for outstanding business functions and release gates. Staging and production remain unverified.

## Repeat the native checks

On the Linux development runner, install the prerequisites in README.md and put PostgreSQL 17 client tools on PATH. Run the following in order from the project root.

```sh
./ops verify --env test
bash scripts/test-sale.sh
./ops restore-drill --env recovery --release v1.1.1-local
bash scripts/logical-drill.sh
```

The release label identifies the rehearsal only. The logical drill uses private copies under .local and loopback ports 55434 and 55435. It preserves the original verified database and leaves the test archive and restored cluster in the private working directory. These are disposable test procedures. Online backup retention, point-in-time recovery and production recovery objectives remain open.
