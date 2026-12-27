#!/usr/bin/env bash
# Exercise the shell control flow against fake tools on the disposable test runner.
set -euo pipefail
[[ "$APP_ENV" == test ]]
dir=$(mktemp -d)
trap 'rm -f "$dir/object" "$dir/staging/run.lock" "$dir/staging/verified" "$dir/alert"; rmdir "$dir/staging" "$dir"' EXIT
export NBBH_BACKUP_WATCH_ROOT="$dir"
mkdir -m 700 "$dir/staging"
logger(){ :; }
curl(){ printf '%s\n' "$*" >>"$dir/alert"; }
export -f logger curl
export dir PGSERVICE=fixture AGE_RECIPIENT=fixture AWS_PROFILE=fixture
psql(){ echo nbbh_staging; }
pg_dump(){ echo fixture; }
age(){ cat; }
aws(){
 [[ "$1" == s3 && "$2" == cp ]]
 if [[ "$3" == s3://* ]]; then
   if [[ "${corrupt:-}" == yes ]]; then echo damaged >"$4"; else cp "$dir/object" "$4"; fi
 else
   cp "$3" "$dir/object"
 fi
}
export -f psql pg_dump age aws
key=$(bash scripts/v9-backup.sh staging fixture.invalid)
[[ "$key" =~ ^staging/[0-9]{8}T[0-9]{6}Z-[a-f0-9]{64}.age$ ]]
if corrupt=yes bash scripts/v9-backup.sh staging fixture.invalid; then exit 1; fi
if corrupt=yes AGE_IDENTITY=fixture RECOVERY_PORT=55433 bash scripts/v9-restore.sh fixture.invalid "$key" >/dev/null 2>&1; then exit 1; fi
echo "PASS mock archive transfer, corruption detected before restore"
watch_backup(){ bash scripts/v9-backup-watch.sh staging "$@"; }
if watch_backup check; then exit 1; fi
grep -q backup_missing "$dir/alert"
watch_backup run fixture.invalid >/dev/null
watch_backup check
prior=$(cat "$dir/staging/verified")
echo "$((prior-27*3600))" >"$dir/staging/verified"
if watch_backup check; then exit 1; fi
grep -q backup_overdue "$dir/alert"
if corrupt=yes watch_backup run fixture.invalid; then exit 1; fi
grep -q backup_failed "$dir/alert"
[[ $(cat "$dir/staging/verified") == "$((prior-27*3600))" ]]
echo "$((prior+3600))" >"$dir/staging/verified"
if watch_backup check; then exit 1; fi
grep -q backup_invalid "$dir/alert"
if grep -E 'fixture.invalid|\.age' "$dir/alert"; then exit 1; fi
echo "PASS backup freshness detects missing, old, corrupt and future evidence without disclosing the key"
