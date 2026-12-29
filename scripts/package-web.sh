#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 && ($1 == admin || $1 == customer) && -n $2 && ! -e $2 && ! -L $2 ]]
umask 077
archive=$(realpath -m -- "$2")
cd "apps/$1"
files=(.next next.config.mjs package.json)
# Next serves these files from public/ alongside the compiled tree.
if [[ $1 == customer ]]; then
  [[ -d public && ! -L public ]]
  files+=(public/books.webp)
fi
for item in .next/BUILD_ID .next/routes-manifest.json "${files[@]:1}"; do
  [[ -f $item && -s $item && ! -L $item ]]
done
[[ -d .next && ! -L .next ]]
# Exclude build caches and reject linked or special members in the runtime tree.
unexpected=$(find .next -path .next/cache -prune -o ! -type d ! -type f -print -quit)
[[ -z $unexpected ]] || { echo 'Expected regular web build files' >&2; exit 1; }
# Packaging a swapped or stale build would fail the public ingress probe.
site=staff
if [[ $1 == customer ]]; then site=guest; fi
home=.next/server/pages/index.html
[[ -f $home && ! -L $home ]]
grep -Eq "<html[[:space:]][^>]*data-nbbh-site=\"$site\"" "$home"
set -C
tar -czf - --exclude=.next/cache --exclude='*.tsbuildinfo' "${files[@]}" >"$archive"
tar -dzf "$archive"
