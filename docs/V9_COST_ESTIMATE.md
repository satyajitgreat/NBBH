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
