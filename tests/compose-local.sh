#!/usr/bin/env bash
# Exercise the real launcher in an empty directory with no Docker access.
set -euo pipefail
launcher=$PWD/scripts/compose-local.sh
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
unset DOCKER_HOST DOCKER_CONTEXT
export COMPOSE_ENV_FILES=unwanted COMPOSE_PROJECT_NAME=unwanted
export endpoint=unix:///var/run/docker.sock volumes=
docker() {
  case "$1 $2" in
    "context show") echo rehearsal ;;
    "context inspect") echo "$endpoint" ;;
    "volume ls") printf '%s\n' "$volumes" ;;
    "compose -p")
      [[ $DOCKER_CONTEXT == rehearsal && $COMPOSE_DISABLE_ENV_FILE == 1 && -z ${COMPOSE_ENV_FILES:-} ]]
      [[ $3 == nbbh-local && $4 == -f && $5 == compose.yaml ]]
      shift 5
      echo "$*" >> calls ;;
    *) exit 2 ;;
  esac
}
export -f docker
blocked(){
  : >calls
  if bash "$launcher" 2>/dev/null; then echo "Unexpected launch" >&2; exit 1; fi
  [[ ! -s calls ]]
}
DOCKER_HOST=tcp://example.invalid blocked
endpoint=ssh://example.invalid blocked
volumes=nbbh-local_credentials blocked
volumes=nbbh-local_pgdata blocked
pair=$'nbbh-local_pgdata\nnbbh-local_credentials'
volumes=$pair blocked
password=.local/compose/postgres
[[ ! -e $password ]]
bash "$launcher"
first=$(cat "$password")
[[ $first =~ ^[a-f0-9]{64}$ ]]
grep -qx -- '--profile ops build' calls
grep -qx 'run --rm -T --no-deps migrate scripts/desktop-check.mjs' calls
grep -qx 'run --rm -T --no-deps report' calls
volumes=$pair bash "$launcher"
[[ $(cat "$password") == "$first" ]]
chmod 600 "$password"
printf '%s\n' "$first" >"$password"
volumes=$pair bash "$launcher"
chmod 600 "$password"
printf '\n\n' >>"$password"
volumes=$pair blocked
: >"$password"
volumes=$pair blocked
[[ ! -s $password ]]
echo "PASS local Compose launcher, context, volumes, password and report checks"
