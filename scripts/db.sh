set -eu
umask 077
case "$APP_ENV" in local) pgport=55431;;test) pgport=55432;;recovery) pgport=55433;;*) exit 2;;esac
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
d="$PWD/.local/$APP_ENV"
if [ "$APP_ENV" = local ]; then d="$d/cluster";fi
mkdir -p "$d"
if ! test -e "$d/data/PG_VERSION"; then
openssl rand -hex 32 >"$d/pass"
initdb -D "$d/data" -U nbbh --pwfile="$d/pass" -A scram-sha-256 --locale=C -E UTF8 >"$d/init.log"
fi
if ! pg_ctl -D "$d/data" status >/dev/null;then pg_ctl -D "$d/data" -l "$d/postgres.log" -o "-h 127.0.0.1 -p $pgport -c unix_socket_directories=''" start;fi
DATABASE_URL="postgresql://nbbh:$(cat "$d/pass")@127.0.0.1:$pgport/nbbh_$APP_ENV"
export DATABASE_URL
node --input-type=module <<'JS'
import pg from 'pg'
const url=new URL(process.env.DATABASE_URL),db=url.pathname.slice(1)
url.pathname='/postgres'
const c=new pg.Client({connectionString:url.href})
await c.connect()
if(!(await c.query('select 1 from pg_database where datname=$1',[db])).rowCount)await c.query('create database '+db)
await c.end()
JS
