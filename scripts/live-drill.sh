#!/usr/bin/env bash
# Isolated synthetic till. Never open an existing database.
set -euo pipefail
umask 077
unset PGHOSTADDR PGOPTIONS PGSERVICE PGSERVICEFILE PGDATABASE
[[ "$APP_ENV" = test && "$NBBH_DRILL" = disposable && ! -e .local/test && ! -L .local/test && ! -e .local/recovery && ! -L .local/recovery ]]
for tool in pg_dump pg_restore; do command -v "$tool" >/dev/null; done
export NBBH_RECOVERY_CONTROLS=1
NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
export NBBH_TEST_MFA_KEY
node_modules/.bin/tsc
source scripts/db.sh
cleanup(){
  local failed=0
  if [[ -n ${worker:-} ]];then kill "$worker" || true; wait "$worker" || true;fi
  if [[ -n ${api:-} ]];then kill "$api" || true; wait "$api" || true;fi
  for dir in .local/test .local/recovery .local/test/pitr; do
    if test -f "$dir/data/postmaster.pid";then pg_ctl -D "$dir/data" stop -m fast -t 120 || failed=1;fi
  done
  return "$failed"
}
trap cleanup EXIT
node database/run.mjs --seed
# Start from a clean, stopped physical baseline. WAL stays inside the disposable workspace.
pg_ctl -D "$d/data" stop -m fast -t 120
mkdir -m 700 "$d/archive" "$d/pitr"
cp -a "$d/data" "$d/pitr/data"
cat >>"$d/data/postgresql.conf" <<'CONF'
archive_mode = on
archive_command = 'test ! -f ../archive/%f && cp %p ../archive/%f'
CONF
source scripts/db.sh
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
for _ in {1..60};do
  if curl -q --noproxy '*' --max-time 3 -sf http://127.0.0.1:4100/readyz >/dev/null;then break;fi
  kill -0 "$api"
  kill -0 "$worker"
  sleep 1
done
kill -0 "$api"
kill -0 "$worker"
curl -q --noproxy '*' --max-time 5 -fsS http://127.0.0.1:4100/readyz >/dev/null
export PGHOST=127.0.0.1 PGPORT=55432 PGUSER=nbbh
PGPASSWORD=$(cat "$d/pass")
export PGPASSWORD
node tests/live-drill.mjs
kill "$worker"
wait "$worker"
unset worker
kill "$api"
wait "$api" || true
unset api
node scripts/reconcile.mjs >.local/test/live-control
node tests/live-drill.mjs --mark
pg_ctl -D "$d/data" stop -m fast -t 120
# Recover the independent copy to the named point. Refuse to continue if
# PostgreSQL skipped the target or included the later marker transaction.
pitr="$d/pitr"
cat >>"$pitr/data/postgresql.conf" <<'CONF'
restore_command = 'cp ../../archive/%f %p'
recovery_target_name = 'nbbh_verified_till'
recovery_target_action = 'promote'
archive_mode = off
CONF
touch "$pitr/data/recovery.signal"
pg_ctl -D "$pitr/data" -l "$pitr/replay.log" -o "-h 127.0.0.1 -p 55436 -c unix_socket_directories='' -c hot_standby=off" start -t 120 || { tail -30 "$pitr/replay.log"; exit 1; }
(
 export DATABASE_URL="postgresql://nbbh:$PGPASSWORD@127.0.0.1:55436/nbbh_test"
 node tests/live-drill.mjs --replay
 node scripts/reconcile.mjs --verify-sequences >.local/test/pitr-control
 diff -u .local/test/live-control .local/test/pitr-control
 echo 'PASS independent physical replay matches all live reconciliation fields'
)
pg_ctl -D "$pitr/data" stop -m fast -t 120
export APP_ENV=recovery
source scripts/db.sh
export PGPORT=55433
PGPASSWORD=$(cat "$d/pass")
export PGPASSWORD
pg_restore -e --single-transaction -d nbbh_recovery .local/test/live.dump
expected=$(node -p 'JSON.parse(require("fs").readFileSync(".local/test/snapshot-control")).controlDigest')
NBBH_SOURCE_CONTROL_SHA256="$expected" node scripts/reconcile.mjs >.local/test/restored-control
node tests/recovery-controls.mjs
diff -u .local/test/snapshot-control .local/test/restored-control
node tests/live-drill.mjs --verify
