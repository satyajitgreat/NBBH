#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ! -e .local/test && ${NBBH_DRILL:-} == disposable ]]
[[ $# == 0 || ( $# == 1 && $1 == --staff ) ]] || exit 2
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
if ! command -v openssl >/dev/null; then
  openssl() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
fi
cleanup_load() {
  for pid in "${worker:-}" "${api:-}"; do
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  wait || true
  if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast -t 120; fi
}
trap cleanup_load EXIT
source scripts/db.sh
node database/run.mjs --seed
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
wait_ready() {
kill -0 "$api"
kill -0 "$worker"
node --input-type=module <<'JS'
import { setTimeout as wait } from 'node:timers/promises';
for(let i=0;i<60;i++) {
  if(await fetch("http://127.0.0.1:4100/readyz",{redirect:"error",signal:AbortSignal.timeout(2500)}).then(r=>r.ok).catch(()=>false)) process.exit(0);
  await wait(500);
}
process.exit(1);
JS
kill -0 "$api"
kill -0 "$worker"
}
wait_ready
if [[ ${1:-} == --staff ]]; then
  # Reproduce the cashier-only worker interruption without other browser suites.
  kill -KILL "$worker"
  wait "$worker" || true
  unset worker
  node tests/load.mjs --staff
  node --input-type=module <<'JS'
import assert from "node:assert/strict";
import pg from "pg";
import { target } from "./database/target.mjs";
const db = new pg.Client(target().config);
await db.connect();
try {
  const {rows:[totals]} = await db.query(`select count(*)::int as sales,
    count(distinct resource)::int as invoices, count(done)::int as processed
    from outbox where op='checkout'`);
  assert.deepEqual(totals, {sales:179, invoices:179, processed:0});
  console.log("PASS one pending job per checkout while the worker was stopped");
} finally { await db.end(); }
JS
  node dist/apps/worker/main.js & worker=$!
else
  node tests/load.mjs --devices
fi
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs | tee .local/before.json
pg_ctl -D "$d/data" stop -m fast -t 120
node -e 'fetch("http://127.0.0.1:4100/readyz",{redirect:"error",signal:AbortSignal.timeout(8000)}).then(r=>{if(r.status!==503)process.exit(1)})'
source scripts/db.sh
wait_ready
node scripts/wait-test-outbox.mjs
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
