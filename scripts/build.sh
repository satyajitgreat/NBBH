#!/usr/bin/env bash
set -euo pipefail
id=$1
out=release/$id
test -z "$(git status --porcelain)" || { echo 'Clean revision required' >&2; exit 1; }
mkdir -p release
mkdir "$out" || { echo 'Do not overwrite an existing release' >&2;exit 1; }
node scripts/generate.mjs --check
tsc
for web in admin customer;do
 next build "apps/$web" --webpack
 tar -czf "$out/$web.tgz" --exclude=.next/cache --exclude='*.tsbuildinfo' -C "apps/$web" .next next.config.mjs package.json
done
( cd apps/mobile
 if ! test -x node_modules/.bin/expo;then npm ci;fi
 node_modules/.bin/tsc --noEmit
 node_modules/.bin/expo export -p android --max-workers 2 )
tar -czf "$out/mobile.tgz" -C apps/mobile dist
tar -czf "$out/server.tgz" dist database package.json package-lock.json
npm sbom --sbom-format cyclonedx >"$out/server.cdx.json"
(cd apps/mobile; npm sbom --sbom-format cyclonedx) >"$out/mobile.cdx.json"
sha256sum package-lock.json apps/mobile/package-lock.json database/*.sql packages/contracts/openapi.yaml >"$out/inputs.sha256"
node scripts/manifest.mjs "$id"
if ! docker info >/dev/null 2>&1;then
 echo "Local bundles created. Docker Engine missing. Image build and promotion blocked." >&2;exit 1
fi
for image in api worker migrate report admin customer;do
 docker build --build-arg "NBBH_RELEASE=$(git rev-parse --verify HEAD)" --target "$image" --tag "nbbh-$image:$id" .
 docker image inspect --format '{{.Id}}' "nbbh-$image:$id" >>"$out/images.txt"
done
