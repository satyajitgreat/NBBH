# Distribution season

1. Replay the four-counter workload and 25, 50 and 100 distinct devices with representative school stock and order bursts. Capture CPU, memory, connection saturation, queue age, error rates, p95 and post-run controls. Obtain latency targets before sizing.
2. If the host saturates first, rehearse a larger replacement from reviewed images with the same private DB. Keep overlapping assets, verify TLS, drain writes and switch the static IP only after controls agree. Preserve the previous host.
3. If DB latency dominates, test a larger managed class and its failover first. Keep combined pool capacity below the server limit with operator reserve. Split the worker only if queue delay warrants it. The existing advisory lock serializes each sweep.
4. Before adding replicas, extend shared enforcement beyond identity and sensitive pickup or recovery limits, centralize certificate termination, test proxy trust and avoid duplicate maintenance. Use a load balancer and verify health, client IP and sessions across hosts.
5. After peak, reconcile all queues and pickups. Rehearse a fresh smaller host, shift traffic back and monitor a full shift. Do not assume in-place disk downsizing. Retire resources only with specific approval.

## Reading the disposable load checks

Run `bash scripts/v9-load.sh --staff` and `bash scripts/v9-load.sh` separately in fresh test workspaces. Both require the disposable test environment. The staff check stops the worker deliberately, verifies one queued checkout job per distinct invoice and then restarts the worker. The mixed check adds an equal number of guest journeys to each staff wave. For example, 100 staff plus 100 families operate concurrently in the last wave. Each family starts a session, drafts an order, requests an estimate and submits it.

The local metrics histogram uses the guest_session label for new family sessions, including time waiting for admission. Guest cash payments remain separate. Compare the guest journey time with the individual step times. Adding percentiles does not give the journey percentile. The connection count includes the sampler. CPU is expressed as a percentage of one core during the requests. Memory is the container peak since startup and can include compilation. Use the reported queue age together with the test mode because the staff run includes an intentional outage. Confirm zero failed operations, the expected number of distinct invoices and receipts, and matching reconciliation after database restart. Collect hosted timings separately before accepting a service target.
