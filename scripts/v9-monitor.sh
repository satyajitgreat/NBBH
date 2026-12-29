#!/usr/bin/env bash
# Run from /opt/nbbh on a host with a protected on-call webhook file.
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$ ]]
stage=$1
release=$2
root="/etc/nbbh/$stage"
export NBBH_APPROVED_MANIFEST
NBBH_APPROVED_MANIFEST=$(cat "$root/approved.sha256" 2>/dev/null || true)
alert_health() {
  local payload config="$root/alert.curl"
  logger -p daemon.err -t nbbh "Health check failed for $stage $release ($1)" || true
  printf -v payload '{"environment":"%s","release":"%s","event":"health_failed","signal":"%s"}' "$stage" "$release" "$1"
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
printf -v expected '{"stage":"%s","release":"%s","action":"health","healthy":true}' "$stage" "$release"
if signal=$(timeout 55 node scripts/lightsail.mjs health "$stage" "$release" 2>/dev/null); then
  [[ $signal == "$expected" ]] || alert_health probe_failed
else
  [[ $? == 3 && $signal =~ ^[a-z0-9_]+(,[a-z0-9_]+)*$ && ${#signal} -le 256 ]] || alert_health probe_failed
  IFS=, read -ra codes <<<"$signal"
  for code in "${codes[@]}"; do
    case "$code" in
      metrics_invalid|probe_unavailable|service_restricted|pool_waiting|oldest_job_seconds|worker_age_seconds|alarm_server_errors|alarm_sale_p95|alarm_checkout_review|staff_certificate_due|guest_certificate_due) ;;
      *) alert_health probe_failed ;;
    esac
  done
  alert_health "$signal"
fi
