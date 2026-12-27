#!/usr/bin/env bash
# On the independent backup host. The check job requires no DB or cloud credentials.
set -euo pipefail
umask 077
[[ $# -ge 2 && $1 =~ ^(staging|production)$ ]]
stage=$1
root="${NBBH_BACKUP_WATCH_ROOT:-/var/lib/nbbh-backups}/$stage"
[[ "$root" == /* && -d "$root" && ! -L "$root" && -O "$root" && $(stat -c '%a' "$root") == 700 ]]
signal(){
  logger -p daemon.err -t nbbh "Backup alarm $stage $1" || true
  curl --silent --show-error --fail --max-time 10 --proto '=https' \
    --config "/etc/nbbh/$stage/alert.curl" -H 'Content-Type: application/json' \
    --data "{\"environment\":\"$stage\",\"event\":\"$1\"}" >/dev/null
  exit 1
}
case "$2" in
  run)
    [[ $# == 3 ]]
    exec 9>"$root/run.lock"
    flock -n 9 || signal backup_already_running
    if ! key=$(bash scripts/v9-backup.sh "$stage" "$3") ||
       [[ ! "$key" =~ ^$stage/[0-9]{8}T[0-9]{6}Z-[a-f0-9]{64}\.age$ ]]; then
      signal backup_failed
    fi
    marker=$(mktemp "$root/.verified-XXXXXXXX")
    trap 'rm -f "$marker"' EXIT
    date +%s >"$marker"
    mv -T "$marker" "$root/verified"
    printf '%s\n' "$key"
    ;;
  check)
    [[ $# == 2 ]]
    now=$(date +%s)
    [[ -f "$root/verified" && ! -L "$root/verified" ]] || signal backup_missing
    read -r last <"$root/verified" || signal backup_invalid
    [[ "$last" =~ ^[1-9][0-9]{9,10}$ ]] || signal backup_invalid
    ((last<=now)) || signal backup_invalid
    ((now-last<=26*3600)) || signal backup_overdue
    echo "Backup verification current for $stage"
    ;;
  *) exit 2 ;;
esac
