#!/usr/bin/env bash
# On a dedicated Linux VM, from a clean checkout of the reviewed revision.
set -euo pipefail
umask 077
export GIT_OPTIONAL_LOCKS=0
[[ $EUID -eq 0 && -f compose.gce.yml && -f Dockerfile ]]
NBBH_RELEASE=$(git rev-parse --verify HEAD)
changes=$(git status --porcelain)
[[ "$NBBH_RELEASE" =~ ^[a-f0-9]{40}$ && -z "$changes" ]]
export NBBH_RELEASE
export BIND_ADDRESS=127.0.0.1
export SECRET_DIR=/var/lib/nbbh/secrets HANDOFF_DIR=/run/nbbh/handoff
install -d -m 0700 /var/lib/nbbh "$SECRET_DIR" /run/nbbh
exec 9>/run/nbbh/release.lock
flock -n 9 || { echo "Another release operation is active." >&2; exit 1; }
install -d -o 1000 -g 1000 -m 0700 "$HANDOFF_DIR"
dc() { docker compose --env-file /dev/null -f compose.gce.yml "$@"; }
db() { dc exec -T postgres sh -ec 'PGPASSWORD=$(cat /run/secrets/pg_super); export PGPASSWORD; exec "$@"' -- "$@"; }
psql_admin() { db psql -X -U postgres -v ON_ERROR_STOP=1 -d "$1"; }
require_release() {
  [[ "$(cat "$SECRET_DIR/approved")" = "nbbh.shop $NBBH_RELEASE" ]]
  [[ "$(cat "$SECRET_DIR/ready")" = "$NBBH_RELEASE" ]]
}
require_restored() {
  require_release
  [[ "$(cat "$SECRET_DIR/restored")" = "$NBBH_RELEASE" ]]
  [[ "$2" == "$NBBH_RELEASE" ]]
}
assert_frozen() {
  local running
  running=$(dc ps --status running --services caddy api worker report)
  [[ -z "$running" ]] || { echo "Keep ingress and writers stopped during close." >&2; return 1; }
}
strict_report() {
  local cluster
  cluster=$(db psql -XAt -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'select system_identifier from pg_control_system()' </dev/null)
  [[ "$cluster" =~ ^[1-9][0-9]{0,19}$ ]]
  dc run --rm -T --no-deps -e "NBBH_GCE_CLUSTER=$cluster" -e "APPROVED_CLOSE_SHA256=${APPROVED_CLOSE_SHA256:-}" report scripts/reconcile.mjs --cutover "$@"
}
verify_close() {
  local file
  [[ "${APPROVED_CLOSE_SHA256:-}" =~ ^[0-9a-f]{64}$ ]]
  file=$(cat "$SECRET_DIR/close")
  [[ "$file" =~ ^/var/lib/nbbh/close-[a-zA-Z0-9]{12}$ && -f "$file" && ! -L "$file" ]]
  assert_frozen
  strict_report --verify-gce-close <"$file"
  assert_frozen
}
ledger() {
  db psql -XAt -U postgres -v ON_ERROR_STOP=1 -d "$1" <<'SQL'
begin isolation level repeatable read read only;
select name,hash from migrations order by name;
select row_to_json(p) from physical_control p;
select row_to_json(b) from supplier_bank_control b;
commit;
SQL
}
case "$1" in
  prepare)
    [[ ! -e .env ]]
    [[ "$2" == "$NBBH_RELEASE" ]] || exit 1
    if [[ ! -e "$SECRET_DIR/initialized" ]]; then
      if docker volume inspect nbbh-gce_pgdata >/dev/null 2>&1; then
        echo "Existing PG volume requires its original credentials." >&2
        exit 1
      fi
      for k in postgres app migrate report mfa_key; do
        (set -o noclobber; openssl rand -hex 32 >"$SECRET_DIR/$k")
        chmod 0444 "$SECRET_DIR/$k"
      done
      touch "$SECRET_DIR/initialized"
    fi
    for k in postgres app migrate report mfa_key; do
      [[ -f "$SECRET_DIR/$k" && ! -L "$SECRET_DIR/$k" && $(stat -c '%s' "$SECRET_DIR/$k") == 65 ]]
      grep -Exq '[0-9a-f]{64}' "$SECRET_DIR/$k"
    done
    dc --profile ops build
    : >"$SECRET_DIR/ready"
    : >"$SECRET_DIR/restored"
    dc stop caddy api worker report
    dc up -d --wait postgres
    psql_admin postgres <<'SQL'
select format('create role nbbh_production_%I login password %L',r,trim(trailing E'\n' from pg_read_file('/run/secrets/'||r||'_password')))
from unnest(array['migrate','app','report']) r
where not exists (select from pg_roles where rolname='nbbh_production_'||r)
\gexec
select 'create database nbbh_production owner nbbh_production_migrate'
where not exists(select from pg_database where datname='nbbh_production')
\gexec
revoke all on database nbbh_production from public;
grant connect on database nbbh_production to nbbh_production_app,nbbh_production_report;
SQL
    backup=/var/lib/nbbh/before-$(date -u +%Y%m%dT%H%M%SZ).dump
    (set -o noclobber; db pg_dump -U postgres -Fc nbbh_production >"$backup")
    db pg_restore -l <"$backup" >/dev/null
    echo "nbbh.shop $NBBH_RELEASE" >"$SECRET_DIR/approved"
    chmod 0444 "$SECRET_DIR/approved"
    dc run --rm --no-deps migrate
    psql_admin nbbh_production <<'SQL'
revoke create on schema public from public;
grant usage on schema public to nbbh_production_app,nbbh_production_report;
grant select,insert,update,delete on all tables in schema public to nbbh_production_app;
grant usage,select on all sequences in schema public to nbbh_production_app;
-- API and worker validate the migration ledger on startup. Only the migrator writes it.
revoke all on table public.migrations from nbbh_production_app;
grant select on table public.migrations to nbbh_production_app;
do $check$
begin
  if not has_table_privilege('nbbh_production_app','public.migrations','SELECT')
    or has_table_privilege('nbbh_production_app','public.migrations','INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
    raise exception 'Application must have read-only access to the migration ledger';
  end if;
end
$check$;
grant select on all tables in schema public to nbbh_production_report;
revoke all on sessions,staff_identity,staff_invites,staff_sessions from nbbh_production_report;
alter role nbbh_production_report set default_transaction_read_only=on;
SQL
    dc run --rm --no-deps report scripts/reconcile.mjs
    # Require the first scheduled reconciliation before starting the web tier.
    if ! dc up -d --wait --wait-timeout 220 report; then
      dc logs --tail 10 report >&2
      exit 1
    fi
    dc up -d --wait --wait-timeout 220 api worker customer admin report
    dc exec -T api node -e 'fetch("http://127.0.0.1:4100/readyz").then(r=>{if(!r.ok)process.exit(1)})'
    echo "$NBBH_RELEASE" >"$SECRET_DIR/ready"
    echo "Private services ready. Verify the restore drill and DNS before opening HTTPS."
    ;;
  restore-check)
    require_release
    : >"$SECRET_DIR/restored"
    : >"$SECRET_DIR/close"
    name="restore_$(date -u +%Y%m%d%H%M%S)"
    db createdb -U postgres -T template0 "$name"
    db psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c "revoke all on database $name from public"
    db pg_dump -U postgres -Fc nbbh_production | db pg_restore --exit-on-error --single-transaction -U postgres -d "$name"
    expected=$(ledger nbbh_production)
    actual=$(ledger "$name")
    [[ -n "$expected" && "$actual" == "$expected" ]]
    psql_admin "$name" <<'SQL'
do $check$
begin
  if not exists (select from migrations)
    or not exists (select from physical_control where "consistentCounts")
    or not exists (select from supplier_bank_control where invalid=0) then
    raise exception 'Restored controls failed';
  end if;
end
$check$;
select count(*) as restored_migrations from migrations;
select * from physical_control;
select * from supplier_bank_control;
SQL
    db dropdb -U postgres "$name"
    echo "$NBBH_RELEASE" >"$SECRET_DIR/restored"
    ;;
  invite)
    require_release
    shift
    dc run --rm -T --no-deps invites scripts/staff-invites.mjs "$@"
    ;;
  close)
    require_restored "$@"
    : >"$SECRET_DIR/close"
    dc stop caddy api worker report
    assert_frozen
    file=$(mktemp /var/lib/nbbh/close-XXXXXXXXXXXX)
    echo "Review the private cutoff report at $file" >&2
    strict_report >"$file"
    assert_frozen
    echo "$file" >"$SECRET_DIR/close"
    sha256sum "$file"
    ;;
  check-close)
    require_restored "$@"
    verify_close
    ;;
  publish)
    require_restored "$@"
    [[ "$3" == "nbbh.shop" ]]
    verify_close
    # Never reuse a prior close after restarting writers, even on failure.
    : >"$SECRET_DIR/close"
    export BIND_ADDRESS=0.0.0.0
    # An incomplete public start must not leave the proxy serving traffic.
    trap 'dc stop caddy || echo "Could not stop ingress. Close the public firewall immediately." >&2' EXIT
    dc up -d --wait --wait-timeout 220
    for name in nbbh.shop staff.nbbh.shop; do
      status=$(curl -q --noproxy '*' --max-time 20 --retry 12 --retry-all-errors --retry-delay 5 --connect-timeout 8 -fsS --resolve "$name:443:127.0.0.1" "https://$name/" -o /dev/null -w '%{http_code}')
      [[ "$status" == 200 ]]
    done
    trap - EXIT
    ;;
  *) echo 'Use prepare SHA, restore-check, invite, close SHA, check-close SHA, or publish SHA nbbh.shop' >&2; exit 2 ;;
esac
