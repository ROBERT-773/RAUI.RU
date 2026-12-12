#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

engine=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
output=$(realpath "${ROLLBACK_OUTPUT_DIR:?Expected the isolated evidence directory}")
mapping="$output/engine-container-map.txt"
if [[ ! -f "$mapping" ]]; then
  printf '%s\n' 'Engine did not create its container map.' >&2
  exit 0
fi

logs_flags=(--timestamps)
if [[ -f "$output/browser-start.txt" ]]; then
  read -r since < "$output/browser-start.txt"
  [[ "$since" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]
  logs_flags+=(--since "$since")
fi

while read -r service container extra; do
  [[ -z "$extra" && "$container" =~ ^raui-rb121-[[:alnum:]]{8}-(api|web|pg)$ ]]
  if ! docker inspect --type container "$container" >/dev/null 2>&1; then
    printf '%s %s\n' "$service" 'container unavailable' >> "$output/browser-diagnostics-status.txt"
    continue
  fi
  case "$service" in
    api|web)
      [[ "$container" == *"-$service" ]]
      if docker logs "${logs_flags[@]}" "$container" 2>&1 | node "$engine/diagnostic-log.cjs" "$service" > "$output/browser-runtime-$service.log"; then
        printf '%s %s\n' "$service" 'captured' >> "$output/browser-diagnostics-status.txt"
      else
        printf '%s %s\n' "$service" 'capture failed' >> "$output/browser-diagnostics-status.txt"
      fi
      ;;
    postgres)
      [[ "$container" == *-pg ]]
      if docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U rollback_owner -d rollback_121 -q -A -F '|' \
          > "$output/browser-rate-window.txt" 2>/dev/null <<'SQL'
BEGIN READ ONLY;
SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sampled_at_utc,
       CASE WHEN split_part(key,':',1)='proxy' THEN 'proxy:'||split_part(key,':',2) ELSE split_part(key,':',1) END AS scope,
       count(*) AS keys_in_scope, max(count) AS max_requests,
       to_char(max(reset_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS latest_reset_utc,
       bool_or(reset_at > statement_timestamp()) AS has_active_window
FROM rate_limits
GROUP BY 2 ORDER BY 2;
COMMIT;
SQL
      then
        printf '%s %s\n' 'rate windows' 'captured' >> "$output/browser-diagnostics-status.txt"
      else
        printf '%s %s\n' 'rate windows' 'capture failed' >> "$output/browser-diagnostics-status.txt"
      fi
      ;;
    *) exit 1 ;;
  esac
done < "$mapping"
