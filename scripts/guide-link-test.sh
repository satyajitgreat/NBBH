#!/usr/bin/env bash
# Validate both configurations and run a loopback-only tunnel substitute.
set -euo pipefail
[[ "$APP_ENV" == test && -f /.dockerenv && "$(ls /sys/class/net)" == lo ]]
umask 077
d=$(mktemp -d "$PWD/.local/link-XXXXXX")
export XDG_CONFIG_HOME="$d/config" XDG_DATA_HOME="$d/data" GUIDE_SOCKET="$d/ollama.sock"
for site in guide ollama; do
  file="infra/lightsail/$site.Caddyfile"
  caddy validate --config "$file" --adapter caddyfile
  sed -e "s|/run/nbbh-guide/ollama.sock|$GUIDE_SOCKET|g" -e 's/10\.90\.0\.2/127.0.0.1/g;s/10\.90\.0\.1/127.0.0.1/g' "$file" >"$d/$site"
done
caddy run --config "$d/guide" --adapter caddyfile >"$d/guide.log" 2>&1 & gateway=$!
caddy run --config "$d/ollama" --adapter caddyfile >"$d/ollama.log" 2>&1 & peer=$!
trap 'kill "$gateway" "$peer" 2>/dev/null || true; wait || true' EXIT
for n in {1..50}; do
  if [[ -S "$GUIDE_SOCKET" ]] && curl --silent -o /dev/null http://127.0.0.1:11435/;then break;fi
  sleep .1
done
test -S "$GUIDE_SOCKET" || { tail "$d/guide.log";exit 1; }
status=$(curl --silent --unix-socket "$GUIDE_SOCKET" -o /dev/null -w "%{http_code}" http://localhost/api/tags)
test "$status" = 403
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {classifier,privateGuideTransport} from "./apps/api/taskGuide.ts";
const server=createServer(async(req,res)=>{
 assert.equal(req.url,"/api/chat");
 assert.equal(req.method,"POST");
 const data=[];
 for await(const part of req)data.push(part);
 const request=JSON.parse(Buffer.concat(data));
 assert.equal(request.messages.at(-1).content,"exchange");
 const content={intent:"refund",language2:null,language3:null,classLabel:null,schoolLabel:null,itemLabel:null,quantity:null};
 res.setHeader("content-type","application/json");
 res.end(JSON.stringify({message:{content:JSON.stringify(content)}}));
});
await new Promise(r=>server.listen(11434,"127.0.0.1",r));
const guide=classifier("fixture",privateGuideTransport(process.env.GUIDE_SOCKET));
try{assert.equal(await guide("exchange","refund",["refund"]),true)}
finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
assert.equal(await guide("exchange","refund",["refund"]),false);
assert.equal(guide.health().state,"DEGRADED");
console.log("PASS private socket and both filtered gateways, forbidden path and unavailable local model fallback");
JS
