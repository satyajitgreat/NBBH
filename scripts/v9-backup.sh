#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[a-z0-9.-]+$ ]]
: "${PGSERVICE:?}" "${AGE_RECIPIENT:?}" "${AWS_PROFILE:?}"
export PGSSLMODE=verify-full PGCONNECT_TIMEOUT=8
db=nbbh_$1
[[ $(psql -XAt -d "$db" -c 'select current_database()') == "$db" ]]
tmp=$(mktemp -d)
trap 'rm -f "$tmp/archive.age"; rmdir "$tmp"' EXIT
pg_dump -Fc --no-owner -d "$db" | age -r "$AGE_RECIPIENT" >"$tmp/archive.age"
key="$1/$(date -u +%Y%m%dT%H%M%SZ)-$(sha256sum "$tmp/archive.age" | cut -d' ' -f1).age"
aws s3 cp "$tmp/archive.age" "s3://$2/$key" --sse AES256 --only-show-errors
printf '%s\n' "$key"
