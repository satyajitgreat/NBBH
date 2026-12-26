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
