#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
if ! command -v openssl >/dev/null; then
  openssl() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
fi
source scripts/db.sh
trap 'pg_ctl -D "$d/data" stop -m fast -t 120' EXIT
node database/run.mjs --seed
NBBH_MEASURE_SWEEP=1 node tests/planning-load.mjs
node scripts/reconcile.mjs
