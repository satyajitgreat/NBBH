#!/usr/bin/env bash
# Only use immutable source snapshots and private, trusted destination parents.
set -euo pipefail
umask 077
[[ $# == 3 && "$2" == /* && "$3" == /* && ! -L "$2" && ! -e "$3" && ! -L "$3" ]]
case "$1" in
  seal)
    : "${AGE_RECIPIENT:?}"
    [[ -d "$2" && "$APP_ENV" =~ ^(test|staging|production)$ ]]
    source_dir=$(realpath -e -- "$2")
    output=$(realpath -m -- "$3")
    [[ "$source_dir" != / && "$output/" != "$source_dir/"* ]]
    summary=$(node scripts/document-check.mjs "$source_dir")
    mkdir -m 700 -- "$output"
    tar -C "$source_dir" -cf - . | age -r "$AGE_RECIPIENT" -o "$output/documents.tar.age"
    [[ "$(node scripts/document-check.mjs "$source_dir")" == "$summary" ]]
    digest=$(sha256sum <"$output/documents.tar.age")
    printf '%s\n%s\n' "$summary" "${digest%% *}"
    ;;
  restore)
    : "${AGE_IDENTITY:?}"
    [[ "$APP_ENV" =~ ^(test|recovery)$ && -f "$2" && "${NBBH_DOCUMENT_ARCHIVE_SHA256:-}" =~ ^[a-f0-9]{64}$ && "${NBBH_EXPECTED_DOCUMENT_MANIFEST:-}" =~ ^[a-f0-9]{64}$ ]]
    digest=$(sha256sum <"$2")
    [[ "${digest%% *}" == "$NBBH_DOCUMENT_ARCHIVE_SHA256" ]]
    # Failed or interrupted restores stay quarantined in a private sibling.
    staging=$(mktemp -d -- "$(dirname -- "$3")/.nbbh-restore-XXXXXXXX")
    age -d -i "$AGE_IDENTITY" "$2" | python3 -B scripts/unpack-documents.py "$staging"
    summary=$(node scripts/document-check.mjs "$staging")
    mv -nT -- "$staging" "$3"
    [[ ! -e "$staging" ]]
    printf '%s\n' "$summary"
    ;;
  *) exit 2 ;;
esac
