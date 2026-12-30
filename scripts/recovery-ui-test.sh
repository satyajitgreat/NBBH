#!/usr/bin/env bash
set -euo pipefail
[[ "$APP_ENV" == test ]]
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
export NBBH_TEST_MFA_KEY
tsc
next build apps/admin --webpack
cleanup() {
  for pid in "${site:-}" "${api:-}" "${worker:-}"; do
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  wait || true
  if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast; fi
}
trap cleanup EXIT
export NBBH_DRILL=disposable
source scripts/db.sh
node database/run.mjs --seed
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
next start apps/admin -p 4101 -H 127.0.0.1 & site=$!
curl --retry 12 --retry-connrefused --retry-delay 1 -sf http://127.0.0.1:4100/readyz >/dev/null
curl --retry 12 --retry-connrefused --retry-delay 1 -sf http://127.0.0.1:4101/ >/dev/null
for pid in "$api" "$site" "$worker"; do kill -0 "$pid"; done
node --test --test-concurrency=1 tests/staff-queue.mjs tests/staff-changes.mjs
node tests/recovery-ui.mjs
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs
