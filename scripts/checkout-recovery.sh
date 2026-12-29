#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
trap 'if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast -t 120; fi' EXIT
source scripts/db.sh
node database/run.mjs --seed
node tests/checkout-recovery.mjs
node scripts/reconcile.mjs
