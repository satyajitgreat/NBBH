set -eu
: "${d:?Load the local database before starting the servers}"
pids=()
finish(){
 for pid in "${pids[@]}";do kill "$pid" 2>/dev/null||true;done
 wait || true
 pg_ctl -D "$d/data" stop -m fast -t 120
}
trap finish EXIT
node database/run.mjs --seed
node database/run.mjs
study_monitor_key="${NBBH_STUDY_MONITOR_KEY:-$(openssl rand -hex 32)}"
NBBH_STUDY_MONITOR_KEY="$study_monitor_key" PORT=4100 node dist/apps/api/main.js & pids+=($!)
node dist/apps/worker/main.js & pids+=($!)
node_modules/.bin/next start apps/admin -p 4101 -H 127.0.0.1 & pids+=($!)
NBBH_STUDY_MONITOR_KEY="$study_monitor_key" node_modules/.bin/next start apps/customer -p 4102 -H 127.0.0.1 & pids+=($!)
for port in 4101 4102 4100;do
path=; if [ "$port" = 4100 ];then path=readyz;fi
status=$(curl -q --noproxy '*' --max-time 5 --retry-max-time 45 --retry 15 --retry-connrefused --retry-delay 1 -sf -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/$path")
[[ $status == 200 ]]
for pid in "${pids[@]}"; do kill -0 "$pid"; done
done
echo "Staff http://127.0.0.1:4101 • Guest http://127.0.0.1:4102 • API http://127.0.0.1:4100/readyz"
