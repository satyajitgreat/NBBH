#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$APP_ENV" == test && -s .local/test/route-summary.json ]]
root=$(mktemp -d "$PWD/.local/document-test-XXXXXX")
export AGE_IDENTITY="$root/identity"
age-keygen -o "$AGE_IDENTITY" 2>"$root/keygen.log"
AGE_RECIPIENT=$(age-keygen -y "$AGE_IDENTITY")
export AGE_RECIPIENT
source_dir="$PWD/.local/test/route-files"
bash scripts/document-archive.sh seal "$source_dir" "$root/sealed" >"$root/summary"
head -1 "$root/summary" | cmp - .local/test/route-summary.json
NBBH_EXPECTED_DOCUMENT_MANIFEST=$(node -p 'require("./.local/test/route-summary.json").manifest')
NBBH_DOCUMENT_ARCHIVE_SHA256=$(tail -1 "$root/summary")
export NBBH_EXPECTED_DOCUMENT_MANIFEST NBBH_DOCUMENT_ARCHIVE_SHA256
archive="$root/sealed/documents.tar.age"
bash scripts/document-archive.sh restore "$archive" "$root/restored" >"$root/restored.json"
cmp "$root/restored.json" .local/test/route-summary.json
diff -qr "$source_dir" "$root/restored" >/dev/null
if bash scripts/document-archive.sh restore "$archive" "$root/restored"; then exit 1; fi
if NBBH_EXPECTED_DOCUMENT_MANIFEST=$(printf '%064d' 0) bash scripts/document-archive.sh restore "$archive" "$root/wrong" >/dev/null; then exit 1; fi
[[ ! -e "$root/wrong" ]]
printf 'changed' >>"$archive"
if bash scripts/document-archive.sh restore "$archive" "$root/damaged"; then exit 1; fi
[[ ! -e "$root/damaged" ]]
echo 'PASS encrypted evidence archive, exact original tree, wrong manifest, damaged object and occupied target'
if [[ ${NBBH_DRILL:-} == disposable ]]; then
  NBBH_RESTORED_DOCUMENTS="$root/restored" bash tests/archive-restore.sh routing
fi
