#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

rehearsal=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
artifact_candidate=$(realpath "${ROLLBACK_CANDIDATE_ARTIFACT_DIR:?Expected the selected OCI artifact directory}")
selected=a1fc75f8f22d05e542c5181f35f13d9547b20ebd
selected_image=sha256:1775922bebb05b4989a363fffd71d13d34520233d1024200af5c90cb0657c6e3
selected_archive=1a33fad12b01121ab1d8bcf09de8ba208186025b9d9c22fd7fce8461e2fa99dc

test "$(sha256sum "$artifact_candidate/runtime-image.tar.gz" | cut -d' ' -f1)" = "$selected_archive"
node -e 'const r=require(process.argv[1]); const assert=require("node:assert/strict"); assert.equal(r.sourceRevision,process.argv[2]); assert.equal(r.imageId,process.argv[3]); assert.equal(r.archiveSha256,process.argv[4]); assert.equal(r.migrationCount,121); assert.equal(r.ciRunId,"48976367830");' \
  "$artifact_candidate/runtime-image-receipt.json" "$selected" "$selected_image" "$selected_archive"
docker load -i "$artifact_candidate/runtime-image.tar.gz" >/dev/null
test "$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$selected_image")" = "$selected"

# The engine runs only on its private disposable stack and leaves it up for this rehearsal.
source "$rehearsal/../engine/rehearse.sh"

stage=write-closed-setup
caddy_image=caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
docker pull "$caddy_image" >/dev/null
docker image inspect --format '{{index .RepoDigests 0}}' "$caddy_image" > "$output/caddy-image.txt"
caddy_image=$(cat "$output/caddy-image.txt")
edge="$tag-edge"
writer="$tag-selected-search"
gate="$state/gate"
mkdir -m 755 "$gate"
install -m 644 /dev/null "$gate/write-open"
printf 'docker rm -f %q %q >/dev/null 2>&1 || true\n' "$edge" "$writer" >> "$output/cleanup.sh"

edge_options=(--network host --mount "type=bind,src=$gate,dst=/data/raui-rollback,readonly"
  --mount "type=bind,src=$rehearsal/lab.Caddyfile,dst=/etc/caddy/Caddyfile,readonly"
  --mount "type=bind,src=$rehearsal/write-closed.caddy,dst=/etc/caddy/raui-write-closed.caddy,readonly")
docker run --rm "${edge_options[@]}" "$caddy_image" caddy validate --config /etc/caddy/Caddyfile > "$output/caddy-validate.log" 2>&1
docker run -d --name "$edge" "${edge_options[@]}" "$caddy_image" >/dev/null
docker exec "$edge" caddy version > "$output/caddy-version.txt"

# Bring the selected release up on the same schema and queues before exercising rollback.
docker rm -f "$web" "$api" >/dev/null
docker run -d --name "$api" "${runtime[@]}" "$selected_image" api >/dev/null
docker run -d --name "$web" "${runtime[@]}" "$selected_image" web >/dev/null
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44171/health/ready
wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44170/health
test "$(docker inspect --format '{{.Image}}' "$api")" = "$selected_image"
docker run -d --name "$writer" "${runtime[@]}" "$selected_image" search >/dev/null
wait_until 30 curl --noproxy '*' -fsS --header 'Host: raui.ru' http://127.0.0.1:44172/
test "$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --header 'Host: www.raui.ru' http://127.0.0.1:44172/)" = 308
test "$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --header 'Host: raui.ru' http://127.0.0.1:44173/)" = 308

stage=write-closed-switch
now_ms() { date +%s%3N; }
start=$(now_ms)
mv "$gate/write-open" "$gate/write-closed"
node "$rehearsal/probe-gate.cjs" gate "$output" > "$output/gate-activated.json"
gate_verified=$(now_ms)
docker stop --time 15 "$writer" >/dev/null
docker stop --time 15 "$web" "$api" >/dev/null
docker rm "$web" "$api" >/dev/null

database_fingerprint() {
  psql_db -Atc "SELECT jsonb_build_object(
    'listings', (SELECT jsonb_agg(to_jsonb(row) ORDER BY id) FROM listings AS row),
    'drafts', (SELECT jsonb_agg(to_jsonb(row) ORDER BY id) FROM listing_form_drafts AS row),
    'properties', (SELECT jsonb_agg(to_jsonb(row) ORDER BY id) FROM properties AS row),
    'events', (SELECT count(*) FROM analytics_events),
    'favorites', (SELECT count(*) FROM account_listings WHERE kind = 'favorite'),
    'ledger', (SELECT jsonb_agg(jsonb_build_array(name, checksum) ORDER BY name) FROM schema_migrations)
  )" | sha256sum | cut -d' ' -f1
}
before=$(database_fingerprint)
stage=write-closed-old-readiness
start_app
old_ready=$(now_ms)
for service in "$web" "$api"; do test "$(docker inspect --format '{{.Image}}' "$service")" = "$image"; done
test "$(docker inspect --format '{{.State.Running}}' "$writer")" = false
test "$(psql_db -Atc 'SELECT count(*) FROM schema_migrations')" -eq 121

stage=write-closed-verification
node "$rehearsal/probe-gate.cjs" full "$output" > "$output/closed-probes.json"
after=$(database_fingerprint)
test "$before" = "$after"
export ROLLBACK_OUTPUT_DIR="$output"
node "$rehearsal/browser.cjs"
verified=$(now_ms)
docker logs "$edge" > "$output/caddy.log" 2>&1
docker restart "$edge" >/dev/null
wait_until 15 curl --noproxy '*' -sS -o /dev/null --header 'Host: raui.ru' http://127.0.0.1:44172/
node "$rehearsal/probe-gate.cjs" gate "$output" > "$output/gate-after-restart.json"

# Verify reversible gate operation only on this private rehearsal endpoint.
mv "$gate/write-closed" "$gate/write-open"
wait_until 15 curl --noproxy '*' -fsS --header 'Host: raui.ru' http://127.0.0.1:44172/health
reopened=$(now_ms)
mv "$gate/write-open" "$gate/write-closed"
node "$rehearsal/probe-gate.cjs" gate "$output" > "$output/gate-restored.json"
printf '{"selected":"%s","previous":"%s","schema":121,"gateActivationAndProbeMs":%d,"oldRuntimeReadyMs":%d,"closedChecksVerifiedMs":%d,"testReopenMs":%d,"syntheticRecordFingerprint":"%s","syntheticRecordFingerprintUnchanged":true,"selectedSearchWorkerStopped":true,"gateLeftClosedInRehearsal":true}\n' \
  "$selected" "$previous" "$((gate_verified-start))" "$((old_ready-start))" "$((verified-start))" "$((reopened-verified))" "$after" > "$output/write-closed-receipt.json"
cat "$output/write-closed-receipt.json"
