#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

directory=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
selected=a1fc75f8f22d05e542c5181f35f13d9547b20ebd
selected_image=sha256:1775922bebb05b4989a363fffd71d13d34520233d1024200af5c90cb0657c6e3
digest=1a33fad12b01121ab1d8bcf09de8ba208186025b9d9c22fd7fce8461e2fa99dc
artifact=$(realpath "${ROLLBACK_CANDIDATE_ARTIFACT_DIR:?Expected the production OCI artifact}")
test "$(sha256sum "$artifact/runtime-image.tar.gz" | cut -d' ' -f1)" = "$digest"
node -e 'const r=require(process.argv[1]); const a=require("node:assert/strict"); a.equal(r.sourceRevision, process.argv[2]); a.equal(r.imageId, process.argv[3]); a.equal(r.archiveSha256, process.argv[4]); a.equal(r.migrationCount,121); a.equal(r.ciRunId,"48976367830");' \
  "$artifact/runtime-image-receipt.json" "$selected" "$selected_image" "$digest"
docker load -i "$artifact/runtime-image.tar.gz" >/dev/null
test "$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$selected_image")" = "$selected"

# The shared engine creates a disposable network, database, storage and search.
source "$directory/../../rollback-121/engine/rehearse.sh"
test "$(psql_db -Atc 'SELECT count(*) FROM schema_migrations')" -eq 121
docker rm -f "$web" "$api" >/dev/null
docker run -d --name "$api" "${runtime[@]}" "$selected_image" api >/dev/null
docker run -d --name "$web" "${runtime[@]}" "$selected_image" web >/dev/null
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44171/health/ready
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44170/health
for component in "$web" "$api"; do
  test "$(docker inspect --format '{{.Image}}' "$component")" = "$selected_image"
done

RAUI_LAB_REVISION="$selected" node "$directory/published-isolated.cjs" \
  "$output/browser-fixture.json" "$output/published-cards"
