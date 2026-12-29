#!/usr/bin/env bash
# Exercise the shell control flow against fake tools on the disposable test runner.
set -euo pipefail
[[ "$APP_ENV" == test ]]
dir=$(mktemp -d)
trap 'rm -f "$dir/object" "$dir/staging/run.lock" "$dir/staging/verified" "$dir/alert"; rmdir "$dir/staging" "$dir"' EXIT
export NBBH_BACKUP_WATCH_ROOT="$dir"
mkdir -m 700 "$dir/staging"
logger(){ :; }
curl(){ echo "${http_status:-204}"; printf '%s\n' "$*" >>"$dir/alert"; }
export -f logger curl
export dir PGSERVICE=fixture AGE_RECIPIENT=fixture AWS_PROFILE=fixture
psql(){
  [[ "$*" == *"dbname=nbbh_staging sslmode=verify-full"* && "$*" == *"from pg_stat_ssl where pid=pg_backend_pid() and ssl"* ]] || return 1
  echo nbbh_staging
}
pg_dump(){ [[ "$*" == *"dbname=nbbh_staging sslmode=verify-full"* ]] || return 1; echo fixture; }
age(){ if [[ ${empty:-} == yes ]]; then cat >/dev/null; else cat; fi; }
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
if empty=yes bash scripts/v9-backup.sh staging fixture.invalid; then exit 1; fi
[[ $(cat "$dir/object") == fixture ]]
echo "PASS mock archive transfer, corruption detected before restore"
watch_backup(){ bash scripts/v9-backup-watch.sh staging "$@"; }
if watch_backup check; then exit 1; fi
grep -q backup_missing "$dir/alert"
chmod 755 "$dir/staging"
: >"$dir/alert"
if watch_backup check; then exit 1; else [[ $? == 1 ]]; fi
grep -q backup_invalid "$dir/alert"
chmod 700 "$dir/staging"
watch_backup run fixture.invalid >/dev/null
watch_backup check
prior=$(cat "$dir/staging/verified")
(
  exec 8>>"$dir/staging/run.lock"
  flock -n 8
  : >"$dir/alert"
  if watch_backup run fixture.invalid; then exit 1; else [[ $? == 1 ]]; fi
  grep -q backup_already_running "$dir/alert"
  [[ $(cat "$dir/staging/verified") == "$prior" ]]
)
: >"$dir/alert"
printf '%s\nextra\n' "$prior" >"$dir/staging/verified"
if watch_backup check; then exit 1; fi
grep -q backup_invalid "$dir/alert"
: >"$dir/alert"
echo "$((prior-27*3600))" >"$dir/staging/verified"
if watch_backup check; then exit 1; fi
grep -q backup_overdue "$dir/alert"
(
  mv(){ return 1; }
  export -f mv
  : >"$dir/alert"
  if watch_backup run fixture.invalid; then exit 1; else [[ $? == 1 ]]; fi
  grep -q backup_marker_failed "$dir/alert"
  [[ $(cat "$dir/staging/verified") == "$((prior-27*3600))" ]]
)
if corrupt=yes watch_backup run fixture.invalid; then exit 1; fi
grep -q backup_failed "$dir/alert"
[[ $(cat "$dir/staging/verified") == "$((prior-27*3600))" ]]
: >"$dir/alert"
echo "$((prior+3600))" >"$dir/staging/verified"
if watch_backup check; then exit 1; fi
grep -q backup_invalid "$dir/alert"
if grep -E 'fixture.invalid|\.age' "$dir/alert"; then exit 1; fi
echo "PASS backup freshness detects missing, old, corrupt and future evidence without disclosing the key"
logger(){ printf '%s\n' "$*" >>"$dir/alert"; }
timeout(){ printf '%s\n' "$probe";return "$code"; }
export -f logger timeout
monitor() { (cat(){ return 1; }; export -f cat; bash scripts/v9-monitor.sh staging local-1); }
export probe='{"stage":"staging","release":"local-1","action":"health","healthy":true}' code=0
monitor
probe='arbitrary_sensitive_output'
if monitor; then exit 1; else [[ $? == 1 ]]; fi
grep -q probe_failed "$dir/alert"
code=3
if monitor; then exit 1; else [[ $? == 1 ]]; fi
if grep -q arbitrary_sensitive_output "$dir/alert"; then exit 1; fi
probe=alarm_sale_p95,arbitrary_sensitive_output
: >"$dir/alert"
if monitor; then exit 1; else [[ $? == 1 ]]; fi
grep -q probe_failed "$dir/alert"
if grep -q arbitrary_sensitive_output "$dir/alert"; then exit 1; fi
probe=alarm_sale_p95,staff_certificate_due
if monitor; then exit 1; else [[ $? == 1 ]]; fi
grep -q alarm_sale_p95,staff_certificate_due "$dir/alert"
if http_status=302 monitor; then exit 1; else [[ $? == 2 ]]; fi
if http_status=503 watch_backup check; then exit 1; else [[ $? == 2 ]]; fi
grep -q 'Alert delivery failed' "$dir/alert"
echo "PASS health payload validation, signal allowlist and failed webhook handling"
