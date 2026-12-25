#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^[a-z0-9.-]+$ && $2 =~ ^(staging|production)/[0-9]{8}T[0-9]{6}Z-([0-9a-f]{64})\.age$ ]]
expected=${BASH_REMATCH[2]}
: "${AGE_IDENTITY:?}" "${AWS_PROFILE:?}" "${RECOVERY_PORT:?}"
tmp=$(mktemp -d)
trap 'rm -f "$tmp/archive.age"; rmdir "$tmp"' EXIT
aws s3 cp "s3://$1/$2" "$tmp/archive.age" --only-show-errors
echo "$expected  $tmp/archive.age" | sha256sum -c -
unset PGSERVICE PGHOSTADDR
export PGHOST=127.0.0.1 PGPORT="$RECOVERY_PORT" PGUSER=nbbh
[[ "$PGPORT" =~ ^[0-9]{4,5}$ ]]
createdb nbbh_recovery
age -d -i "$AGE_IDENTITY" "$tmp/archive.age" | pg_restore --no-owner --no-acl --single-transaction --exit-on-error -d nbbh_recovery
APP_ENV=recovery DATABASE_URL="postgresql://nbbh@127.0.0.1:$PGPORT/nbbh_recovery" node scripts/reconcile.mjs
