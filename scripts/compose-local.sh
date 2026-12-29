#!/usr/bin/env bash
set -euo pipefail
umask 077
# Keep the local rehearsal on one Linux daemon and project, even if the
# current context changes while images are building.
[[ -z ${DOCKER_HOST:-} ]] || { echo "Unset DOCKER_HOST and select a local Docker context." >&2; exit 1; }
context=$(docker context show)
[[ -n $context ]]
export DOCKER_CONTEXT="$context" COMPOSE_DISABLE_ENV_FILE=1
unset COMPOSE_ENV_FILES
endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$context")
[[ $endpoint == unix:///* ]] || { echo "Select a local Unix socket context." >&2; exit 1; }
compose=(docker compose -p nbbh-local -f compose.yaml)
volumes=$(docker volume ls --format '{{.Name}}')
data=0
credentials=0
while IFS= read -r name; do
  case "$name" in
    nbbh-local_pgdata) data=1 ;;
    nbbh-local_credentials) credentials=1 ;;
  esac
done <<<"$volumes"
[[ $data == "$credentials" ]] || { echo "Incomplete local volume pair. Restore both original volumes." >&2; exit 1; }
password=.local/compose/postgres
[[ ! -L .local && ! -L .local/compose && ! -L $password ]]
if [[ ! -e $password ]]; then
  [[ $data == 0 ]] || { echo "Restore the original .local folder for the existing volumes." >&2; exit 1; }
  mkdir -p .local/compose
  ( set -C; openssl rand -hex 32 | tr -d '\r\n' >"$password" )
fi
[[ -f $password && $(stat -c %h "$password") == 1 ]]
# Both the Windows launcher (no newline) and OpenSSL (one LF) are supported.
size=$(stat -c %s "$password")
[[ $size == 64 || $size == 65 ]] && LC_ALL=C grep -aExq '[a-f0-9]{64}' "$password" &&
  [[ $size == 64 || $(tail -c 1 "$password" | wc -l) == 1 ]] || {
  echo "Invalid local password file. Restore the original." >&2
  exit 1
}
# Compose uses a bind mount. Restrict directory traversal while allowing
# non-root container UIDs to read the mounted file.
chmod 700 .local/compose
chmod 444 "$password"
"${compose[@]}" --profile ops config --quiet
"${compose[@]}" --profile ops build
"${compose[@]}" up -d postgres migrate api worker admin customer
"${compose[@]}" run --rm -T --no-deps migrate scripts/desktop-check.mjs
"${compose[@]}" run --rm -T --no-deps report
