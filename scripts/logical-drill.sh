#!/usr/bin/env bash
# Restore the verified synthetic data into an independently initialized cluster.
set -euo pipefail
umask 077
unset PGHOSTADDR PGOPTIONS PGSERVICE PGSERVICEFILE PGDATABASE
exec 9>.local/workspace.lock
flock -n 9 || exit 1
test -f .local/test/verified
export NBBH_RECOVERY_CONTROLS=1
test ! -e .local/test/data/postmaster.pid
for binary in pg_dump pg_restore createdb; do command -v "$binary" >/dev/null; done
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
dir=$(mktemp -d "$PWD/.local/logical-XXXXXX")
cleanup(){
  for cluster in source target;do
    if test -f "$dir/$cluster/postmaster.pid";then pg_ctl -D "$dir/$cluster" stop -m fast;fi
  done
}
trap cleanup EXIT
cp -a .local/test/data "$dir/source"
start_cluster(){
  pg_ctl -D "$dir/$1" -l "$dir/$1.log" -o "-h 127.0.0.1 -p $2 -c unix_socket_directories=''" start
}
export PGHOST=127.0.0.1 PGUSER=nbbh PGPORT=55434
PGPASSWORD=$(cat .local/test/pass)
export PGPASSWORD
start_cluster source "$PGPORT"
pg_dump --no-password -Fc -f "$dir/verified.dump" nbbh_test
pg_ctl -D "$dir/source" stop -m fast
openssl rand -hex 32 >"$dir/pass"
initdb -D "$dir/target" -U nbbh --pwfile="$dir/pass" -A scram-sha-256 --locale=C -E UTF8 >"$dir/init.log"
PGPORT=55435
PGPASSWORD=$(cat "$dir/pass")
start_cluster target "$PGPORT"
createdb --no-password nbbh_recovery
pg_restore --no-password --single-transaction --exit-on-error -d nbbh_recovery "$dir/verified.dump"
APP_ENV=recovery DATABASE_URL="postgresql://nbbh:$PGPASSWORD@127.0.0.1:$PGPORT/nbbh_recovery" node scripts/reconcile.mjs >"$dir/results"
diff -u .local/test/control "$dir/results"
cat "$dir/results"
echo 'PASS logical dump and transactional restore to a separately initialized PostgreSQL cluster'
