#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

directory=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
revision=a1fc75f8f22d05e542c5181f35f13d9547b20ebd
release_image=sha256:1775922bebb05b4989a363fffd71d13d34520233d1024200af5c90cb0657c6e3
digest=1a33fad12b01121ab1d8bcf09de8ba208186025b9d9c22fd7fce8461e2fa99dc
[[ "${DOCKER_HOST:-unix:///var/run/docker.sock}" = 'unix:///var/run/docker.sock' ]]
test "$(docker context show)" = default
artifact=$(realpath "${ROLLBACK_CANDIDATE_ARTIFACT_DIR:?Expected the exact production OCI artifact}")
test "$(sha256sum "$artifact/runtime-image.tar.gz" | cut -d' ' -f1)" = "$digest"
node -e 'const r=require(process.argv[1]); const a=require("node:assert/strict"); a.equal(r.sourceRevision, process.argv[2]); a.equal(r.imageId, process.argv[3]); a.equal(r.archiveSha256, process.argv[4]); a.equal(r.migrationCount,121); a.equal(r.ciRunId,"48976367830");' \
  "$artifact/runtime-image-receipt.json" "$revision" "$release_image" "$digest"
docker load -i "$artifact/runtime-image.tar.gz" >/dev/null
test "$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$release_image")" = "$revision"

# The engine creates its own Docker network, database, storage and search.
source "$directory/../../../rollback-121/engine/rehearse.sh"
stage=public-fixture-121
test "$(psql_db -Atc 'SELECT count(*) FROM schema_migrations')" -eq 121
psql_db --quiet < "$directory/fixtures.sql"

stage=public-image-a1fc75f
docker rm -f "$web" "$api" >/dev/null
docker run -d --name "$api" "${runtime[@]}" "$release_image" api >/dev/null
docker run -d --name "$web" "${runtime[@]}" "$release_image" web >/dev/null
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44171/health/ready
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44170/health
for component in "$web" "$api"; do
  test "$(docker inspect --format '{{.Image}}' "$component")" = "$release_image"
done

stage=public-browser-a1fc75f
RAUI_LAB_REVISION="$revision" node "$directory/run.cjs" \
  "$output/browser-fixture.json" "$output/followup-public" "$@"
if [[ "${RAUI_QA_SECONDARY:-0}" == 1 ]]; then
  stage=agent-inventory-browser-a1fc75f
  RAUI_LAB_REVISION="$revision" RAUI_LAB_RATE_CONTAINER="$db" node "$directory/agent-inventory.cjs" \
    "$output/browser-fixture.json" "$output/secondary-agent"
fi
