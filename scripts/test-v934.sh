#!/usr/bin/env bash
# Each business case needs the same untouched stock, users and opening balances.
set -euo pipefail
umask 077
export APP_ENV=test NBBH_DRILL=disposable NEXT_TELEMETRY_DISABLED=1
export PATH="$PWD/node_modules/.bin:$PATH"
case "${1:-}" in
  finance) cases=(accounting supplier-queue bank-changes bank-dates costing attribution profit quotation cash-custody shift-control counter-pricing offline-pricing exchange-bank) ;;
  supply) cases=(empty-shop exchange-stock school-handover family-revision family-assisted offline-assignment seasonal-budget stock-queue cartons catalogue-order catalogue-summary sign-check credit customer-workbook customer-actions fulfilment receivables requisitions routing work-orders work-queue trade-queue) ;;
  portal) cases=(training-replay family-report accounting-ui bank-recovery-ui statement-preview-ui supplier-recovery-ui supplier-entry-ui booklist-review-ui stock-queue-ui stock-recovery-ui attribution-ui finance-ui custody-ui profit-ui quotation-ui catalogue-recovery-ui staff-session-ui access-roles-ui identity-ui guest-access-ui checkout-tabs-ui checkout-rejection-ui cart-recovery-ui pickup-recovery-ui exchange-recovery-ui payout-recovery-ui counter-commands-ui routing-ui credit-picking-ui work-queue-ui trade-queue-ui settlement-session-ui payee-sign-ui payee-admin-ui school-register register-recovery-ui report-refresh-ui requisition-recovery-ui plan-recovery-ui family-payment-ui private-lookup-ui shift-recovery-ui shift-control-ui pickup-ui staff-purchasing-ui) ;;
  *) exit 2 ;;
esac
mkdir -p .local
exec 9>.local/workspace.lock
flock -n 9 || exit 1
test ! -e .local/test/data/postmaster.pid
tsc
if [[ $1 == portal ]]; then next build apps/admin --webpack; fi
root=$PWD
failed=()
for suite in "${cases[@]}"; do
  echo "== V9.34 $suite =="
  work=$(mktemp -d "$root/.local/v934-XXXXXX")
  for name in scripts apps database packages dist package.json node_modules tests; do
    ln -s "$root/$name" "$work/$name"
  done
  # Run each case in its own shell so an error stops that case and still
  # releases the server, while later cases get independent results.
  if ! (cd "$work" && bash -eu -o pipefail -s "$suite" "$1" <<'RUN'
NBBH_TEST_MFA_KEY=$(openssl rand -hex 32)
export NBBH_TEST_MFA_KEY
source scripts/db.sh
pids=()
finish(){
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
  pg_ctl -D "$d/data" stop -m fast -t 120
}
trap finish EXIT
if [[ $1 == empty-shop ]]; then
  node database/run.mjs
else
  node database/run.mjs --seed
fi
node dist/apps/api/main.js & pids+=($!)
node dist/apps/worker/main.js & pids+=($!)
curl --retry 25 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:4100/readyz >/dev/null
if [[ $2 == portal ]]; then
  next start apps/admin -p 4101 -H 127.0.0.1 & pids+=($!)
  curl --retry 25 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:4101/ >/dev/null
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  node "tests/$1.mjs"
  if [[ $1 == family-report ]]; then node tests/family-report-ui.mjs; fi
  if [[ $1 == guest-access-ui ]]; then node tests/guest-access-journey.mjs; fi
  if [[ $1 == quotation-ui ]]; then node tests/quotation-recovery-ui.mjs; fi
else
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  node --test "tests/$1.mjs"
fi
if [[ "$1" == routing ]]; then
  node scripts/document-check.mjs .local/test/route-files >.local/test/route-summary.json
fi
node scripts/wait-test-outbox.mjs
kill -TERM "${pids[@]}"
wait
pids=()
NBBH_RECOVERY_CONTROLS=1 node scripts/reconcile.mjs | tee .local/test/ledger-control.json
case "$1" in
  receivables|bank-changes|empty-shop) node tests/finance-recovery.mjs "$1" ;;
esac
RUN
  ); then
    failed+=("$suite")
    continue
  fi
  # Reopen a cold copy, then check both individual documents and all ledgers.
  case "$suite" in
    cash-custody) fixture=custody ;;
    exchange-bank) fixture=exchange ;;
    accounting|attribution|bank-changes|costing|profit|shift-control|routing|fulfilment|customer-actions|receivables) fixture=$suite ;;
    *) continue ;;
  esac
  if ! (cd "$work" && bash scripts/test-fulfilment-recovery.sh "$fixture" --restore-only); then
    failed+=("$suite-recovery")
  fi
done
if (( ${#failed[@]} )); then
  echo "Failed suites: ${failed[*]}" >&2
  exit 1
fi
