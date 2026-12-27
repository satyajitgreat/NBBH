#!/usr/bin/env bash
set -euo pipefail
archive=$1
tar -czf "$archive" dist database packages/print/fonts package.json package-lock.json
# Load the packaged renderer and fonts with an empty working tree.
node scripts/check-archive.mjs "$archive"
