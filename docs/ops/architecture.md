# Deployment decision and constraints

**HOLD • Local evaluation only.** No legacy repository, authorized cloud account, inventory, data, release credentials or deployment history was present. The proposed cloud target uses AWS Mumbai (ap-south-1). Do not provision resources, change DNS or send SNS mail until the owner approves an itemized cost estimate, account, domain, recipients and release window. The application database guard intentionally rejects cloud settings. Never bypass this by presenting a live target as local. A reviewed cloud implementation with verified identity, production fiscal controls, migrations, secrets and TLS validation is a prerequisite.

## Local Docker option

Use Linux x86-64, Docker Engine with the Compose v2 plugin and OpenSSL. Stop any host-native services listening on ports 4100–4102. From repository root run the following.

```sh
scripts/compose-local.sh
docker compose ps -a
curl --fail http://127.0.0.1:4100/readyz
docker compose run --rm report
docker compose down
```

The script generates a disposable random database password once below a private 0700 directory. Never publish .local. Do not rotate that file independently of the database volume. PostgreSQL is only on the internal bridge. The one-shot local migration seeds on first creation and stores disposable credentials in a dedicated volume. To retrieve a single synthetic login in a private terminal, run the following without recording output. Do not include login data in evidence.

```sh
docker compose run --rm --no-deps --entrypoint node migrate -p "require('./.local/local/users.json').cashier"
```

Expected states are postgres and API healthy, migration exited 0, two web services and worker running. Staff use port 4101 and guests use 4102. Compose down retains both named volumes. Keep host-native and Compose records isolated. Container builds depend on exact image tags and package locks. Pin reviewed base digests before release.

## Proposed cloud architecture

The public edge exposes only HTTPS on two DNS names. ACM certificates, WAF rate limiting, host and path rules, access logs and security groups protect the load balancer. Next servers proxy to the private Cloud Map API. Fargate, RDS and interface endpoints are isolated across two availability zones without NAT. ECR, Secrets Manager, CloudWatch Logs and S3 have private paths. External payments, email adapters, OCR and model endpoints have no general internet route. Security groups allow web-to-API and core-to-database traffic. Internal HTTP needs separate risk review before production.

ECS services start at zero. The release job owns task revisions and desired counts. Two production replicas per service, rolling surge up to four per service, and up to 16 connections per core process imply at most 128 API and worker sessions plus 32 for two one-shot jobs. Reserve another 20 operations connections. Require measured database capacity above 180 before launch or reduce pool bounds. No automatic scaling. RDS PostgreSQL 17 is encrypted and configured for 35-day recovery and production Multi-AZ. Verify minor version availability and parameter groups at plan review. Versioned S3 buckets isolate originals, quarantine, exports, locked audit and edge logs. Permissions for app document writes, immutable independent replication, audit export, provider access and archive retention approval remain open.

Monthly estimate worksheet for the budget owner, assuming 730 hours. Price eight 0.5-vCPU / 1-GiB tasks in production and four in staging, health replacement surge, PostgreSQL instance and standby plus 50 GiB initial gp3 per database, PITR and snapshot copies, an ALB with LCUs, public IPv4, WAF rules and requests, eight interface endpoint AZ-hours per clock hour, Cloud Map queries, DNS, KMS, Secrets Manager, ECR image retention, S3 versions, Object Lock, log ingest, metrics, alarms, data transfer and taxes. No free tier assumed. Enter approved monthly USD for a dedicated account. The 80% email alert does not cap spend. Confirm subscriptions, run an alarm drill and document backup responders.

Reviewed references include [Terraform remote state](https://developer.hashicorp.com/terraform/language/backend/s3), [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html) and [ALB log encryption](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/enable-access-logging.html). Revalidate provider options, costs and region support before any apply.
