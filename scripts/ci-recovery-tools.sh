#!/usr/bin/env bash
# Only for the two ephemeral Ubuntu jobs that back up the embedded PG 17 server.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${APP_ENV:-} == test ]]
bin=/usr/lib/postgresql/17/bin
packages=()
if [[ ! -x $bin/pg_dump || ! -x $bin/pg_restore || ! -x $bin/psql || ! -x $bin/createdb ]]; then
  # Ubuntu 24.04's default archive alone doesn't provide this major version.
  # https://www.postgresql.org/download/linux/ubuntu/
  source /etc/os-release
  [[ $ID == ubuntu && $VERSION_CODENAME == noble ]]
  key=$(mktemp)
  trap 'rm -f "$key"' EXIT
  curl --fail --silent --show-error --retry 3 -o "$key" https://www.postgresql.org/media/keys/ACCC4CF8.asc
  signer=$(gpg --batch --show-keys --with-colons "$key" | awk -F: '$1=="pub"{p=1} $1=="fpr" && p{print $10;p=0}')
  [[ $signer == B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8 ]]
  sudo install -m 0644 "$key" /etc/apt/keyrings/nbbh-pgdg.asc
  echo "deb [signed-by=/etc/apt/keyrings/nbbh-pgdg.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" |
    sudo tee /etc/apt/sources.list.d/nbbh-pgdg.list >/dev/null
  packages+=(postgresql-client-17)
fi
if ! command -v age >/dev/null || ! command -v age-keygen >/dev/null; then
  packages+=(age)
fi
if (( ${#packages[@]} )); then
  sudo apt-get -o Acquire::Retries=3 update
  sudo apt-get -o Acquire::Retries=3 install -y --no-install-recommends "${packages[@]}"
fi
for tool in pg_dump pg_restore psql createdb; do
  "$bin/$tool" --version | grep -E 'PostgreSQL\) 17\.'
done
command -v age
command -v age-keygen
