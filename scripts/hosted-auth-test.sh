#!/usr/bin/env bash
set -euo pipefail
# Run only in a fresh, disconnected container with empty tmpfs mounts.
[[ "$APP_ENV" == test && ! -e .local/auth && -f /.dockerenv ]]
[[ -z "$(ls -A /run/secrets)" && "$(ls /sys/class/net)" == lo ]]
export DB_HOST=fixture.ap-south-1.rds.amazonaws.com
[[ "$(getent hosts "$DB_HOST" | cut -d' ' -f1)" == 127.0.0.1 ]]
export STAFF_HOST=staff.example.invalid GUEST_HOST=guest.example.invalid
export FIXTURE_STAGE=staging
if [[ ${TEST_LIGHTSAIL_PRODUCTION:-} == yes || ${TEST_ECS:-} == yes ]]; then
  [[ ${TEST_EDGE:-} != yes ]]
  unset NBBH_DRILL
  export FIXTURE_STAGE=production DB_PROVIDER=lightsail CONTAINER=yes
  export STAFF_HOST=staff.nbbh.shop GUEST_HOST=nbbh.shop
  NBBH_RELEASE=$(openssl rand -hex 20)
  export NBBH_RELEASE_ID=local-fixture NBBH_RELEASE
fi
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PWD/node_modules/.bin:$PATH"
umask 077
tsc
mkdir .local/auth
d="$PWD/.local/auth"
openssl rand -hex 32 >"$d/master"
openssl rand -hex 32 >/run/secrets/mfa_key
openssl rand -hex 32 >/run/secrets/db_password
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$DB_HOST" -addext "subjectAltName=DNS:$DB_HOST" -keyout "$d/key" -out /run/secrets/db_ca 2>"$d/openssl.log"
initdb -D "$d/data" -U fixture --pwfile="$d/master" -A scram-sha-256 --locale=C -E UTF8 >"$d/init.log"
pg_ctl -D "$d/data" -l "$d/server.log" -o "-h 127.0.0.1 -p 5432 -c unix_socket_directories='' -c ssl=on -c ssl_cert_file=/run/secrets/db_ca -c ssl_key_file=$d/key" start || { cat "$d/server.log";exit 1; }
trap 'if [[ -n "${api:-}" ]];then kill "$api" || true;wait "$api" || true;fi; pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
node --input-type=module <<'JS'
import pg from "pg";
import fs from "node:fs";
const db=new pg.Client({host:"127.0.0.1",database:"postgres",user:"fixture",password:fs.readFileSync(".local/auth/master","utf8").trim()});
await db.connect();
const pass=fs.readFileSync("/run/secrets/db_password","utf8").trim();
const name="nbbh_"+process.env.FIXTURE_STAGE;
for(const role of ["migrate","app","report"])await db.query("create role "+name+"_"+role+" login password '"+pass+"'");
await db.query("create database "+name+" owner "+name+"_migrate");
await db.end();
JS
export NODE_ENV=production APP_ENV=$FIXTURE_STAGE DB_ROLE=migrate SERVICE=migrate
if [[ ${TEST_ECS:-} == yes ]]; then
  export DB_PROVIDER=ecs AWS_EXECUTION_ENV=AWS_ECS_FARGATE
  NBBH_ECS_CA=$(cat /run/secrets/db_ca)
  NBBH_ECS_PASSWORD=$(cat /run/secrets/db_password)
  export NBBH_ECS_CA NBBH_ECS_PASSWORD
fi
if [[ $APP_ENV == production ]]; then
  echo "unapproved" >/run/secrets/production_approval
  if node database/run.mjs 2>"$d/blocked"; then exit 1; fi
  grep -Eq 'Unapproved (Lightsail|ECS) release' "$d/blocked"
  if [[ $DB_PROVIDER == ecs ]]; then
    export NBBH_ECS_APPROVAL="ecs $GUEST_HOST $DB_HOST $NBBH_RELEASE_ID $NBBH_RELEASE"
  fi
  echo "lightsail $GUEST_HOST $DB_HOST $NBBH_RELEASE_ID $NBBH_RELEASE" >/run/secrets/production_approval
  if node database/run.mjs --seed 2>"$d/blocked"; then exit 1; fi
  grep -q 'Unapproved migration' "$d/blocked"
fi
node database/run.mjs
node --input-type=module <<'JS'
import pg from "pg";
import {target} from "./database/target.mjs";
const db=new pg.Client(target().config);
await db.connect();
await db.query("grant select,insert,update,delete on all tables in schema public to nbbh_staging_app;grant usage on all sequences in schema public to nbbh_staging_app;revoke insert,update,delete,truncate on migrations from nbbh_staging_app;grant select on all tables in schema public to nbbh_staging_report;revoke all on sessions,staff_identity,staff_invites,staff_sessions from nbbh_staging_report".replaceAll("nbbh_staging","nbbh_"+process.env.APP_ENV));
await db.end();
JS
export DB_ROLE=report SERVICE=report
mkdir "$d/documents"
# Empty snapshots are readable by report but can never establish coverage.
if node scripts/document-check.mjs "$d/documents" >"$d/empty.json"; then exit 1; fi
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const result=JSON.parse(readFileSync(".local/auth/empty.json"));
assert.equal(result.ok,false);
assert.equal(result.links,0);
assert.equal(result.files,0);
assert.match(result.manifest,/^[a-f0-9]{64}$/);
JS
if [[ $APP_ENV == production ]]; then
  node --input-type=module <<'JS'
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
import pg from "pg";
import {target} from "./database/target.mjs";
for(const DB_ROLE of ["app","migrate"]){
  const writer=new pg.Client(target({...process.env,DB_ROLE,SERVICE:DB_ROLE==="app"?"api":"migrate"}).config);
  await writer.connect();
  try{
    const close=spawnSync(process.execPath,["scripts/reconcile.mjs","--cutover"],{encoding:"utf8"});
    assert.equal(close.status,1);
    assert.match(close.stderr,/Drain business database connections/);
  }finally{await writer.end()}
}
console.log("PASS cutover refuses open application and migration sessions");
JS
fi
node scripts/reconcile.mjs --cutover >"$d/close.json"
if [[ ${TEST_ECS:-} == yes ]]; then
  expected=$(node -p 'require("./.local/auth/close.json").controlDigest')
  [[ $expected =~ ^[a-f0-9]{64}$ ]]
  NBBH_SOURCE_CONTROL_SHA256=$expected node scripts/reconcile.mjs --cutover >"$d/recheck.json"
  if NBBH_SOURCE_CONTROL_SHA256=$(printf '%064d' 0) node scripts/reconcile.mjs --cutover 2>"$d/blocked"; then exit 1; fi
  grep -q 'Recovery control mismatch' "$d/blocked"
  echo "PASS cutover rechecks approved business digest"
fi
NBBH_RECOVERY_CONTROLS=1 node scripts/reconcile.mjs >"$d/report.json"
node --input-type=module <<'JS'
import pg from "pg";
import {target} from "./database/target.mjs";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const result=JSON.parse(readFileSync(".local/auth/report.json"));
assert.equal(result.ok,true);
assert.match(result.controlDigest,/^[a-f0-9]{64}$/);
const db=new pg.Client(target().config);
await db.connect();
for(const table of ["sessions","staff_identity","staff_invites","staff_sessions"]){
  await assert.rejects(db.query("select 1 from "+table+" limit 0"),{code:"42501"});
}
for(const table of ["receipts","payment_evidence","guest_refunds","journal","migrations"]){
  await assert.rejects(db.query("delete from "+table+" where false"),{code:"42501"});
}
await db.end();
console.log("PASS hosted report role verifies recovery controls without ledger or migration write grants");
JS
export DB_ROLE=app SERVICE=api
if node scripts/document-check.mjs "$d/documents" >"$d/forbidden.json" 2>"$d/denied"; then exit 1; fi
[[ ! -s "$d/forbidden.json" ]]
grep -q 'Document verification unavailable' "$d/denied"
echo "PASS document verification rejects empty evidence and refuses the application role"
if [[ ${DB_PROVIDER:-} == ecs ]]; then
  SERVICE=worker node dist/apps/worker/main.js >"$d/worker.log" 2>&1 & worker=$!
  node --input-type=module <<'JS'
import pg from "pg";
import {target} from "./database/target.mjs";
import assert from "node:assert/strict";
const db=new pg.Client(target().config);
await db.connect();
try{
  for(let i=0;i<40;i++){
    if((await db.query("select 1 from planning_worker where heartbeat>now()-interval '15 seconds'")).rowCount)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.equal((await db.query("select count(*)::int pulses from planning_worker where heartbeat>now()-interval '15 seconds'")).rows[0].pulses,1);
}finally{await db.end()}
JS
  kill "$worker"
  wait "$worker"
  [[ ! -s "$d/worker.log" && ! -f /tmp/sweep ]]
  echo "PASS worker heartbeat without API key or local sweep file"
  if NBBH_ECS_MFA_KEY=invalid node -e 'import("./dist/apps/api/identity.js")' 2>"$d/blocked";then exit 1;fi
  grep -q 'MFA encryption key missing' "$d/blocked"
  NBBH_ECS_MFA_KEY=$(cat /run/secrets/mfa_key)
  export NBBH_ECS_MFA_KEY
fi
if NBBH_RECOVERY_CONTROLS=1 node scripts/reconcile.mjs 2>"$d/denied"; then exit 1; fi
grep -q 'Invalid report role' "$d/denied"
node --input-type=module <<'JS'
import pg from "pg";
import {target} from "./database/target.mjs";
import assert from "node:assert/strict";
const db=new pg.Client(target().config);
await db.connect();
await assert.rejects(db.query("update migrations set hash=hash where false"),{code:"42501"});
await db.end();
console.log("PASS hosted application role cannot change migration history");
JS
node scripts/staff-invites.mjs bootstrap hostedadmin hosted@example.invalid shop >"$d/id"
node dist/apps/api/main.js & api=$!
for i in {1..40};do curl -q --noproxy '*' --max-time 3 -sf http://127.0.0.1:4100/readyz >/dev/null && break; sleep 1;done
kill -0 "$api"
curl -q --noproxy '*' --max-time 5 -fsS http://127.0.0.1:4100/readyz >/dev/null
if [[ "${TEST_EDGE:-}" == yes ]]; then source scripts/test-edge.sh; fi
node --test tests/hosted-auth.mjs
