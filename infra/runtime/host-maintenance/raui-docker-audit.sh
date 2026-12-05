#!/bin/sh
set -efu

export LC_ALL=C
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS DOCKER_TLS_VERIFY DOCKER_CERT_PATH

status=0
count=0
if containers=$(timeout 10s docker --host unix:///var/run/docker.sock container ls --all --format '{{.Names}}' 2>/dev/null); then
  for name in $containers; do
    count=$((count + 1))
    case "$name" in
      raui-geo-router|raui-geo-router-walk|raui-notificore-gateway|raui-notificore-proxy|\
      raui-public-api|raui-public-cache|raui-public-commerce-worker|raui-public-db|\
      raui-public-ingress|raui-public-media-worker|raui-public-professional-worker|\
      raui-public-search|raui-public-search-tls|raui-public-search-worker|\
      raui-public-storage|raui-public-storage-tls|raui-public-trust-worker|\
      raui-public-verification|raui-public-web)
        ;;
      *)
        printf 'unexpected container: %s\n' "$name" >&2
        status=1
        ;;
    esac
  done
else
  printf '%s\n' 'could not list containers on the local Docker daemon' >&2
  status=1
fi

minimum_kib=$((12 * 1024 * 1024))
available_kib=''
data_used=''
if disk_usage=$(df -Pk / /srv/raui-db 2>/dev/null); then
  available_kib=$(printf '%s\n' "$disk_usage" | awk '$6 == "/" { print $4; exit }')
  data_used=$(printf '%s\n' "$disk_usage" | awk '$6 == "/srv/raui-db" { sub(/%$/, "", $5); print $5; exit }')
fi
case "$available_kib" in
  ''|*[!0-9]*)
    printf '%s\n' 'could not determine root filesystem free space' >&2
    status=1
    ;;
  *)
    if [ "$available_kib" -lt "$minimum_kib" ]; then
      printf 'root free space below 12 GiB: %s KiB\n' "$available_kib" >&2
      status=1
    fi
    ;;
esac

case "$data_used" in
  ''|*[!0-9]*)
    printf '%s\n' 'data filesystem is not mounted at /srv/raui-db' >&2
    status=1
    ;;
  *)
    if [ "$data_used" -ge 80 ]; then
      printf 'data filesystem is %s%% full\n' "$data_used" >&2
      status=1
    fi
    ;;
esac

if [ "$status" -eq 0 ]; then
  printf 'containers=%s root_free_kib=%s data_used=%s%%\n' "$count" "$available_kib" "$data_used"
fi
exit "$status"
