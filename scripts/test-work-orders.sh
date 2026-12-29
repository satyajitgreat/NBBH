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
case "${1:-work}" in
  ""|work) node tests/work-ui.mjs; node tests/receivables-ui.mjs; node tests/settlement-drafts-ui.mjs; node tests/trade-recovery-ui.mjs ;;
  collection) node tests/family-privacy-ui.mjs; node tests/sibling-selection-ui.mjs; node tests/collection-retry.mjs; node tests/storage-denied.mjs ;;
  service) node tests/service-ui.mjs ;;
  access) node tests/access-ui.mjs ;;
  finance) node tests/finance-ui.mjs ;;
  routing) node tests/routing-ui.mjs; node tests/route-recovery-ui.mjs; node tests/route-evidence-ui.mjs ;;
  accounting|attribution|custody|profit|shift-control) node "tests/$1-ui.mjs" ;;
  school-register) node tests/school-register.mjs ;;
  *) exit 2 ;;
esac
node scripts/wait-test-outbox.mjs
node scripts/reconcile.mjs
