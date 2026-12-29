#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 1 && $1 =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$ ]] || { echo 'Invalid release ID' >&2; exit 1; }
id=$1
[[ ! -L release ]] || { echo 'Release directory must be local' >&2; exit 1; }
out=release/$id
revision=$(git rev-parse --verify HEAD)
check_revision() {
 local current changes
 current=$(git rev-parse --verify HEAD)
 changes=$(git status --porcelain --untracked-files=all)
 [[ $current == "$revision" && -z $changes ]] || { echo 'Build requires the same clean revision throughout' >&2; exit 1; }
}
check_revision
bundles=()
record_bundle() {
 local row
 row=$(sha256sum -- "$1")
 bundles+=("${row%% *}")
}
mkdir -p release
mkdir "$out" || { echo 'Do not overwrite an existing release' >&2;exit 1; }
node scripts/check-locks.mjs
node scripts/generate.mjs --check
tsc
for web in admin customer;do
 next build "apps/$web" --webpack
 bash scripts/package-web.sh "$web" "$out/$web.tgz"
 record_bundle "$out/$web.tgz"
done
( cd apps/mobile
 export NBBH_CHANNEL=development EXPO_PUBLIC_API=http://10.0.2.2:4100 EXPO_NO_DOTENV=1
 npm ci
 node metro-assets.mjs
 node_modules/.bin/tsc --noEmit
 node_modules/.bin/expo export -p android --max-workers 2 )
tar -czf "$out/mobile.tgz" -C apps/mobile dist
record_bundle "$out/mobile.tgz"
bash scripts/package-server.sh "$out/server.tgz"
record_bundle "$out/server.tgz"
npm sbom --sbom-format cyclonedx >"$out/server.cdx.json"
(cd apps/mobile; npm sbom --sbom-format cyclonedx) >"$out/mobile.cdx.json"
sha256sum package.json package-lock.json apps/mobile/package.json apps/mobile/package-lock.json apps/mobile/metro-assets.mjs database/*.sql packages/contracts/openapi.yaml >"$out/inputs.sha256"
node scripts/manifest.mjs "$id" "$revision" "${bundles[@]}"
if ! docker info >/dev/null 2>&1;then
 echo "Local bundles created. Docker Engine missing. Image build and promotion blocked." >&2;exit 1
fi
( set -C; printf '%s %s\n' "$id" "$revision" >"$out/images.txt" )
for image in api worker migrate report admin customer;do
 check_revision
 docker build --iidfile "$out/$image.iid" --build-arg "NBBH_RELEASE=$revision" --target "$image" --tag "nbbh-$image:$id" .
 check_revision
 built=$(cat "$out/$image.iid")
 [[ $built =~ ^sha256:[0-9a-f]{64}$ ]]
 actual=$(docker image inspect --format '{{.Id}}' "$built")
 [[ $actual =~ ^sha256:[0-9a-f]{64}$ ]]
 printf '%s %s\n' "$image" "$actual" >>"$out/images.txt"
done
node scripts/image-receipts.mjs "$id" "$revision"
