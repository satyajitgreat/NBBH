#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
source scripts/db.sh
trap 'pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
node database/run.mjs --seed
node tests/checkout-recovery.mjs
node scripts/reconcile.mjs
