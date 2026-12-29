#!/usr/bin/env bash
# Follow live-drill.sh inside the disposable Linux environment. Exercise the
# actual restore entry point with real encryption and a local storage fixture.
set -euo pipefail
umask 077
unset PGHOSTADDR PGOPTIONS PGSERVICE PGSERVICEFILE PGDATABASE
[[ "$APP_ENV" == test && "$NBBH_DRILL" == disposable ]]
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
for tool in psql pg_dump pg_restore createdb initdb pg_ctl age age-keygen; do command -v "$tool" >/dev/null; done
root=$(mktemp -d "$PWD/.local/archive-fixture-XXXXXX")
trap 'if [[ -f "$root/data/postmaster.pid" ]]; then pg_ctl -D "$root/data" stop -m fast -t 120; fi' EXIT
case "${1:-snapshot}" in
  snapshot)
    [[ -s .local/test/live.dump ]]
    dump=.local/test/live.dump
    expected=$(node -p 'JSON.parse(require("fs").readFileSync(".local/test/snapshot-control")).controlDigest')
    later=$(node -p 'JSON.parse(require("fs").readFileSync(".local/test/live-control")).controlDigest')
    ;;
  routing)
    [[ -d "$NBBH_RESTORED_DOCUMENTS" && -s .local/test/route-summary.json ]]
    dump="$root/routing.dump"
    expected=$(node -p 'require("./.local/test/ledger-control.json").controlDigest')
    later=$(printf '%064d' 0)
    PGPASSWORD=$(cat .local/test/pass) pg_dump -h 127.0.0.1 -U nbbh -p 55433 --no-password -Fc -f "$dump" nbbh_test
    ;;
  *) exit 2 ;;
esac
openssl rand -hex 32 >"$root/pass"
initdb -D "$root/data" -U nbbh --pwfile="$root/pass" -A scram-sha-256 --locale=C -E UTF8 >"$root/init.log"
export RECOVERY_PORT=55437 AWS_PROFILE=fixture AGE_IDENTITY="$root/identity"
PGPASSWORD=$(cat "$root/pass")
export PGPASSWORD
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" -keyout "$root/data/server.key" -out "$root/data/server.crt" 2>"$root/cert.log"
pg_ctl -D "$root/data" -l "$root/postgres.log" -o "-h 127.0.0.1 -p $RECOVERY_PORT -c unix_socket_directories='$root' -c ssl=on" start
export PGUSER=nbbh PGPORT="$RECOVERY_PORT" PGHOST=127.0.0.1
createdb --no-password nbbh_staging
pg_restore --no-password --no-owner -e --single-transaction -d nbbh_staging "$dump"
cat >"$root/service" <<CONF
[fixture]
host=127.0.0.1
port=$RECOVERY_PORT
user=nbbh
sslrootcert=$root/data/server.crt
[socket]
host=$root
port=$RECOVERY_PORT
user=nbbh
CONF
export archive="$root/snapshot.age"
age-keygen -o "$AGE_IDENTITY" 2>"$root/generate.log"
age-keygen -o "$root/other" 2>>"$root/generate.log"
aws(){
  [[ "$1" == s3 && "$2" == cp ]]
  if [[ "$3" == s3://fixture.invalid/staging/* ]]; then
    [[ $# == 5 && "$5" == --only-show-errors && "$3" == "$(cat "$archive.key")" ]]
    cp "$archive" "$4"
  else
    [[ $# == 7 && "$4" == s3://fixture.invalid/staging/* && "$5" == --sse && "$6" == AES256 && "$7" == --only-show-errors ]]
    printf '%s' "$4" >"$archive.key"
    cp "$3" "$archive"
  fi
}
export -f aws
[[ $(PGSERVICEFILE="$root/service" PGSERVICE=socket psql -XAt --no-password -d "dbname=nbbh_staging sslmode=verify-full" -c 'select ssl from pg_stat_ssl where pid=pg_backend_pid()') == f ]]
if PGSERVICEFILE="$root/service" PGSERVICE=socket AGE_RECIPIENT="$(age-keygen -y "$AGE_IDENTITY")" bash scripts/v9-backup.sh staging fixture.invalid; then exit 1; fi
[[ ! -e "$archive" && ! -e "$archive.key" ]]
echo "PASS socket service refused before backup transfer"
key=$(PGSERVICEFILE="$root/service" PGSERVICE=fixture AGE_RECIPIENT="$(age-keygen -y "$AGE_IDENTITY")" bash scripts/v9-backup.sh staging fixture.invalid)
[[ "s3://fixture.invalid/$key" == "$(cat "$archive.key")" ]]
echo "PASS encrypted PostgreSQL backup over verified fixture TLS with local object readback"
if age -d -i "$root/other" "$archive" >/dev/null 2>"$root/wrong-key"; then exit 1; fi
echo "PASS independently generated identity refused by encrypted archive"
if AGE_IDENTITY="$root/other" bash scripts/v9-restore.sh fixture.invalid "$key" >"$root/no-db" 2>&1; then exit 1; fi
[[ "$(psql -XAt -d postgres -c "select count(*) from pg_database where datname='nbbh_recovery'")" == 0 ]]
echo "PASS wrong identity rejected before creating the recovery database"
# A readable, correctly addressed object still needs to be a PostgreSQL dump.
(
  export archive="$root/not-a-dump.age"
  printf 'unrelated content' | age -r "$(age-keygen -y "$AGE_IDENTITY")" >"$archive"
  invalid="staging/20261229T000000Z-$(sha256sum "$archive" | cut -d' ' -f1).age"
  echo "s3://fixture.invalid/$invalid" >"$archive.key"
  if bash scripts/v9-restore.sh fixture.invalid "$invalid" >"$root/bad-format" 2>&1; then exit 1; fi
  grep -q 'pg_restore:' "$root/bad-format"
  [[ "$(psql -XAt -d postgres -c "select count(*) from pg_database where datname='nbbh_recovery'")" == 0 ]]
)
echo "PASS unrelated encrypted content rejected before creating the recovery database"
NBBH_SOURCE_CONTROL_SHA256="$expected" bash scripts/v9-restore.sh fixture.invalid "$key" >"$root/result" 2>"$root/messages" || { cat "$root/messages" >&2; exit 1; }
if [[ ${1:-snapshot} == routing ]]; then
  grep -Fxq -f .local/test/route-summary.json "$root/result"
  echo "PASS operator matched both the database control and independent document manifest"
else
  grep -Fxq "Database only. External document recovery was not verified." "$root/messages"
fi
grep -Fq "\"controlDigest\":\"$expected\"" "$root/result"
grep -E '^Restore and verification elapsed ms [0-9]+$' "$root/result"
export APP_ENV=recovery DATABASE_URL="postgresql://nbbh@127.0.0.1:$RECOVERY_PORT/nbbh_recovery"
if [[ ${1:-snapshot} == routing ]]; then
  if NBBH_EXPECTED_DOCUMENT_MANIFEST="$later" node scripts/document-check.mjs "$NBBH_RESTORED_DOCUMENTS" >"$root/mismatch"; then exit 1; fi
  grep -Fq '"ok":false' "$root/mismatch"
  echo "PASS recovered database refuses a mismatched evidence manifest"
fi
if NBBH_SOURCE_CONTROL_SHA256="$later" node scripts/reconcile.mjs >"$root/out" 2>"$root/error"; then exit 1; fi
grep -q 'Recovery control mismatch' "$root/error"
if NBBH_SOURCE_CONTROL_SHA256="$expected" bash scripts/v9-restore.sh fixture.invalid "$key" >"$root/out" 2>"$root/error"; then exit 1; fi
grep -q 'already exists' "$root/error"
NBBH_SOURCE_CONTROL_SHA256="$expected" node scripts/reconcile.mjs >"$root/unchanged"
echo "PASS operator restore matched the frozen snapshot, rejected mismatched controls and refused to overwrite recovery"
