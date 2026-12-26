#!/usr/bin/env bash
set -euo pipefail
export APP_ENV=test NBBH_DRILL=disposable
exec 9>.local/workspace.lock
flock -n 9 || exit 1
test -f .local/test/verified
test ! -e .local/test/data/postmaster.pid
# Work in a private directory with a fresh cluster, leaving the verified cluster intact.
root=$PWD
work=$(mktemp -d "$root/.local/sale-XXXXXX")
for name in scripts apps database packages dist package.json node_modules; do ln -s "$root/$name" "$work/$name";done
cd "$work"
source scripts/db.sh
source scripts/start.sh
node scripts/qa-sale.mjs
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs >before
finish
trap - EXIT
source scripts/db.sh
source scripts/start.sh
node scripts/reconcile.mjs >after
diff -u before after
cat after
echo 'PASS persisted control totals after full restart and repeat migrations'
