# Contract 9.38.0 local measurements

## Two-hour local load test through migration 126

On 29 December 2026 the [development snapshot](../evidence/v9-soak-126.json) completed 600 rounds in 7,200 seconds with zero failures. Each 12-second round included nine counter checkouts and eight family orders across four schools. The 25 sessions included four browser queues. The test used two CPUs, 4 GiB memory, temporary PostgreSQL storage and loopback networking. Other local checks overlapped. This run covers the archived snapshot only. It excludes later edits, hosted latency, hardware, durable storage and live payments.

| Operation | Samples | Median ms | p95 ms | Maximum ms | p95 limit ms |
|---|---:|---:|---:|---:|---:|
| Counter checkout | 5,400 | 45 | 93 | 307 | 2,000 |
| Reviewer approval | 4,800 | 101 | 189 | 503 | 2,000 |
| Submission to visible queue row | 4,800 | 1,804 | 1,863 | 2,454 | 3,000 |
| Family submission | 4,800 | 11 | 42 | 166 | Unspecified |

Ordinary reconciliation matched 10,200 invoices and receipts. Billed, cash and journal cash totals each reached 534,000,000 paise. Stock drift, missing journals and pending jobs were zero. The worker processed 58,809 jobs with a maximum observed lag of 787 ms. Peak memory reached 2,798 MiB with 12 peak database connections. The final ten-minute window recorded 850 sales, zero slow sales and no active alarms. The fixed workload averaged 85 transactions per minute. Production acceptance remains on hold.

# Contract 9.37.0 local measurements

These synthetic observations use Docker on an Intel Core i5-6400 at 2.70 GHz, 4 logical CPUs and 11,921 MiB visible memory. The network is loopback. Other local jobs could overlap. The pilot and burst exercises used different storage and builds during development. Repeat on the target host before promising service levels.

## Two-hour local load test through migration 123

The disposable pilot completed 600 rounds in 7,200 seconds with zero failures. Each 12-second round ran nine parallel counter sales and two waves of four family orders across schools A–D. Four Chromium queues and 21 API sessions stayed on one database. The final totals were 5,400 counter checkouts, 4,800 closed family orders and 10,200 each of invoices, receipts and cash debits. The stock check found no outstanding holds or negative stock. Independent reconciliation passed.

| Operation | Samples | Median ms | p95 ms | Maximum ms | p95 limit ms |
|---|---:|---:|---:|---:|---:|
| Counter checkout | 5,400 | 51 | 120 | 364 | 2,000 |
| Reviewer approval | 4,800 | 174 | 310 | 920 | 2,000 |
| Submission to visible queue row | 4,800 | 1,325 | 1,838 | 2,426 | 3,000 |
| Family submission | 4,800 | 15 | 48 | 170 | Unspecified |

The worker processed 58,809 jobs with 877 ms maximum observed lag and none pending at completion. The final ten-minute window contained 850 sales, zero slow sales and no active health alarms. Peak sampled memory was 2,805 MiB, peak database connections 12 and average CPU 42% of one core. [Saved measurements and checkpoints](../evidence/v9-soak-123.json) use elapsed time at round completion before the scheduled pause.

Reproduce with `APP_ENV=test NBBH_DRILL=disposable bash scripts/pilot-load.sh --soak` in a fresh test container with the test MFA key configured. The run used two CPUs, 4 GiB memory, a 2,000 MiB temporary filesystem and synthetic opening stock of 2,000 units per active event SKU in the seed. This opt-in stock level uses the regular opening movements and journal valuation. Default stock fixtures are unchanged. Regression jobs shared the host in separate containers. The test used the application snapshot at launch, before the later document and import changes. It measures a fixed workload averaging 85 transactions per minute, with pauses between bursts. It does not establish maximum throughput or real-site latency.

## Fifteen-minute reviewer queue trials through migration 123

Each run used 25 sessions at four schools, four connected browser queues, 30 rounds spaced 30 seconds apart, 240 completed school orders and 270 counter sales. Each disposable container had two CPU cores and 4 GiB. The comparison runs overlapped one another and other local development jobs. Use these observations for regression checks only. They do not establish peak site capacity or isolate the effect of any one change.

The harness originally missed the filtered queue URL during setup. Both timed runs matched its pathname, preserved location checks and used the same latency limits. The four-second polling baseline missed the queue limit and stopped before final reconciliation. The revised ready queue polls every two seconds for reviewers, skips overlapping reads and refreshes on return to the tab. History and other roles retain the four-second interval.

| Operation | Samples per run | Baseline p95 ms | Revised p95 ms | Limit ms |
|---|---:|---:|---:|---:|
| checkout | 270 | 166 | 169 | 2000 |
| approval | 240 | 199 | 346 | 2000 |
| queue | 240 | 4324 | 2375 | 3000 |
| guest | 240 | 45 | 73 | Unspecified |

The revised trial completed with zero failures, 2949 processed jobs, zero pending jobs, 824 ms maximum recorded job lag, 12 peak connections and 1309 MiB peak memory. No final health alarms were active. Reconciliation passed. See [paired measurements](../evidence/v9-queue-pilots-123.json). Reproduce in a fresh local test container using APP_ENV=test NBBH_DRILL=disposable bash scripts/pilot-load.sh.

## Post-merge bursts through migration 122

On the local development build based on a76eb82, `NBBH_DRILL=disposable bash scripts/v9-load.sh` ran four bursts against one fresh test database. Each guest created a session and submitted a quote. Each cashier used a distinct device. Durations include local contention and do not predict hosted capacity.

| Cashiers + guests | Search p95 ms | Checkout p95 ms | Guest submission p95 ms | Errors |
|---|---:|---:|---:|---:|
| 4 + 4 | 83 | 96 | 238 | 0 |
| 25 + 25 | 214 | 450 | 979 | 0 |
| 50 + 50 | 141 | 454 | 1,342 | 0 |
| 100 + 100 | 325 | 698 | 2,439 | 0 |

All 179 invoices had unique numbers. All 179 guest submissions succeeded. The final projection had zero pending invoices. Maximum observed outbox lag was 788 ms across 995 jobs. The readiness endpoint returned 503 while PostgreSQL was down. Readiness recovered and reconciliation matched byte for byte after restart. This drill covers a local restart. A restore from a remote backup still needs independent verification.

## Fifteen-minute pilot through migration 105

Four schools and 25 devices completed 30 rounds on a two-core, 4 GiB local container. All 240 guest orders and 270 counter sales passed. Reconciliation passed. No monitor alarms were active at the final probe. The 3,595 samples showed a peak of 12 database connections, 1,263 MiB and 30 outstanding jobs. CPU averaged 21% of one core including pauses. All 2,949 jobs finished with a maximum recorded lag of 697 ms.

| Operation | Samples | Median ms | P95 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Checkout | 270 | 66 | 124 | 197 |
| Approval | 240 | 79 | 152 | 470 |
| Connected reviewer queue | 240 | 1,803 | 2,313 | 2,334 |
| Guest submission | 240 | 11 | 26 | 72 |

These measurements include scripted pauses and loopback clients. They do not establish hosted capacity.

## Planning through migration 105

The disposable planning drill used 5,000 products, ten active schools, 50,000 school policies and four simultaneous tills with a two-core, 4 GiB limit. It stopped a worker waiting for the planning lock. Four sales then posted without the worker. Starting a new worker drained pending jobs 3,957 ms after those sales began. All 49,976 expected school shortages were present. With the worker running, a second group of four sales drained in 1,728 ms, with all 49,980 expected school shortages present. A repeat took 1,727 ms with no extra revisions. The worker also reported a proposal outside the school set. School counts exclude that proposal.

Eight checkout calls took 41–68 ms. Replaying the same keys returned the original receipt IDs. Eight invoices and eight receipts remained. The independent school comparison found no missing, duplicate or incorrect rows. Reconciliation passed. This is a single synthetic run on a memory-backed database.

## Four mixed bursts through migration 105

One isolated container had a two-core quota and a 4 GiB memory cap. PostgreSQL used the container filesystem. Each cashier posted a sale while an equal number of guests submitted school requests and an administrator fetched a live report. Measurements include client round trips over loopback.

| Cashiers + guests | Search p95 ms | Checkout p95 ms | Guest journey p95 ms | Peak DB connections | Mean cores used |
|---|---:|---:|---:|---:|---:|
| 4 + 4 | 70 | 170 | 412 | 11 | 0.67 |
| 25 + 25 | 151 | 608 | 1,124 | 18 | 1.04 |
| 50 + 50 | 172 | 1,106 | 2,417 | 18 | 1.27 |
| 100 + 100 | 233 | 1,841 | 4,986 | 18 | 1.01 |

No failed journeys. All 179 invoices were unique. The last concurrent report returned in 1,364 ms. Peak memory was 733 MiB. All 995 jobs drained with maximum observed lag of 1,002 ms. After an idle PostgreSQL stop, readiness failed and then recovered with identical reconciliation. The guest journey includes session creation, draft, estimate and submission. Its increasing duration warrants hosted testing before approving a peak event. This is a local engineering result only.

## Two-CPU, 4 GiB exercise through migration 093

The 30-round pilot completed 240 guest orders and 270 direct counter sales in 900 seconds with zero observed HTTP errors, 510 receipts and a successful reconciliation. The local Linux container had an aggregate CPU quota of two cores, a 4 GiB memory limit and no additional swap allowance. This includes the test driver, Chromium, the API, web servers, worker and a local memory-backed PostgreSQL cluster. Hosted network, storage, the per-service production quotas and real phones remain untested.

| Operation | Samples | Median ms | P95 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Checkout | 270 | 75 | 156 | 293 |
| Approval | 240 | 83 | 188 | 289 |
| Connected reviewer queue | 240 | 1813 | 2335 | 2399 |
| Guest submission | 240 | 10 | 41 | 70 |

At 250 ms intervals the observer collected 3,595 samples. Sampled memory reached 1,278 MiB. Mean CPU use was 21% of one core across the full interval including pauses. The peak database connection count was 12 including the observer. Up to 3 other connections were active at once. The observed backlog peaked at 31 jobs. All 2,949 jobs finished, with a maximum recorded delay of 700 ms. The pilot script checks the sample counts, checkout and approval P95 below 2,000 ms, connected queue P95 below 3,000 ms, outstanding jobs and integrity. A single smoke round cannot establish sustained performance.

## Earlier sustained four-school exercise

Run `APP_ENV=test NBBH_DRILL=disposable bash scripts/pilot-load.sh` in a fresh workspace with Chromium. The 900 second run used a memory-backed database, four connected Chromium reviewer pages, nine cashier sessions, eight family sessions and four packing sessions. It completed 30 rounds with 270 counter sales and 240 closed family orders. It recorded 510 invoices, receipts and cash postings, no failures, no held or negative stock and clean reconciliation. The timer for queue visibility began before submission committed. These are simulated sessions, not 25 hardware devices.

| Operation | Samples | Median ms | P95 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Checkout | 270 | 53 | 97 | 136 |
| Approval | 240 | 69 | 135 | 244 |
| Connected reviewer queue | 240 | 1806 | 2310 | 2338 |
| Guest submission | 240 | 11 | 23 | 47 |

## Concurrent bursts

An on-disk run of `scripts/v9-load.sh` after guest admission and product snapshot changes used separate staff sessions across four locations, concurrent guest sessions at one school and a live reporting request. Search measures an exact SKU. Each cell gives median / P95 in milliseconds.

| Cashiers + guests | Search | Checkout | Guest session through submit | Errors |
| --- | ---: | ---: | ---: | ---: |
| 4 + 4 | 50 / 57 | 101 / 133 | 316 / 338 | 0 |
| 25 + 25 | 121 / 171 | 481 / 920 | 1446 / 1492 | 0 |
| 50 + 50 | 89 / 129 | 574 / 900 | 1691 / 1823 | 0 |
| 100 + 100 | 118 / 160 | 1041 / 1453 | 2999 / 3477 | 0 |

179 unique invoices, zero duplicate invoice numbers and 995 jobs with maximum observed lag of 918 ms. Readiness and reconciliation recovered after database restart. The historical guest admission trial with four permits had 39 incomplete journeys at 100 + 100. The revised local limit of eight completed the full workload. Another successful run recorded checkout P95 of 2926 ms at 100 + 100, so repeated saturation remains a risk. The smaller hosted pool uses four public session permits and needs its own rehearsal.

# Contract 9.35.0 local bursts

The [verification record](../evidence/v9-verification-9.35.0.txt) covers a disposable local Docker environment with PostgreSQL, API and worker. Each burst used separate synthetic cashier sessions across four locations and the same number of concurrent guest journeys. Each guest session created a draft, received an estimate and submitted it. Search and checkout timings are separate requests. The guest column measures the whole journey.

| Cashiers + guests | Search P95 (ms) | Checkout P95 (ms) | Guest P95 (ms) | Errors |
| --- | ---: | ---: | ---: | ---: |
| 4 + 4 | 101 | 272 | 380 | 0 |
| 25 + 25 | 395 | 1208 | 1859 | 0 |
| 50 + 50 | 759 | 1268 | 2322 | 0 |
| 100 + 100 | 1227 | 3443 | 5632 | 0 |

The run ended with 179 invoices, zero duplicate invoice numbers and no unprocessed outbox entries. After a controlled database stop and restart, readiness returned and the reconciliation results matched. The maximum observed outbox completion delay was 713 ms. Connected screen delivery time was not measured.

Checkout exceeded two seconds at the highest concurrency. The 25-cashier burst stayed under two seconds, but pilot acceptance requires a sustained 15-minute test on the target network, including approvals and connected queue display. No payment provider or physical phone participated. The standard verification suite separately exercises distinct staff sessions during a worker outage.

# Contract 9.14.0 local regression

The [synthetic load run](../evidence/v9-regression-9.14.0.txt) used four staff sessions. At concurrency 50, search p95 was 109 ms and checkout p95 was 215 ms. At concurrency 100, search p95 was 151 ms and checkout p95 was 312 ms. Neither stage recorded an error. These timings describe the local fixture and cannot establish hosted capacity.

# Contract 9.13.0 local regression

The [regression drill](../evidence/v9-regression-9.13.0.txt) used four staff sessions. At concurrency 50, search p95 was 163 ms and checkout p95 was 293 ms. At concurrency 100, search p95 was 177 ms and checkout p95 was 444 ms. Those stages recorded zero errors. The stopped test cluster restored in 558 ms with matching controls. This measures a local synthetic run with no in-flight writes. Hosted capacity and live recovery remain unverified.

# Contract 9.12.0 catalogue query plans

Measured the SQL selected by the actual products handler using EXPLAIN ANALYZE and 5,000 synthetic products. The [initial run](../evidence/v9-catalogue-baseline-9.12.0.txt) calculated title trigrams during each search. The [revised run](../evidence/v9-catalogue-9.12.0.txt) used a generated column and materialized scores. The broad query matched 4,996 candidate titles. Its ranking statement took 640.249 ms initially and 51.840 ms after the change. For the narrower Geograpy query the same step took 11.413 ms initially and 17.993 ms after the change. Exact SKU and barcode queries used bitmap indexes and took 0.083 and 0.076 ms in the revised run.

These are individual database execution times under varying local load. They exclude application, network and earlier lookup steps. They do not establish a production percentile or a speedup for every query. Literal substring searches can still scan the entire catalogue. Measure production-sized title and local-name distributions before adopting a capacity target.

# Contract 9.11.0 local regression

The [mixed load drill](../evidence/v9-load-9.11.0.txt) ran equal numbers of cashier and guest sessions with one concurrent report per stage. Times are milliseconds. Invoice counts accumulate within this drill.

| Cashiers | Guests | Search p95 | Checkout p95 | Guest p95 | Report | Invoices |
| --- | --- | --- | --- | --- | --- | --- |
| 4 | 4 | 62 | 56 | 174 | 26 | 4 |
| 25 | 25 | 213 | 316 | 859 | 168 | 29 |
| 50 | 50 | 218 | 402 | 1005 | 284 | 79 |
| 100 | 100 | 367 | 653 | 1842 | 616 | 179 |

No failed requests or duplicate invoices occurred. The worker processed 995 jobs with maximum lag of 552 ms. Control totals matched after the simulated database outage. The separate [regression and restore](../evidence/v9-regression-9.11.0.txt) recovered 211 receipts at movement 647. These synthetic local results do not establish hosted capacity.

# Contract 9.10.0 local regression

The [9.10.0 regression](../evidence/v9-regression-9.10.0.txt) passed 83 Node tests, 28 browser workflows and the restart and restore. It ran in a Linux container with Node 24.24.0 and Chromium 156. Load stages used four staff sessions with zero errors. Checkout p95 at 4, 25, 50 and 100 concurrent requests was 93, 384, 1,041 and 1,978 ms. Search p95 was 52, 203, 415 and 617 ms. These timings include the shared desktop host and are not capacity evidence.

# Contract 9.8.0 local regression

The [9.8.0 regression](../evidence/v9-regression-9.8.0.txt) used four staff sessions. Checkout p95 at 4, 25, 50 and 100 concurrent requests was 16, 137, 225 and 384 ms. Search p95 was 12, 110, 112 and 280 ms.

The [separate mixed run](../evidence/v9-load-9.8.0.txt) used distinct cashier sessions with concurrent guests and a report request at each stage. All stages had zero failed requests, duplicate invoices and pending events at the control check. After the simulated database outage, reconciliation matched across 995 worker jobs. Maximum observed processing lag was 542 ms.

| Cashiers + guests | Search p95 ms | Checkout p95 ms | Guest p95 ms | Report ms | Total invoices |
|---|---:|---:|---:|---:|---:|
| 4 + 4 | 56 | 67 | 171 | 35 | 4 |
| 25 + 25 | 196 | 202 | 598 | 145 | 29 |
| 50 + 50 | 201 | 395 | 993 | 308 | 79 |
| 100 + 100 | 285 | 567 | 1567 | 467 | 179 |

These are synthetic local API timings. Report values are single observations. Real network, mobile camera, physical fulfilment and hosted capacity remain unmeasured.

# Contract 9.7.0 local regression

The [regression run](../evidence/v9-regression-9.7.0.txt) issued concurrent requests against a local database using four staff sessions. All eight stages returned zero errors. These timings measure this machine with synthetic data. They cannot establish capacity for 100 independent counters.

| Concurrent requests | Search p95 ms | Checkout p95 ms |
|---|---:|---:|
| 4 | 18 | 45 |
| 25 | 248 | 142 |
| 50 | 77 | 237 |
| 100 | 268 | 379 |

## Mixed traffic with individual sessions

The [separate 9.7.0 run](../evidence/v9-load-9.7.0.txt) paired distinct cashier and guest sessions. The report column shows a single concurrent request per stage. No request failed and no invoice was duplicated. Reconciliation matched before and after the intentional database outage. The worker completed 995 jobs with maximum observed lag of 573 ms.

| Cashiers + guests | Checkout p95 ms | Guest p95 ms | Report ms | Total invoices |
|---|---:|---:|---:|---:|
| 4 + 4 | 106 | 206 | 47 | 4 |
| 25 + 25 | 247 | 703 | 167 | 29 |
| 50 + 50 | 616 | 1421 | 422 | 79 |
| 100 + 100 | 601 | 1552 | 449 | 179 |

# Contract 9.4.0 mixed load with concurrent reports

The [isolated 9.4.0 run](../evidence/v9-load-9.4.0.txt) used a local Docker container with no outbound network. It paired distinct cashier sessions across four locations with the same number of guest sessions. One administrator requested a report as checkout began in each stage. Report timing is a single observation per stage. Checkout p95 measures the checkout request after the quote. Lag measures the longest delay from outbox insertion to worker completion within that stage.

| Counters and guests | Checkout p95 ms | Report ms | Max lag ms | Cumulative invoices |
|---|---:|---:|---:|---:|
| 4 + 4 | 86 | 38 | 448 | 4 |
| 25 + 25 | 312 | 182 | 523 | 29 |
| 50 + 50 | 486 | 407 | 597 | 79 |
| 100 + 100 | 964 | 838 | 579 | 179 |

All concurrent reports balanced to their own invoice rows. Each post-stage report also matched the invoice count in PostgreSQL. There were zero duplicate invoices, failed requests or pending events at the stage checks. The database restart preserved reconciliation across 995 outbox jobs. This run did not saturate a separate report queue or measure hosted capacity.

# Local synthetic mixed load · 23 December 2026

Three Docker Desktop runs ran with a 2 CPU and 4 GiB cgroup limit and no external network. Each level paired N distinct cashier credentials, device IDs and open shifts over four schools with N concurrent guest sessions for school A. The guest timer includes session creation, draft, estimate and submission. No physical phones, QR cameras, TLS, Caddy, web rendering or managed database were involved. The test process, API, worker and PostgreSQL shared one container. The local API pool permits 16 connections, while the hosted profile sets 10. Other Docker builds ran concurrently.

| Staff + guests | Search p95 ms | Checkout p95 ms | Guest p95 ms | DB connections sampled | CPU cores mean | Cumulative peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| 4 + 4 | 211 | 82 | 419 | 10 | 1.03 | 400 |
| 25 + 25 | 352 | 807 | 1,516 | 18 | 1.54 | 400 |
| 50 + 50 | 575 | 1,248 | 2,533 | 18 | 1.06 | 400 |
| 100 + 100 | 817 | 1,915 | 3,961 | 18 | 1.10 | 464 |

Instrumented repeat in evidence/v9-load-restart.txt. CPU is cgroup usage over each burst. Peak memory includes compilation. Connections sampled every 50 ms include the observer. All three runs completed with zero failed journeys, 179 distinct invoices, 179 receipts, ₹17,900 cash and matching journal per run. All 995 outbox jobs drained. Maximum observed lag was 819 ms on the repeat and 733 ms on the first run. The first 100 + 100 checkout p95 was 1,488 ms.

After the second burst, PostgreSQL was stopped. Readiness returned 503 and the worker reported unavailability. Both processes survived. Readiness recovered and the complete reconciliation JSON matched after restart at watermark 210. This was an idle interruption. No mid-payment failure was simulated.

The run used a local Node 24 test image with the updated scripts and sources mounted read-only. To repeat from source use docker build -f Dockerfile.load -t nbbh-load:ci . then docker run --rm --network none --cpus 2 --memory 4g nbbh-load:ci. The dedicated recipe passed locally on a third run (evidence/v9-load-ci.txt), including the database outage and identical reconciliation. It ran concurrently with a package installation and the Docker rehearsal. At 100 + 100 its search, checkout and guest p95 were 3,126 ms, 3,670 ms and 10,772 ms. Maximum job lag reached 1,206 ms. This variability needs a dedicated-host investigation. The GitHub job has not run.

Capacity remains unknown. Repeat for sustained periods with isolated app resources, a private managed DB and real devices. Include payment callbacks, offline recovery, power loss and failure during commits before sizing.

## 9.37 timed local pilot through 104

The 900-second run used one disposable container with a two-core quota, 4 GiB limit and temporary in-memory PostgreSQL storage. Four browser queues and 21 API sessions at four schools ran 30 rounds. All 240 guest orders closed and all 270 counter sales posted. No journeys failed. Exactly 510 invoices, receipts and cash journal entries were present. Reconciliation passed.

| Operation | Samples | Median ms | p95 ms | Maximum ms |
|---|---:|---:|---:|---:|
| Checkout | 270 | 83 | 111 | 182 |
| Approval | 240 | 78 | 159 | 278 |
| Queue | 240 | 1810 | 2339 | 2365 |
| Guest | 240 | 12 | 42 | 74 |

All 2,949 jobs drained with a maximum observed lag of 718 ms. Peak connections reached 12 and peak memory 1,269 MiB. Mean CPU was 21% of one core. The final monitor sample showed no alarms and no slow sales among 340 completed in its last ten minutes. This workload leaves idle time between rounds and excludes network travel, durable disk latency, payment-provider delays and device hardware. It cannot establish peak capacity.
