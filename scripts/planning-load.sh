#!/usr/bin/env bash
set -euo pipefail
[[ ${APP_ENV:-} == test && ${NBBH_DRILL:-} == disposable && ! -e .local/test ]]
[[ $# == 0 ]] || exit 2
umask 077
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
[[ ! -e .local/test && ! -L .local/test ]]
export PATH="$PWD/node_modules/.bin:$PATH"
tsc
if ! command -v openssl >/dev/null; then
  openssl() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
fi
trap 'if [[ -f .local/test/data/postmaster.pid ]]; then pg_ctl -D .local/test/data stop -m fast -t 120; fi' EXIT
source scripts/db.sh
node database/run.mjs --seed
NBBH_MEASURE_SWEEP=1 node tests/planning-load.mjs
node scripts/reconcile.mjs
