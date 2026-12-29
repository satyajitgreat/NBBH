See [V9 readiness](../V9_PRODUCTION_READINESS.md) for the current decision. The following table is the prior V8 reference.

# Gate review • HOLD

As of 23 December 2026, cloud evidence was absent. The [8.1.6 progress report](../../NBBH-Progress-8.1.6.md) and [verification log](../../evidence/verify-816.txt) describe the historical V8 rehearsal.

| Gate | Implemented locally | Remaining proof and owner |
|---|---|---|
| D0 | Greenfield Mumbai target, provider lock, two-zone network, encrypted stores, ECS, edge, WAF and alarm definitions | Platform owner must validate provider IPC on a compatible runner, bootstrap restricted state and OIDC, confirm actual pricing, cost cap, DNS and region |
| D1 | Compose config validated including report profile, migration isolated from server startup | Engineer must build and restart all six targets on Docker Engine, verify grants, scoped credentials, container readiness and secret rotation |
| D2 | Two actionlint-checked GitHub workflows, manual promotion gates, 22 verifier tests | Release lead must configure protected environments, run all jobs and scans, sign immutable images and actual device binaries and verify transfer between accounts |
| D3 | Managed backup settings, protected database lifecycle and isolated restore procedure | Backup responder must prove PITR, independent object copies, key recovery, measured RTO/RPO and legacy control totals |
| D4 | Deployment health checks and signed evidence validation | QA must supply a restricted staging journey, physical device evidence, outage results, synthetic alarms and application-level metrics |
| D5 | Protected deployment command and migration-first rolling order | Owner must authorize exact target, expenditure, time and pilot, then perform one controlled sale and reconcile one complete shift |
| D6 | Verified prior task reference checks, no automatic down migration | Technical lead must rehearse compatible rollback in staging, retain prior binaries and prove offline data preservation |

The verifier tests exercise file, target, approval, expiry and digest logic. No signed fixture is valid release evidence. Neither workflow has run on GitHub. No Terraform apply or AWS call, cloud rollback, native signing or paid provisioning occurred. Commands intentionally refuse incomplete targets.
