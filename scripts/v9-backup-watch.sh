#!/usr/bin/env bash
# On the independent backup host. The check job requires no DB or cloud credentials.
set -euo pipefail
umask 077
[[ $# -ge 2 && $1 =~ ^(staging|production)$ ]]
stage=$1
root="${NBBH_BACKUP_WATCH_ROOT:-/var/lib/nbbh-backups}/$stage"
signal(){
  logger -p daemon.err -t nbbh "Backup alarm $stage $1" || true
  local config="/etc/nbbh/$stage/alert.curl" payload
  printf -v payload '{"environment":"%s","event":"%s"}' "$stage" "$1"
  local status
  if ! status=$(curl --disable --config "$config" --silent --fail --no-insecure --no-location \
    --max-time 10 --proto '=https' -H 'Content-Type: application/json' \
    --output /dev/null --write-out '%{http_code}' --data "$payload" 2>/dev/null) ||
    [[ ! $status =~ ^2[0-9][0-9]$ ]]; then
    logger -p daemon.err -t nbbh "Alert delivery failed for $stage" || true
    exit 2
  fi
  exit 1
}
[[ "$root" == /* && -d "$root" && ! -L "$root" && -O "$root" && $(stat -c '%a' "$root") == 700 ]] || signal backup_invalid
case "$2" in
  run)
    [[ $# == 3 ]]
    [[ ! -L "$root/run.lock" && ( ! -e "$root/run.lock" || -f "$root/run.lock" ) ]] || signal backup_invalid
    exec 9>>"$root/run.lock" || signal backup_invalid
    flock -n 9 || signal backup_already_running
    if ! key=$(bash scripts/v9-backup.sh "$stage" "$3") ||
       [[ ! "$key" =~ ^$stage/[0-9]{8}T[0-9]{6}Z-[a-f0-9]{64}\.age$ ]]; then
      signal backup_failed
    fi
    marker=$(mktemp "$root/.verified-XXXXXXXX") || signal backup_marker_failed
    trap 'rm -f "$marker"' EXIT
    completed=$(date +%s) || signal backup_marker_failed
    [[ $completed =~ ^[1-9][0-9]{9,10}$ ]] || signal backup_marker_failed
    printf '%s\n' "$completed" >"$marker" || signal backup_marker_failed
    mv -T "$marker" "$root/verified" || signal backup_marker_failed
    printf '%s\n' "$key"
    ;;
  check)
    [[ $# == 2 ]]
    [[ -f "$root/verified" && ! -L "$root/verified" ]] || signal backup_missing
    [[ -O "$root/verified" && $(stat -c '%a' "$root/verified") == 600 ]] || signal backup_invalid
    size=$(stat -c '%s' "$root/verified") || signal backup_invalid
    [[ $size == 11 || $size == 12 ]] || signal backup_invalid
    IFS= read -r last <"$root/verified" || signal backup_invalid
    [[ $size == $((${#last}+1)) ]] || signal backup_invalid
    [[ "$last" =~ ^[1-9][0-9]{9,10}$ ]] || signal backup_invalid
    now=$(date +%s) || signal backup_invalid
    [[ $now =~ ^[1-9][0-9]{9,10}$ ]] || signal backup_invalid
    ((last<=now)) || signal backup_invalid
    ((now-last<=26*3600)) || signal backup_overdue
    echo "Backup verification current for $stage"
    ;;
  *) exit 2 ;;
esac
