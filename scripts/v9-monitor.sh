#!/usr/bin/env bash
# Run from /opt/nbbh on a host with a protected on-call webhook file.
set -euo pipefail
[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$ ]]
root="/etc/nbbh/$1"
export NBBH_APPROVED_MANIFEST
NBBH_APPROVED_MANIFEST=$(cat "$root/approved.sha256" 2>/dev/null || true)
if ! signal=$(timeout 55 node scripts/lightsail.mjs health "$1" "$2" 2>/dev/null); then
  [[ $signal =~ ^[a-z0-9_,]{1,200}$ ]] || signal=probe_failed
  logger -p daemon.err -t nbbh "Health check failed for $1 $2 ($signal)" || true
  curl --silent --show-error --fail --max-time 10 --proto '=https' \
    --config "$root/alert.curl" -H 'Content-Type: application/json' \
    --data "{\"environment\":\"$1\",\"release\":\"$2\",\"event\":\"health_failed\",\"signal\":\"$signal\"}" >/dev/null
  exit 1
fi
