#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
mkdir -p .local
tsc
next build apps/admin --webpack
next build apps/customer --webpack
source scripts/db.sh
source scripts/start.sh
node tests/pilot-load.mjs "$@"
node scripts/reconcile.mjs
