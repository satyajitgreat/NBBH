#!/usr/bin/env bash
# Run from the root after npm ci in apps/mobile. Never open a user's database.
set -euo pipefail
umask 077
src=apps/mobile/node_modules/expo-sqlite/vendor/sqlcipher/sqlite3.c
[[ -r "$src" ]]
work=$(mktemp -d)
trap 'unlink "$work/libsqlcipher.so" 2>/dev/null || true; rmdir "$work"' EXIT
gcc -D_GNU_SOURCE -include stdint.h -O1 -DSQLITE_HAS_CODEC -DSQLITE_TEMP_STORE=2 -DSQLITE_THREADSAFE=1 \
  -DSQLITE_EXTRA_INIT=sqlcipher_extra_init -DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown \
  -fPIC -shared "$src" -o "$work/libsqlcipher.so" -lcrypto -lpthread -ldl -lm
TEST_SQLCIPHER_LIB="$work/libsqlcipher.so" node --test tests/native-restart.mjs
