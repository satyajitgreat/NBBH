#!/usr/bin/env bash
# Run only after the standard test build, on separate fresh data.
set -euo pipefail
export APP_ENV=test NBBH_DRILL=disposable
exec 9>.local/workspace.lock
flock -n 9 || exit 1
test -f .local/test/verified
test ! -e .local/test/data/postmaster.pid
root=$PWD
work=$(mktemp -d "$root/.local/work-orders-XXXXXX")
for name in scripts apps database packages dist package.json node_modules tests; do
  ln -s "$root/$name" "$work/$name"
done
cd "$work"
source scripts/db.sh
source scripts/start.sh
node tests/work-ui.mjs
node tests/receivables-ui.mjs
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs
