#!/usr/bin/env bash
# Exercise the same build loop and publication step with isolated command doubles.
set -euo pipefail
work=$(mktemp -d)
trap '/bin/rm -rf -- "$work"' EXIT
mkdir -p "$work"/{bin,scripts,release/rehearsal}
cp scripts/image-receipts.mjs "$work/scripts/"
sed -n '/^( set -C; printf /,$p' scripts/build.sh >"$work/build"
sed -n '/^      - name: Publish verified images/,/^      - name: Process independently/p' .github/workflows/release.yml |
  sed '1,/^        run: |/d; $d' >"$work/publish"
cd "$work"
ln -s "$(command -v node)" bin/node
ln -s "$(command -v cat)" bin/cat
cat >bin/docker <<'STUB'
#!/bin/bash
set -eu
case "$1" in
  build)
    [[ $2 == --iidfile && $4 == --build-arg && $5 == "NBBH_RELEASE=$GITHUB_SHA" ]]
    case "$7" in
      api) n=1;; worker) n=2;; migrate) n=3;; report) n=4;; admin) n=5;; customer) n=6;; *) exit 1;;
    esac
    printf 'sha256:%064d' "$n" >"$3"
    ;;
  image)
    [[ $2 == inspect && $3 == --format && $4 == '{{.Id}}' ]]
    ref=$5
    if [[ $ref == sha256:* ]]; then echo "$ref"; exit; fi
    for name in api worker migrate report admin customer; do
      if [[ $ref == *"-$name:"* || $ref == *"-$name@"* ]]; then
        if [[ $ref == *"@$SWAP"* && -n $SWAP ]]; then printf 'sha256:%064d' 99
        else cat "release/rehearsal/$name.iid"; fi
        exit
      fi
    done
    exit 1;;
  login) read -r input; [[ $input == rehearsal ]];;
  logout) ;;
  tag) [[ $2 == sha256:* ]];;
  push) echo "$2" >> pushes;;
  *) exit 1;;
esac
STUB
chmod +x bin/docker
export ID=rehearsal GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa SWAP=
export ACCOUNT=000000000000 REGION=ap-south-1 TARGET=staging COSIGN_KMS_URI=fixture
export GITHUB_STEP_SUMMARY=summary
id=$ID revision=$GITHUB_SHA out=release/$ID
check_revision() { [[ $revision == "$GITHUB_SHA" ]]; }
aws() {
  case "$2" in
    get-login-password) echo rehearsal;;
    describe-images) printf 'sha256:%064d' 23;;
    *) return 1;;
  esac
}
trivy() { [[ ${!#} == sha256:* ]]; }
cosign() { [[ $1 == sign && ${!#} == *@sha256:* ]]; echo "${!#}" >> signatures; }
export -f aws trivy cosign
# Only the doubles and the two local binaries are on PATH.
export PATH="$work/bin"
source build
RECEIPT=$(node scripts/image-receipts.mjs "$ID" "$GITHUB_SHA")
export RECEIPT
[[ $RECEIPT =~ ^[a-f0-9]{64}$ ]]
/bin/bash publish
mapfile -t signed < signatures
[[ ${#signed[@]} == 6 ]]
: >signatures
if SWAP=sha256: /bin/bash publish 2>rejected; then exit 1; fi
[[ ! -s signatures && $(<rejected) == *"Wrong image for api"* ]]
: >pushes
printf 'extra\n' >>"$out/images.txt"
if /bin/bash publish 2>rejected; then exit 1; fi
[[ ! -s pushes && ! -s signatures && $(<rejected) == *"Build receipts changed"* ]]
echo "PASS six local image receipts, changed registry reference and replaced build list"
