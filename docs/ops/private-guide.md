# Optional private task guide

Keep navigation available through the built-in rules at all times. The model can confirm a known route after authorization. It cannot submit forms, alter prices, choose a different route or access the database. The runtime sends the approved phrase, the permitted intent names and a constrained schema. It sends no customer or accounting rows.

## Deployment prerequisites

Keep the model on a business-controlled computer listening on loopback only. Configure an approved private WireGuard link with a dedicated application peer at 10.90.0.1 and a business PC peer at 10.90.0.2. Limit each peer to its counterpart's /32. Require the host firewall to reject port 11435 outside the tunnel, including attempts to use an alternative outbound route. Confirm the PC receives traffic only from the application peer. No public listener is needed.

On the PC run the pinned Caddy binary with infra/lightsail/ollama.Caddyfile. It binds the private peer address and forwards POST /api/chat to loopback. On the application host run a separate restricted Caddy process with infra/lightsail/guide.Caddyfile. Its listener is a Unix socket at /run/nbbh-guide/ollama.sock. Create a dedicated private directory readable and traversable by the API group, with the group inherited by the socket. Check socket permissions and the numeric container group assignment. Do not place other files or credentials in that directory.

Only after verifying private routing, set NBBH_LOCAL_GUIDE_MODEL to the locally installed model and add compose.guide.yml after the staging compose file. This adds a read-only directory mount to the API. The hosted API has no HTTP fallback. Local development uses loopback unless NBBH_GUIDE_SOCKET=1. Disable the optional layer by removing the overlay and model setting and replacing the API container. Neither a public model URL nor a direct Internet fallback is supported.

## Acceptance

Use Administration → Local task guide. Refresh after a permitted request. The health card reports this API process's attempts, accepted suggestions, recent failures, last valid response and cooldown. UNTESTED means no response has been observed yet. AVAILABLE describes the last valid response. Pause begins after three consecutive failures and lasts one minute. Only a subsequent recognized request probes the link. One inference runs per process at a time, with a 1.5 second timeout and an 8 KiB response limit.

Order help links focus visible controls without invoking them. Staff phrases such as payment exceptions, bank reconciliation, opening advances and payout proof use the same role and location checks as the guide. A cashier opening payout proof sees only their own returns. The administrator view includes independently verified cases. See [guest changes](service-9.37.md) for the separate two-step set editing flow. This flow works without a model.

The offline test scripts/guide-link-test.sh validates the two Caddy files and substitutes loopback addresses for the peers in a disconnected Linux container. tests/guide.mjs exercises timeout, concurrent calls, response size, redirect refusal and recovery. Validate routing and fallback on the actual private peers before enabling the model. Do not treat the local fixture as evidence of model accuracy or network isolation on those machines.
