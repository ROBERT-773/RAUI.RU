#!/usr/bin/env bash
set -Eeuo pipefail

container=${1:?Missing isolated PostgreSQL container}
[[ "$container" =~ ^(raui-rb121-[[:alnum:]]{8})-pg$ ]]
network=${BASH_REMATCH[1]}-net
test "$(docker network inspect --format '{{.Internal}}' "$network")" = true
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")" = "$network"

read -r database actor schema requests delay < <(docker exec -i \
  -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=3000' "$container" \
  psql -X -w -v ON_ERROR_STOP=1 -U rollback_owner -d rollback_121 -qAt -F ' ' <<'SQL'
SELECT current_database(), current_user, (SELECT count(*) FROM schema_migrations),
  coalesce(max(count), 0),
  coalesce(ceil(extract(epoch FROM max(reset_at) FILTER(WHERE count >= 150) - statement_timestamp()))::int, 0)
FROM rate_limits WHERE key LIKE 'api:%' AND reset_at > statement_timestamp();
SQL
)
[[ "$database" == rollback_121 && "$actor" == rollback_owner && "$schema" == 121 ]]
[[ "$requests" =~ ^[0-9]+$ && "$delay" =~ ^[0-9]+$ && "$delay" -le 61 ]]
if (( delay > 0 )); then sleep "$delay"; fi
printf '{"requestsBefore":%s,"waitSeconds":%s}\n' "$requests" "$delay"
