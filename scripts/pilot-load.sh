#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
[[ $# == 0 || ( $# == 1 && ( $1 == --smoke || $1 == --soak ) ) ]] || exit 2
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
unset NBBH_SOAK
if [[ ${1:-} == --soak ]]; then export NBBH_SOAK=1; fi
tsc
next build apps/admin --webpack
next build apps/customer --webpack
trap 'if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast -t 120; fi' EXIT
source scripts/db.sh
source scripts/start.sh
node tests/pilot-load.mjs "$@"
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs
