#!/usr/bin/env bash
set -euo pipefail
# Run only in a fresh, disconnected container with empty tmpfs mounts.
[[ "$APP_ENV" == test && ! -e .local/auth && -f /.dockerenv ]]
[[ -z "$(ls -A /run/secrets)" && "$(ls /sys/class/net)" == lo ]]
export DB_HOST=fixture.ap-south-1.rds.amazonaws.com
[[ "$(getent hosts "$DB_HOST" | cut -d' ' -f1)" == 127.0.0.1 ]]
export STAFF_HOST=staff.example.invalid GUEST_HOST=guest.example.invalid
export FIXTURE_STAGE=staging
if [[ ${TEST_LIGHTSAIL_PRODUCTION:-} == yes ]]; then
  [[ ${TEST_EDGE:-} != yes ]]
  unset NBBH_DRILL
  export FIXTURE_STAGE=production DB_PROVIDER=lightsail CONTAINER=yes
  export STAFF_HOST=staff.nbbh.shop GUEST_HOST=nbbh.shop
  export NBBH_RELEASE_ID=local-fixture NBBH_RELEASE=$(openssl rand -hex 20)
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
trap 'if [[ -n "${api:-}" ]];then kill "$api" || true;wait "$api" || true;fi; pg_ctl -D "$d/data" stop -m fast' EXIT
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
export NODE_ENV=production APP_ENV=$FIXTURE_STAGE DB_ROLE=migrate
if [[ $APP_ENV == production ]]; then
  echo "unapproved" >/run/secrets/production_approval
  if node database/run.mjs 2>"$d/blocked"; then exit 1; fi
  grep -q 'Unapproved Lightsail release' "$d/blocked"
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
await db.query("grant select,insert,update,delete on all tables in schema public to nbbh_staging_app;grant usage on all sequences in schema public to nbbh_staging_app;revoke insert,update,delete,truncate on migrations from nbbh_staging_app;grant select on all tables in schema public to nbbh_staging_report".replaceAll("nbbh_staging","nbbh_"+process.env.APP_ENV));
await db.end();
JS
export DB_ROLE=report
if [[ $APP_ENV == production ]]; then
  node --input-type=module <<'JS'
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
import pg from "pg";
import {target} from "./database/target.mjs";
for(const DB_ROLE of ["app","migrate"]){
  const writer=new pg.Client(target({...process.env,DB_ROLE}).config);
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
for(const table of ["receipts","payment_evidence","guest_refunds","journal","migrations"]){
  await assert.rejects(db.query("delete from "+table+" where false"),{code:"42501"});
}
await db.end();
console.log("PASS hosted report role verifies recovery controls without ledger or migration write grants");
JS
export DB_ROLE=app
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
for i in {1..40};do curl -sf http://127.0.0.1:4100/readyz >/dev/null && break; sleep 1;done
if [[ "${TEST_EDGE:-}" == yes ]]; then source scripts/test-edge.sh; fi
node --test tests/hosted-auth.mjs
