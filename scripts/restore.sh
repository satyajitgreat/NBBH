set -euo pipefail
umask 077
start=$(date +%s%3N)
exec 9>".local/workspace.lock"
flock -n 9 || { echo "Workspace busy" >&2; exit 1; }
test -f .local/test/verified
export NBBH_RECOVERY_CONTROLS=1
test ! -e .local/test/data/postmaster.pid
expected=$(node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import { sourceRecoveryDigest } from "./scripts/recovery-controls.mjs";
console.log(sourceRecoveryDigest(JSON.parse(readFileSync(".local/test/control", "utf8"))));
JS
)
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
d=$(mktemp -d "$PWD/.local/drill-XXXXXX")
trap 'if [ -e "$d/data/postmaster.pid" ]; then pg_ctl -D "$d/data" stop -m fast -t 120; fi' EXIT
tar -C .local/test -cf "$d/snapshot.tar" data
tar -C "$d" -xf "$d/snapshot.tar"
pg_ctl -D "$d/data" -l "$d/recovery.log" -o "-h 127.0.0.1 -p 55433 -c unix_socket_directories=''" start
DATABASE_URL="postgresql://nbbh:$(cat .local/test/pass)@127.0.0.1:55433/nbbh_test"
export DATABASE_URL
APP_ENV=test NBBH_SOURCE_CONTROL_SHA256="$expected" node scripts/reconcile.mjs --verify-sequences > "$d/results"
diff -u .local/test/control "$d/results"
cat "$d/results"
echo "Restored stopped disposable test cluster to isolated TCP 55433 in $(($(date +%s%3N)-start)) ms. Control totals and recovery digest identical. No in-flight writes."
