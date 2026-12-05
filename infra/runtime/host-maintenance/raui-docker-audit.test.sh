#!/bin/sh
set -efu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
fixture=$(mktemp -d)
trap 'rm -f -- "$fixture/docker" "$fixture/df"; rmdir -- "$fixture"' EXIT

cat > "$fixture/docker" <<'DOCKER'
#!/bin/sh
set -eu
test "$*" = '--host unix:///var/run/docker.sock container ls --all --format {{.Names}}'
test -z "${DOCKER_CONTEXT+x}${DOCKER_HOST+x}"
test "${FIXTURE_DOCKER_FAIL:-0}" = 0
printf '%s\n' "${FIXTURE_CONTAINERS:-}"
DOCKER

cat > "$fixture/df" <<'DF'
#!/bin/sh
set -eu
test "$*" = '-Pk / /srv/raui-db'
test "${FIXTURE_DF_FAIL:-0}" = 0
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\n'
printf '/dev/root 50000000 30000000 %s 60%% /\n' "$FIXTURE_FREE_KIB"
if [ "${FIXTURE_DATA_UNMOUNTED:-0}" = 0 ]; then
  printf '/dev/data 500000000 100000000 400000000 %s%% /srv/raui-db\n' "${FIXTURE_DATA_USED:-20}"
fi
DF

chmod +x "$fixture/docker" "$fixture/df"

expect_audit() {
  expected_status=$1
  shift
  status=0
  output=$(PATH="$fixture:$PATH" DOCKER_CONTEXT=foreign DOCKER_HOST=tcp://127.0.0.1:2375 \
    sh "$here/raui-docker-audit.sh" 2>&1) || status=$?
  if [ "$status" -ne "$expected_status" ]; then
    printf 'Expected audit status %s, got %s\n%s\n' "$expected_status" "$status" "$output" >&2
    exit 1
  fi
  for line do
    if ! printf '%s\n' "$output" | grep -Fq -- "$line"; then
      printf 'Missing audit message: %s\n%s\n' "$line" "$output" >&2
      exit 1
    fi
  done
}

export FIXTURE_CONTAINERS='raui-geo-router
raui-geo-router-walk
raui-notificore-gateway
raui-notificore-proxy
raui-public-api
raui-public-cache
raui-public-commerce-worker
raui-public-db
raui-public-ingress
raui-public-media-worker
raui-public-professional-worker
raui-public-search
raui-public-search-tls
raui-public-search-worker
raui-public-storage
raui-public-storage-tls
raui-public-trust-worker
raui-public-verification
raui-public-web'
export FIXTURE_FREE_KIB=12582912
expect_audit 0 'containers=19 root_free_kib=12582912 data_used=20%'

export FIXTURE_CONTAINERS='raui-public-web
editor-e2e-search-3dc6
raui-public-web-copy'
export FIXTURE_FREE_KIB=12582911
expect_audit 1 'unexpected container: editor-e2e-search-3dc6' \
  'unexpected container: raui-public-web-copy' \
  'root free space below 12 GiB: 12582911 KiB'

export FIXTURE_DOCKER_FAIL=1 FIXTURE_FREE_KIB=10000000
expect_audit 1 'could not list containers on the local Docker daemon' \
  'root free space below 12 GiB: 10000000 KiB'

export FIXTURE_DOCKER_FAIL=0 FIXTURE_CONTAINERS=raui-public-api FIXTURE_FREE_KIB=invalid
expect_audit 1 'could not determine root filesystem free space'

export FIXTURE_DF_FAIL=1 FIXTURE_FREE_KIB=20000000
expect_audit 1 'could not determine root filesystem free space'

export FIXTURE_DF_FAIL=0 FIXTURE_DATA_USED=80
expect_audit 1 'data filesystem is 80% full'

export FIXTURE_DATA_UNMOUNTED=1
expect_audit 1 'data filesystem is not mounted at /srv/raui-db'

printf '%s\n' 'Docker host audit fixtures passed (7 cases)'
