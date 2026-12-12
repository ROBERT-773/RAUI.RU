#!/usr/bin/env bash
set -Eeuo pipefail

unavailable() {
  printf '%s\n' '{"status":"unavailable","requests":null,"secondsToReset":null,"waitedSeconds":0}'
  exit 1
}
trap unavailable ERR

previous=715fbfece82916db02dcfaaed10a4b8e2f1a1c74
candidate=88e4f5c5733ada398068603c91e28ad6731afff4
image=sha256:8f1c65b05449d7a03e34a48324fe2246b29463e90c961c6d1657062efe4c673e
postgres_image='postgis/postgis:17-3.5@sha256:01a6a70e41e6c4467c8f55f6063555ed72db2d6662cd0d571040d42eadaeb6f6'
threshold=230
max_wait=61
socket=/var/run/docker.sock
docker_cli=(docker --host "unix://$socket")

[[ -n "${ROLLBACK_OUTPUT_DIR:-}" && "$(uname -s)" == Linux && -S "$socket" ]] || unavailable
output=$(realpath "$ROLLBACK_OUTPUT_DIR" 2>/dev/null) || unavailable
mapping="$output/engine-container-map.txt"
receipt="$output/engine-receipt.json"
[[ -r "$mapping" && -r "$receipt" ]] || unavailable
node - "$receipt" "$previous" "$candidate" "$image" >/dev/null 2>&1 <<'JS' || unavailable
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const [file,previous,candidate,image] = process.argv.slice(2);
const receipt = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(receipt.previous, previous);
assert.equal(receipt.candidateSql, candidate);
assert.equal(receipt.image, image);
assert.equal(receipt.ledgerAfter, 121);
assert.equal(receipt.ledgerPreserved, true);
assert.equal(receipt.runtimeEnvironment, 'isolated-staging');
JS

api=
postgres=
while read -r role container extra; do
  [[ -z "$extra" ]] || unavailable
  case "$role" in
    api) [[ -z "$api" ]] || unavailable; api=$container ;;
    postgres) [[ -z "$postgres" ]] || unavailable; postgres=$container ;;
    web) ;;
    *) unavailable ;;
  esac
done < "$mapping"
[[ "$postgres" =~ ^(raui-rb121-[[:alnum:]]{8})-pg$ ]] || unavailable
tag=${BASH_REMATCH[1]}
[[ "$api" == "$tag-api" ]] || unavailable

pg_meta=$("${docker_cli[@]}" inspect --type container --format '{{.Id}}|{{.State.Running}}|{{.Config.Image}}|{{.HostConfig.NetworkMode}}' "$postgres" 2>/dev/null) || unavailable
IFS='|' read -r postgres_id postgres_running postgres_actual postgres_network <<< "$pg_meta"
[[ "$postgres_id" =~ ^[0-9a-f]{64}$ && "$postgres_running" == true && "$postgres_actual" == "$postgres_image" && "$postgres_network" == "$tag-net" ]] || unavailable
[[ $("${docker_cli[@]}" network inspect --format '{{.Internal}}' "$tag-net" 2>/dev/null) == true ]] || unavailable
api_meta=$("${docker_cli[@]}" inspect --type container --format '{{.Image}}|{{.State.Running}}|{{.HostConfig.NetworkMode}}' "$api" 2>/dev/null) || unavailable
IFS='|' read -r api_image api_running api_network <<< "$api_meta"
[[ "$api_image" == "$image" && "$api_running" == true ]] || unavailable
[[ "$api_network" == "container:$postgres_id" || "$api_network" == "container:$postgres" ]] || unavailable

window=$("${docker_cli[@]}" exec -i -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=3000' \
  "$postgres" psql -X -w -v ON_ERROR_STOP=1 -v threshold="$threshold" \
  -U rollback_owner -d rollback_121 -qAt -F '|' 2>/dev/null <<'SQL'
BEGIN READ ONLY;
SELECT current_database(), current_user, (SELECT count(*) FROM schema_migrations),
       coalesce(max(count), 0),
       coalesce(ceil(extract(epoch FROM max(reset_at) FILTER (WHERE count >= :threshold) - statement_timestamp()))::int, 0)
FROM rate_limits
WHERE key LIKE 'api:%' AND reset_at > statement_timestamp();
COMMIT;
SQL
) || unavailable
IFS='|' read -r database actor ledger requests seconds <<< "$window"
[[ "$database" == rollback_121 && "$actor" == rollback_owner && "$ledger" == 121 ]] || unavailable
[[ "$requests" =~ ^[0-9]{1,10}$ && "$seconds" =~ ^[0-9]{1,5}$ ]] || unavailable

if (( requests >= threshold )); then
  (( seconds > 0 )) || unavailable
  waited=$((seconds > max_wait ? max_wait : seconds))
  sleep "$waited"
  printf '{"status":"waited","requests":%d,"secondsToReset":%d,"waitedSeconds":%d}\n' "$requests" "$seconds" "$waited"
else
  printf '{"status":"ready","requests":%d,"secondsToReset":%d,"waitedSeconds":0}\n' "$requests" "$seconds"
fi
