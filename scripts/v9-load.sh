#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ! -e .local/test && ${NBBH_DRILL:-} == disposable ]]
mkdir -p .local
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
if ! command -v openssl >/dev/null; then
  openssl() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
fi
source scripts/db.sh
node database/run.mjs --seed
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
trap 'kill "$api" "$worker" 2>/dev/null || true; wait || true; pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
node --input-type=module <<'JS'
import { setTimeout as wait } from 'node:timers/promises';
for(let i=0;i<60;i++) {
  if(await fetch("http://127.0.0.1:4100/readyz").then(r=>r.ok).catch(()=>false)) process.exit(0);
  await wait(500);
}
process.exit(1);
JS
node tests/load.mjs --devices
sleep 3
node scripts/reconcile.mjs | tee .local/before.json
pg_ctl -D "$d/data" stop -m fast -t 120
node -e 'fetch("http://127.0.0.1:4100/readyz").then(r=>{if(r.status!==503)process.exit(1)})'
source scripts/db.sh
sleep 3
kill -0 "$worker" "$api"
node -e 'fetch("http://127.0.0.1:4100/readyz").then(r=>{if(!r.ok)process.exit(1)})'
node scripts/reconcile.mjs >.local/after.json
node -e 'const fs=require("fs"); require("assert").equal(fs.readFileSync(".local/before.json","utf8"),fs.readFileSync(".local/after.json","utf8"))'
echo "PASS DB restart, readiness recovery and identical reconciliation"
node --input-type=module <<'JS'
import pg from "pg";
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
console.log((await db.query("select count(*) jobs, round(max(extract(epoch from done-at))*1000) max_lag_ms from outbox")).rows);
await db.end();
JS
