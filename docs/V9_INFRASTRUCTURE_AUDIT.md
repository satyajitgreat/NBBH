# V9 baseline audit · HOLD

This historical baseline describes the original V8.1.6 Windows archive. For the current candidate see [release readiness](V9_PRODUCTION_READINESS.md). The extracted snapshot had no working Git metadata. history.bundle advertises integration fc627b290e8aa9901700f750521cf7f4931793c8. The earlier local artifact record references afb18a3. Neither identifies this changed tree. Preserve the bundle and original evidence. Rebuild and sign from a reviewed commit.

| Area | Observed baseline | Impact |
|---|---|---|
| Backend | Nest API, 74 operations in contract 8.1.6, generated client, role and location checks, shift control, hashed sessions, process-local limits | Local DB and HTTP origins only. Hosted settings, trusted proxy and production identity needed |
| Data | SQL 001–009, hash verification and transaction advisory lock 87001. pg pool 16. Worker locks 87002, sweeps holds, outbox and replenishment | Keep schema and worker. Budget connections across processes. No explicit CREATE EXTENSION found. Prove engine compatibility with actual migrations |
| Business | Cash checkout, paid pickup review, stock moves, school approval, loose fulfilment, credit and custody, exports and reconciliation | See docs/backend/progress.md for partial G0–G6 coverage. Returns, payment callbacks, OCR, full financial controls and imports remain incomplete |
| Clients | Next admin and customer, same-origin rewrites, Expo mobile pending commands and development profiles | Separate hosts. Pending-command recovery does not establish offline sale authority. Device signing and upgrades pending |
| Operations | Dockerfile has six non-root runtime targets, disposable Compose, ECS Terraform and release verifier, two workflows | Preserve ECS separately. Its task and target approvals cannot authorize a Lightsail host. Keep local seed isolated |
| Proof | Prior evidence records 55 tests, 12 browser journeys, restart and synthetic recovery. Load uses four sessions | Repeat on candidate. No cloud, sustained load, independent restore, signed device or pilot proof |

The release checklist remains blank. No gate is fully accepted. Priority is a reproducible isolated rehearsal, then hosted configuration and recovery controls before any release.
