#!/usr/bin/env bash
set -euo pipefail
umask 077
started=$(date +%s%3N)
if [[ -v NBBH_SOURCE_CONTROL_SHA256 ]]; then
  [[ "$NBBH_SOURCE_CONTROL_SHA256" =~ ^[a-f0-9]{64}$ ]]
fi
[[ $# == 2 && $1 =~ ^[a-z0-9.-]+$ && $2 =~ ^(staging|production)/[0-9]{8}T[0-9]{6}Z-([0-9a-f]{64})\.age$ ]]
expected=${BASH_REMATCH[2]}
if [[ -n "${NBBH_RESTORED_DOCUMENTS:-}${NBBH_EXPECTED_DOCUMENT_MANIFEST:-}" ]]; then
  [[ -d "${NBBH_RESTORED_DOCUMENTS:-}" && "${NBBH_EXPECTED_DOCUMENT_MANIFEST:-}" =~ ^[a-f0-9]{64}$ ]]
fi
: "${AGE_IDENTITY:?}" "${AWS_PROFILE:?}" "${RECOVERY_PORT:?}"
[[ "$RECOVERY_PORT" =~ ^[1-9][0-9]{3,4}$ ]]
[[ "$RECOVERY_PORT" -ge 1024 && "$RECOVERY_PORT" -le 65535 ]]
tmp=$(mktemp -d)
trap 'rm -f "$tmp/archive.age"; rmdir "$tmp"' EXIT
aws s3 cp "s3://$1/$2" "$tmp/archive.age" --only-show-errors
actual=$(sha256sum <"$tmp/archive.age")
[[ "${actual%% *}" == "$expected" ]]
# Validate the full encrypted stream and parse the custom dump without a
# database connection. A valid encrypted file may contain unrelated bytes.
[[ -s "$tmp/archive.age" ]]
age -d -i "$AGE_IDENTITY" "$tmp/archive.age" |
  pg_restore --format=custom --no-owner --no-acl --exit-on-error --file=/dev/null
unset PGSERVICE PGHOSTADDR PGDATABASE PGOPTIONS PGSERVICEFILE
export PGHOST=127.0.0.1 PGPORT="$RECOVERY_PORT" PGUSER=nbbh
createdb --no-password --maintenance-db=postgres --template=template0 nbbh_recovery
age -d -i "$AGE_IDENTITY" "$tmp/archive.age" | pg_restore --no-password --no-owner --no-acl --single-transaction --exit-on-error -d nbbh_recovery
export APP_ENV=recovery DATABASE_URL="postgresql://nbbh@127.0.0.1:$PGPORT/nbbh_recovery"
NBBH_RECOVERY_CONTROLS=1 node scripts/reconcile.mjs
if [[ -z "${NBBH_SOURCE_CONTROL_SHA256:-}" ]]; then
  echo "Source controls unavailable. Recovery equivalence was not verified." >&2
fi
if [[ -n "${NBBH_RESTORED_DOCUMENTS:-}" ]]; then
  node scripts/document-check.mjs "$NBBH_RESTORED_DOCUMENTS"
else
  echo "Database only. External document recovery was not verified." >&2
fi
printf 'Restore and verification elapsed ms %d\n' "$(( $(date +%s%3N) - started ))"
