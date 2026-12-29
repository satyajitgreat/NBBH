#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[a-z0-9.-]+$ ]]
: "${PGSERVICE:?}" "${AGE_RECIPIENT:?}" "${AWS_PROFILE:?}"
export PGSSLMODE=verify-full PGCONNECT_TIMEOUT=8
db=nbbh_$1
# Explicit parameters override weaker service defaults.
connection="dbname=$db sslmode=verify-full gssencmode=disable connect_timeout=8"
# A socket service can ignore sslmode. Require a TLS backend at preflight.
checked=$(psql -XAt --no-password -v ON_ERROR_STOP=1 -d "$connection" -c \
  'select current_database() from pg_stat_ssl where pid=pg_backend_pid() and ssl')
[[ "$checked" == "$db" ]]
tmp=$(mktemp -d)
trap 'rm -f "$tmp/archive.age" "$tmp/verify.age"; rmdir "$tmp"' EXIT
pg_dump --no-password -Fc --no-owner -d "$connection" | age -r "$AGE_RECIPIENT" >"$tmp/archive.age"
[[ -s "$tmp/archive.age" ]]
key="$1/$(date -u +%Y%m%dT%H%M%SZ)-$(sha256sum "$tmp/archive.age" | cut -d' ' -f1).age"
aws s3 cp "$tmp/archive.age" "s3://$2/$key" --sse AES256 --only-show-errors
# A successful upload alone does not prove that recovery can read this object.
aws s3 cp "s3://$2/$key" "$tmp/verify.age" --only-show-errors
cmp --silent "$tmp/archive.age" "$tmp/verify.age"
printf '%s\n' "$key"
