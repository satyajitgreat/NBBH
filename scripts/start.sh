set -eu
pids=()
finish(){
 for pid in "${pids[@]}";do kill "$pid" 2>/dev/null||true;done
 wait || true
 pg_ctl -D "$d/data" stop -m fast -t 120
}
trap finish EXIT
node database/run.mjs --seed
node database/run.mjs
node dist/apps/api/main.js & pids+=($!)
node dist/apps/worker/main.js & pids+=($!)
node_modules/.bin/next start apps/admin -p 4101 -H 127.0.0.1 & pids+=($!)
node_modules/.bin/next start apps/customer -p 4102 -H 127.0.0.1 & pids+=($!)
for port in 4101 4102 4100;do
path=; if [ "$port" = 4100 ];then path=readyz;fi
curl --retry 15 --retry-connrefused --retry-delay 1 -sf "http://127.0.0.1:$port/$path" >/dev/null
done
echo "Staff http://127.0.0.1:4101 • Guest http://127.0.0.1:4102 • API http://127.0.0.1:4100/readyz"
