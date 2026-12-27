#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
mkdir -p .local
if [[ ${1:-} == --soak ]]; then export NBBH_SOAK=1; fi
tsc
next build apps/admin --webpack
next build apps/customer --webpack
source scripts/db.sh
source scripts/start.sh
node tests/pilot-load.mjs "$@"
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs
