#!/usr/bin/env bash
set -euo pipefail
[[ "$APP_ENV" == test && ! -e .local/test && ! -L .local/test ]]
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
export PORT=4100
export NBBH_DRILL=disposable
NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
export NBBH_TEST_MFA_KEY
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
trap 'if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast -t 120; fi' EXIT
source scripts/db.sh
if [[ ${1:-identity} == identity ]]; then node tests/merged-migrations.mjs; fi
if [[ ${1:-identity} != empty-shop ]]; then node database/run.mjs --seed; fi
node database/run.mjs
node dist/apps/api/main.js & api=$!
node dist/apps/worker/main.js & worker=$!
trap 'kill "$api" "$worker" 2>/dev/null || true; wait || true; pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
for _ in {1..60}; do
  if curl -q --noproxy '*' --max-time 3 -sf http://127.0.0.1:4100/readyz >/dev/null; then break; fi
  kill -0 "$api"
  kill -0 "$worker"
  sleep 1
done
kill -0 "$api"
kill -0 "$worker"
curl -q --noproxy '*' --max-time 5 -fsS http://127.0.0.1:4100/readyz
# Each invocation requires an untouched seed. The custody test moves a bag
# away from the exact opening quantity required by the seal-close rehearsal.
case "${1:-identity}" in
  empty-shop) node --test tests/empty-shop.mjs ;;
  pickup) node --test tests/pickup.mjs ;;
  controls) node --test tests/controls.mjs ;;
  guest-service) node --test tests/guest-service.mjs ;;
  identity) node --test tests/identity-offline.mjs ;;
  seal-close) node --test --test-concurrency=1 tests/upgrade.mjs tests/seal-close.mjs ;;
  supplier-controls) node --test --test-concurrency=1 tests/custody.mjs tests/settlement.mjs tests/samples.mjs ;;
  routing) node --test --test-concurrency=1 tests/routing.mjs tests/upgrade.mjs ;;
  profit) node --test --test-concurrency=1 tests/profit.mjs tests/upgrade.mjs ;;
  attribution) node --test --test-concurrency=1 tests/attribution.mjs tests/upgrade.mjs ;;
  shift-control) node --test --test-concurrency=1 tests/shift-control.mjs tests/upgrade.mjs ;;
  custody) node --test --test-concurrency=1 tests/cash-custody.mjs tests/upgrade.mjs ;;
  bank-changes) node --test --test-concurrency=1 tests/bank-changes.mjs tests/upgrade.mjs ;;
  costing) node --test --test-concurrency=1 tests/costing.mjs tests/upgrade.mjs ;;
  accounting) node --test --test-concurrency=1 tests/accounting.mjs tests/upgrade.mjs ;;
  exchange) node --test --test-concurrency=1 tests/exchange-bank.mjs tests/upgrade.mjs ;;
  customer-actions) node --test --test-concurrency=1 tests/customer-actions.mjs tests/upgrade.mjs ;;
  receivables) node --test --test-concurrency=1 tests/receivables.mjs tests/upgrade.mjs ;;
  cartons) node --test --test-concurrency=1 tests/cartons.mjs tests/upgrade.mjs ;;
  fulfilment) node --test --test-concurrency=1 tests/fulfilment.mjs tests/upgrade.mjs ;;
  work) node --test --test-concurrency=1 tests/work-orders.mjs tests/upgrade.mjs ;;
  # Node sorts test files even at concurrency one. Credit consumes the BK5 opening copy.
  supply) node --test tests/requisitions.mjs; node --test --test-concurrency=1 tests/credit.mjs tests/upgrade.mjs ;;
  planning) node --test tests/planning.mjs tests/upgrade.mjs ;;
  catalogue) node --test tests/catalogue.mjs; node tests/catalogue-plans.mjs ;;
  counter) node --test --test-concurrency=1 tests/counter.mjs ;;
  *) echo "Unknown local test suite" >&2; exit 2 ;;
esac
if [[ ${1:-identity} == routing ]]; then
  node scripts/document-check.mjs .local/test/route-files >.local/test/route-summary.json
  cat .local/test/route-summary.json
fi
node scripts/wait-test-outbox.mjs
if [[ ${NBBH_RECOVERY_CONTROLS:-} == 1 ]]; then
  # Freeze writes before measuring the exact state copied by the restore test.
  kill -TERM "$worker" "$api"
  wait "$worker"
  wait "$api"
  trap 'pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
fi
node scripts/reconcile.mjs | tee .local/test/ledger-control.json
