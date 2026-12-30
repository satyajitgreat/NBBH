#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 && -n $1 && ! -e $1 && ! -L $1 ]]
umask 077
archive=$(realpath -m -- "$1")
stage=$(mktemp -d "$PWD/.server-package-XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
# Compile into an empty directory so removed modules cannot leak into a release.
node_modules/.bin/tsc --outDir "$stage/dist"
mkdir -p "$stage/database" "$stage/packages/print/fonts" "$stage/apps/api/walkthrough"
cp apps/api/walkthrough/{guided-entry,both-entry,{CIAAW,PubChem}-{1..5}}.png "$stage/apps/api/walkthrough/"
cp database/{migrations.mjs,run.mjs,schema.json,shop-hosts.mjs,target.mjs} database/[0-9][0-9][0-9].sql "$stage/database/"
cp packages/print/fonts/{LICENSE-bengali.txt,LICENSE-devanagari.txt,NotoSansBengali-Regular.ttf,NotoSansDevanagari-Regular.ttf,README.md} "$stage/packages/print/fonts/"
cp package.json package-lock.json "$stage/"
tar -czf "$stage/server.tgz" -C "$stage" dist database packages/print/fonts apps/api/walkthrough package.json package-lock.json
# Validate in the same isolated build before publishing a new output.
(cd "$stage" && node ../scripts/check-archive.mjs server.tgz)
( set -C; cat "$stage/server.tgz" >"$archive" )
