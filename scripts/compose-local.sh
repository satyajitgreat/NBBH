#!/usr/bin/env bash
set -euo pipefail
umask 077
mkdir -p .local/compose
chmod 700 .local/compose
if ! test -s .local/compose/postgres; then
  ( set -C; openssl rand -hex 32 >.local/compose/postgres )
fi
# Compose uses a bind mount. Host directory limits traversal while the local
# disposable password must be readable to non-root container UIDs.
chmod 444 .local/compose/postgres
docker compose config --quiet
docker compose up -d --build
