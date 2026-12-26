set -euo pipefail
umask 077
start=$(date +%s%3N)
test -f .local/test/verified
test ! -e .local/test/data/postmaster.pid
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
d=$(mktemp -d "$PWD/.local/drill-XXXXXX")
trap 'if [ -e "$d/data/postmaster.pid" ]; then pg_ctl -D "$d/data" stop -m fast -t 120; fi' EXIT
tar -C .local/test -cf "$d/snapshot.tar" data
tar -C "$d" -xf "$d/snapshot.tar"
pg_ctl -D "$d/data" -l "$d/recovery.log" -o "-h 127.0.0.1 -p 55433 -c unix_socket_directories=''" start
export DATABASE_URL="postgresql://nbbh:$(cat .local/test/pass)@127.0.0.1:55433/nbbh_test"
APP_ENV=test node scripts/reconcile.mjs > "$d/results"
diff -u .local/test/control "$d/results"
cat "$d/results"
echo "Restored stopped disposable test cluster to isolated TCP 55433 in $(($(date +%s%3N)-start)) ms. Control totals identical. No in-flight writes."
