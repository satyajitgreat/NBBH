#!/usr/bin/env bash
# Local infrastructure only. Never route the staging fixture to an actual host.
set -euo pipefail
build_dir=$(mktemp -d)
trap 'if [[ -f "$build_dir/image" ]]; then unlink "$build_dir/image"; fi; rmdir "$build_dir"' EXIT
docker build --iidfile "$build_dir/image" --file Dockerfile.staging-test --tag nbbh-staging-check:local .
# All fixtures must test the exact same local build even if another job retags it.
image=$(cat "$build_dir/image")
[[ $image =~ ^sha256:[a-f0-9]{64}$ ]]
docker run --rm --network none \
  --tmpfs /run/secrets:rw,uid=1000,gid=1000,size=1m \
  --tmpfs /app/.local:rw,uid=1000,gid=1000,size=768m \
  --add-host fixture.ap-south-1.rds.amazonaws.com:127.0.0.1 \
  --add-host staff.example.invalid:127.0.0.1 \
  --add-host guest.example.invalid:127.0.0.1 \
  --add-host api:127.0.0.1 --add-host admin:127.0.0.1 --add-host customer:127.0.0.1 \
  "$image"
for profile in TEST_LIGHTSAIL_PRODUCTION TEST_ECS; do
docker run --rm --network none -e TEST_EDGE=no -e "$profile=yes" \
  --tmpfs /run/secrets:rw,uid=1000,gid=1000,size=1m \
  --tmpfs /app/.local:rw,uid=1000,gid=1000,size=768m \
  --add-host fixture.ap-south-1.rds.amazonaws.com:127.0.0.1 \
  "$image"
done
