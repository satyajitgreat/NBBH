# Mumbai deployment design

Lightsail Linux, 2 vCPU and 4 GB, is the initial staging candidate. The existing ECS stack is an optional separate profile. Never apply its Terraform state to this host.

Caddy terminates HTTPS on distinct guest and staff domains. It forwards /api/v1 directly to the API and other paths to the corresponding Next server. Only the proxy publishes ports. The API checks the host against the operation and uses secure host-only cookies in staging. Keep the API port inaccessible outside the Compose network. The embedded Next rewrite remains for local compatibility.

PostgreSQL remains authoritative for sessions, shifts, commands, stock, journals, pickups and outbox. API and worker pools have ceilings of 10 and 2 per host. Add a report connection, an isolated migration connection and operational headroom. The worker updates a heartbeat after commit. The scheduled report waits 15 minutes between runs and allows three minutes for each reconciliation. Health requires a successful result within 18 minutes. A failed run clears the result. Compose allows 180 seconds for startup and the deployment waits up to 220 seconds for health. Private S3 versioning is specified for documents. Document upload and independent replication still require integration.

Production needs encrypted storage, a private endpoint, multi-zone availability and proven recovery. Lightsail HA is a candidate only. Retain the existing encrypted RDS design if requirements exceed Lightsail limits. Provisioning, network routing, grants, engine version, extension support, restore objectives and costs require target evidence. No schema or client version change is introduced.
