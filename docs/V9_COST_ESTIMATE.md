# Monthly Mumbai planning estimate

Assume ₹90/USD for sensitivity, 730 hours, before tax, no introductory credits. This is a planning rate. Reprice before authorization. [AWS Lightsail prices](https://aws.amazon.com/lightsail/pricing/) provide the instance, database and load balancer figures. [Database FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html) describes HA and recovery.

| Profile | Linux host | Encrypted PostgreSQL | Load balancer | Storage, copies, monitoring | Total USD | INR |
|---|---:|---:|---:|---:|---:|---:|
| Economy rehearsal | 24 | 30 standard | 0 | 6 | 60 | 5,400 |
| Standard candidate | 24 | 60 HA | 0 | 6 | 90 | 8,100 |
| Peak candidate | 2 × 44 | 120 HA | 18 | 12 | 238 | 21,420 |

The $6 allowance assumes $1 for documents, $3 for encrypted copies and snapshots, $2 for logs, alerts and registry. Double those allowances at peak. These are reserves pending usage data. Assume no transfer overage and no separate worker. A separate 4 GB worker adds $24. Recheck Mumbai transfer allowances, cross-zone data, backup retention, object requests, registry, staging uptime, DNS, messaging, support and taxes. No recurring staging stack is included.

Standard exceeds ₹8,000 by ₹100 at this planning rate. Economy lacks production HA. No compliant budget fit has been proved. The original RDS db.m7g.large fallback is materially more expensive. A [third-party Mumbai estimate](https://cloud-credits.org/prices/rds/db-m7g-large/ap-south-1) of $0.24 per Single-AZ hour, doubled as a rough HA assumption, gives $350.40 monthly compute alone, $290.40 above the $60 HA bundle before gp3 and backup costs. Obtain a current AWS quote before selecting a class.

For a dedicated account, review infra/lightsail/budget.json and notifications.json, replace the invalid recipient and confirm delivery. $88 corresponds to ₹7,920 at the assumed rate. Alerts at 75%, 90% and 100% require an owner. They do not cap charges. Recalculate for exchange rates and obtain separate peak approval.

## Reproduce a monthly plan offline

Run `node scripts/cost-plan.mjs` for the table above or `node scripts/cost-plan.mjs demo/cost-scenario.json` for the sensitivity example. Use Node 24. The calculator only reads local files and never configures billing. Change the example inputs in a private copy. It reads the dollar limit and actual-spend thresholds from the deployment templates. Replace the placeholder recipients through controlled deployment and test real delivery separately.

The [public bundle and snapshot schedule](https://aws.amazon.com/lightsail/pricing/) lists 4 GB and 8 GB public IPv4 Linux plans at $24 and $44 per month. Allow for the Mumbai transfer reduction on instances. The 2 GB encrypted database costs $30 standard or $60 HA. Peak uses the $120 HA plan and an $18 balancer. The $15 standard database lacks the required encryption. Snapshot charges at $0.05 per stored GB-month imply $3 for 60 GB and $6 for 120 GB. Obtain actual retained sizes, including incremental copies. Verify recovery separately.

The deployment template creates a versioned S3 bucket. Document and monitoring reserves are planning assumptions. Replace documentsUSD with the S3 quote for current objects, earlier versions, backups, retrieval and requests. Use monitoringUSD for logs, alarms and registry, transferOverageUSD for chargeable traffic, stagingUSD for nonproduction and additionalServicesUSD for other costs including messaging, private connectivity and remote recovery. Explicit values replace the corresponding allowance across all three profiles. Use separate scenario files when peak volumes differ. A separate worker adds $24. Include its traffic and recovery in the other inputs.

Use a consistent pre-tax scope for actualUSD. The straight-line projection uses completed days and cannot predict seasonal spikes or one-time charges. For example, at ₹95/USD the configured $88 becomes ₹8,360. An $84 whole-dollar alert stays within ₹8,000. Spending $80 over 24 days in a 30-day month projects to ₹9,500. This is an illustration. No account data was used. The report always retains the release hold.
