#!/usr/bin/env bash
# Sourced only from hosted-auth-test.sh inside its isolated disposable container.
set -euo pipefail
[[ "$STAFF_HOST" == staff.example.invalid && "$GUEST_HOST" == guest.example.invalid ]]
export NEXT_TELEMETRY_DISABLED=1
for site in admin customer;do next build apps/$site --webpack;done
next start apps/admin -p 4101 -H 127.0.0.1 & adminpid=$!
next start apps/customer -p 4102 -H 127.0.0.1 & guestpid=$!
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$STAFF_HOST" -addext "subjectAltName=DNS:$STAFF_HOST,DNS:$GUEST_HOST" -keyout "$d/edge-key" -out "$d/edge-cert" 2>"$d/tls.log"
# Preserve production host matchers, response headers, proxies and path handling.
# Replace automatic certificate provisioning and HTTP redirects only.
sed -e '/admin off/a\    https_port 443\n    auto_https disable_redirects' -e '/^    import erp/i\    tls /app/.local/auth/edge-cert /app/.local/auth/edge-key' Caddyfile >"$d/Caddyfile"
caddy validate --config "$d/Caddyfile" --adapter caddyfile
caddy run --config "$d/Caddyfile" --adapter caddyfile >"$d/caddy.log" 2>&1 & edgepid=$!
trap 'kill "$edgepid" "$adminpid" "$guestpid" "$api" 2>/dev/null || true; wait || true; pg_ctl -D "$d/data" stop -m fast' EXIT
for port in 4101 4102; do curl --retry 15 --retry-connrefused --retry-delay 1 -sf "http://127.0.0.1:$port/" >/dev/null; done
# The upstream ports can be ready before Caddy binds the TLS listener.
curl --noproxy '*' --retry 15 --retry-connrefused --retry-delay 1 --max-time 5 --cacert "$d/edge-cert" -fsS "https://$STAFF_HOST/" >/dev/null || { cat "$d/caddy.log" >&2; exit 1; }
export NODE_EXTRA_CA_CERTS="$d/edge-cert"
node --input-type=module <<'JS'
import {checkIngress,certificateSignals} from "./scripts/check-ingress.mjs";
import assert from "node:assert/strict";
assert.deepEqual(await certificateSignals(process.env.STAFF_HOST,process.env.GUEST_HOST),["staff_certificate_due","guest_certificate_due"]);
console.log("PASS TLS expiry notice for both one-day fixture certificates");
await checkIngress(process.env.STAFF_HOST,process.env.GUEST_HOST,443);
for(const host of [process.env.STAFF_HOST,process.env.GUEST_HOST]){
 for(const path of ["/metrics","/version"]){
   const blocked=await fetch("https://"+host+path);
   if(blocked.status!==404)throw Error("Private probe exposed through web ingress");
 }
}
console.log("PASS local HTTPS staff and guest sites, headers, API routing and anonymous session isolation");
JS
