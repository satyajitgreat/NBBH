#!/usr/bin/env bash
set -euo pipefail
[[ "$APP_ENV" == test && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
export NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
tsc
next build apps/admin --webpack
export NBBH_DRILL=disposable
source scripts/db.sh
node database/run.mjs --seed
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
next start apps/admin -p 4101 -H 127.0.0.1 & site=$!
trap 'kill "$api" "$worker" "$site" 2>/dev/null || true;wait || true;pg_ctl -D "$d/data" stop -m fast' EXIT
curl --retry 12 --retry-connrefused --retry-delay 1 -sf http://127.0.0.1:4100/readyz >/dev/null
curl --retry 12 --retry-connrefused --retry-delay 1 -sf http://127.0.0.1:4101/ >/dev/null
node --test --test-concurrency=1 tests/staff-queue.mjs tests/staff-changes.mjs
node tests/recovery-ui.mjs
sleep 2
node scripts/reconcile.mjs
