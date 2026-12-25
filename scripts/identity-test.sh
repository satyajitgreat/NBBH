#!/usr/bin/env bash
set -euo pipefail
[[ "$APP_ENV" == test && ! -e .local/test ]]
export NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
source scripts/db.sh
node database/run.mjs --seed
node database/run.mjs
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
trap 'kill "$api" "$worker" 2>/dev/null || true; wait || true; pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
for attempt in {1..60}; do
  if curl -sf http://127.0.0.1:4100/readyz >/dev/null; then break; fi
  kill -0 "$api" "$worker"
  sleep 1
done
curl -fsS http://127.0.0.1:4100/readyz
# Each invocation requires an untouched seed. The custody test moves a bag
# away from the exact opening quantity required by the seal-close rehearsal.
case "${1:-identity}" in
  identity) node --test tests/identity-offline.mjs ;;
  seal-close) node --test --test-concurrency=1 tests/upgrade.mjs tests/seal-close.mjs ;;
  supplier-controls) node --test --test-concurrency=1 tests/custody.mjs tests/settlement.mjs tests/samples.mjs ;;
  planning) node --test tests/planning.mjs tests/upgrade.mjs ;;
  catalogue) node --test tests/catalogue.mjs; node tests/catalogue-plans.mjs ;;
  counter) node --test --test-concurrency=1 tests/counter.mjs ;;
  *) echo "Unknown local test suite" >&2; exit 2 ;;
esac
sleep 2
node scripts/reconcile.mjs
