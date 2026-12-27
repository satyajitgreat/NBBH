#!/usr/bin/env bash
# Local infrastructure only. Never route the staging fixture to an actual host.
set -euo pipefail
docker build --file Dockerfile.staging-test --tag nbbh-staging-check:local .
docker run --rm --network none \
  --tmpfs /run/secrets:rw,uid=1000,gid=1000,size=1m \
  --tmpfs /app/.local:rw,uid=1000,gid=1000,size=768m \
  --add-host fixture.ap-south-1.rds.amazonaws.com:127.0.0.1 \
  --add-host staff.example.invalid:127.0.0.1 \
  --add-host guest.example.invalid:127.0.0.1 \
  --add-host api:127.0.0.1 --add-host admin:127.0.0.1 --add-host customer:127.0.0.1 \
  nbbh-staging-check:local
docker run --rm --network none -e TEST_EDGE=no -e TEST_LIGHTSAIL_PRODUCTION=yes \
  --tmpfs /run/secrets:rw,uid=1000,gid=1000,size=1m \
  --tmpfs /app/.local:rw,uid=1000,gid=1000,size=768m \
  --add-host fixture.ap-south-1.rds.amazonaws.com:127.0.0.1 \
  nbbh-staging-check:local
