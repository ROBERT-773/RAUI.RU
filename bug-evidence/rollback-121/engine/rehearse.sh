#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

previous=715fbfece82916db02dcfaaed10a4b8e2f1a1c74
candidate=88e4f5c5733ada398068603c91e28ad6731afff4
migrator=61f2d701ccc5aaf2451217f7e4d5b4214f5cc726
image=sha256:8f1c65b05449d7a03e34a48324fe2246b29463e90c961c6d1657062efe4c673e
archive_digest=82660f262ab022dd3b803902a39a95ff8b1498f4b899266055938b4077df39fc
engine=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
artifact=$(realpath "${ROLLBACK_ARTIFACT_DIR:?Expected the previous OCI artifact directory}")
source_dir=$(realpath "${ROLLBACK_SOURCE_DIR:?Expected the exact candidate checkout}")
mkdir -p "${ROLLBACK_OUTPUT_DIR:?Expected the isolated evidence directory}"
output=$(realpath "$ROLLBACK_OUTPUT_DIR")
docker_server=$(docker version --format '{{.Server.Os}}')
test "$(uname -s)" = Linux && test "$docker_server" = linux
test "$(git -C "$source_dir" rev-parse HEAD)" = "$candidate"
test "$(git -C "$source_dir" rev-parse HEAD:apps/api/src/modules/database/migrate.ts)" = "$migrator"
test ! -e "$output/cleanup.sh"
archive="$artifact/runtime-image.tar.gz"
test "$(sha256sum "$archive" | cut -d' ' -f1)" = "$archive_digest"
node -e 'const r=require(process.argv[1]); const assert=require("node:assert/strict"); assert.equal(r.sourceRevision,process.argv[2]); assert.equal(r.imageId,process.argv[3]); assert.equal(r.archiveSha256,process.argv[4]); assert.equal(r.migrationCount,108); assert.equal(r.ciRunId,"48867402603");' \
  "$artifact/runtime-image-receipt.json" "$previous" "$image" "$archive_digest"

stage=archive
phase=before
state=$(mktemp -d /tmp/raui-rb121-XXXXXXXX)
tag=raui-rb121-${state##*-}
network=$tag-net
db=$tag-pg
redis=$tag-redis
search=$tag-search
web=$tag-web
api=$tag-api
relay=$tag-relay
printf 'api %s\nweb %s\npostgres %s\n' "$api" "$web" "$db" > "$output/engine-container-map.txt"
dependencies=$(docker compose --env-file "$source_dir/.env.example" -f "$source_dir/infra/compose.yaml" config --images)
postgres_image=$(grep -Ex 'postgis/postgis:[^[:space:]]+@sha256:[0-9a-f]{64}' <<< "$dependencies")
redis_image=$(grep -Ex 'redis:[^[:space:]]+@sha256:[0-9a-f]{64}' <<< "$dependencies")
search_image=$(grep -Ex 'opensearchproject/opensearch:[^[:space:]]+@sha256:[0-9a-f]{64}' <<< "$dependencies")

{
  printf '#!/usr/bin/env bash\nset -u\n'
  printf 'state=%q\n' "$state"
  cat <<'BASH'
if [[ -f "$state/relay.pid" ]]; then
  read -r pid < "$state/relay.pid"
  if [[ "$pid" =~ ^[0-9]+$ ]] && [[ -r "/proc/$pid/cmdline" ]] && tr '\0' '\n' < "/proc/$pid/cmdline" | grep -Fxq "$state/sockets"; then
    kill "$pid" 2>/dev/null || true
  fi
fi
BASH
  printf 'docker rm -f %q %q %q %q %q %q >/dev/null 2>&1 || true\n' "$web" "$api" "$relay" "$search" "$redis" "$db"
  printf 'docker network rm %q >/dev/null 2>&1 || true\n' "$network"
} > "$output/cleanup.sh"

collect_logs() {
  for service in "$web" "$api" "$db" "$redis" "$search"; do
    if docker inspect "$service" >/dev/null 2>&1; then
      docker logs "$service" > "$output/${phase}-${service#"$tag-"}.log" 2>&1 || true
    fi
  done
}

finish() {
  local status=$?
  trap - EXIT
  set +e
  collect_logs
  if [[ "$status" == 0 && "${ROLLBACK_KEEP_RUNNING:-0}" == 1 ]]; then return; fi
  bash "$output/cleanup.sh"
  if [[ "$status" != 0 ]]; then printf '%s\n' "$stage" > "$output/failed-stage.txt"; fi
  exit "$status"
}
trap finish EXIT

docker load -i "$archive" > "$output/previous-image-load.log"
test "$(docker image inspect --format '{{.Id}}' "$image")" = "$image"
test "$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$image")" = "$previous"
docker run --rm --network none --entrypoint node "$image" /app/scripts/runtime-image-check.mjs > "$output/previous-image-contract.log"
docker run --rm --network none --entrypoint cat "$image" /app/migration-sha256.txt > "$output/previous-image-migration-sha256-raw.txt"
# The image emits checksums in filesystem enumeration order. Compare by migration path.
LC_ALL=C sort -k2,2 "$output/previous-image-migration-sha256-raw.txt" > "$output/previous-image-migration-sha256.txt"

stage=exact-source-migrations
mkdir "$state/git" "$state/entry-root" "$state/private" "$state/sockets"
chmod 755 "$state/git" "$state/entry-root"
chmod 777 "$state/private" "$state/sockets"
git -C "$source_dir" archive "$candidate" apps/api/migrations | tar -xf - -C "$state/git"
migration_dir="$state/git/apps/api/migrations"
find "$migration_dir" -type d -exec chmod 755 {} +
find "$migration_dir" -type f -exec chmod 644 {} +
(
  cd "$state/git"
  find apps/api/migrations -maxdepth 1 -name '*.sql' -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum
) > "$output/candidate-migration-sha256.txt"
test "$(wc -l < "$output/candidate-migration-sha256.txt")" -eq 121
head -108 "$output/candidate-migration-sha256.txt" | cmp - "$output/previous-image-migration-sha256.txt"
printf '%s\n' 'http://127.0.0.1:44170' > "$state/entry-root/site-origin"
printf '%s\n' staging > "$state/entry-root/deployment-env"
chmod 644 "$state/entry-root/"{site-origin,deployment-env}
ln -s /app/apps "$state/entry-root/apps"

stage=isolated-services
docker network create --internal "$network" > /dev/null
for pinned in "$postgres_image" "$redis_image" "$search_image"; do
  [[ "$pinned" =~ @sha256:[a-f0-9]{64}$ ]] || { printf 'Invalid pinned reference: %s\n' "$pinned" >&2; exit 1; }
  stage="pull-infrastructure-${pinned%%@*}"
  docker image inspect "$pinned" >/dev/null 2>&1 || docker pull "$pinned" >/dev/null
done
stage=start-isolated-infrastructure
owner_password=$(openssl rand -hex 24)
runtime_password=$(openssl rand -hex 24)
docker run -d --name "$db" --network "$network" -e POSTGRES_USER=rollback_owner \
  -e "POSTGRES_PASSWORD=$owner_password" -e POSTGRES_DB=rollback_121 "$postgres_image" >/dev/null
docker run -d --name "$redis" --network "$network" "$redis_image" >/dev/null
docker run -d --name "$search" --network "$network" -e discovery.type=single-node \
  -e DISABLE_INSTALL_DEMO_CONFIG=true -e DISABLE_SECURITY_PLUGIN=true \
  -e 'OPENSEARCH_JAVA_OPTS=-Xms512m -Xmx512m' -e node.store.allow_mmap=false "$search_image" >/dev/null

wait_until() {
  local attempts=$1; shift
  until "$@" >/dev/null 2>&1; do
    ((attempts-=1)) || return 1
    sleep 2
  done
}
psql_db() {
  docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U rollback_owner -d rollback_121 "$@"
}
stage=postgres-readiness
wait_until 60 docker exec "$db" pg_isready -h 127.0.0.1 -U rollback_owner -d rollback_121
stage=redis-readiness
wait_until 30 docker exec "$redis" redis-cli ping
stage=opensearch-readiness
wait_until 75 docker exec "$search" curl --noproxy '*' -fsS 'http://127.0.0.1:9200/_cluster/health?wait_for_status=yellow&timeout=2s'

owner_dsn="postgresql://rollback_owner:$owner_password@127.0.0.1:5432/rollback_121"
runtime_dsn="postgresql://rollback_runtime:$runtime_password@127.0.0.1:5432/rollback_121"
env_file="$state/runtime.env"
cat > "$env_file" <<ENV
NODE_ENV=development
DEPLOYMENT_ENV=staging
SITE_URL=http://127.0.0.1:44170
WEB_ORIGIN=http://127.0.0.1:44170
API_INTERNAL_URL=http://127.0.0.1:44171
API_PORT=44171
PORT=44170
DATABASE_URL=$runtime_dsn
REDIS_URL=redis://$redis:6379/0
OPENSEARCH_URL=http://$search:9200
OPENSEARCH_ALIAS=rollback-121-listings
STORAGE_DRIVER=local
LOCAL_PRIVATE_DIR=/qa-state/private
RAUI_RUNTIME_ROOT=/qa-entry
AI_ENABLED=false
STAFF_TOTP_REQUIRED=false
ENV
runtime=(--network "container:$db" --env-file "$env_file"
  --mount "type=bind,src=$state/entry-root,dst=/qa-entry,readonly"
  --mount "type=bind,src=$state/private,dst=/qa-state/private"
  --mount "type=bind,src=$engine,dst=/qa-engine,readonly")

grant_runtime() {
  psql_db --quiet <<'SQL'
GRANT USAGE ON SCHEMA public TO rollback_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rollback_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rollback_runtime;
REVOKE INSERT, UPDATE, DELETE ON TABLE schema_migrations FROM rollback_runtime;
REVOKE UPDATE, DELETE ON TABLE audit_events, listing_history FROM rollback_runtime;
SQL
}

stage=migrate-108
docker run --rm "${runtime[@]}" -e "DATABASE_URL=$owner_dsn" "$image" migrate > "$output/baseline-migrate.log"
test "$(psql_db -Atc 'SELECT count(*) FROM schema_migrations')" -eq 108
printf "CREATE ROLE rollback_runtime LOGIN PASSWORD '%s' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;\n" "$runtime_password" | psql_db --quiet
grant_runtime
docker run --rm "${runtime[@]}" -e "DATABASE_URL=$owner_dsn" --entrypoint node "$image" /qa-engine/fixtures.cjs seed > "$output/browser-fixture.json"
listing_id=$(node -p 'require(process.argv[1]).listings.owner.published' "$output/browser-fixture.json")
[[ "$listing_id" =~ ^[0-9a-f-]{36}$ ]]

stage=old-services-baseline
docker run -d --name "$relay" "${runtime[@]}" --mount "type=bind,src=$state/sockets,dst=/qa-sockets" \
  --entrypoint node "$image" /qa-engine/relay.cjs inside /qa-sockets >/dev/null
node "$engine/relay.cjs" outside "$state/sockets" > "$output/relay.log" 2>&1 &
printf '%s\n' "$!" > "$state/relay.pid"
start_app() {
  docker run -d --name "$api" "${runtime[@]}" "$image" api >/dev/null
  docker run -d --name "$web" "${runtime[@]}" "$image" web >/dev/null
  wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44171/health/ready
  wait_until 60 curl --noproxy '*' -fsS http://127.0.0.1:44170/health
}
start_app
timeout 120s docker run --rm "${runtime[@]}" "$image" search --reindex --once \
  > "$output/baseline-reindex.log"

record_ledger() {
  psql_db -Atc "SELECT checksum || '  apps/api/migrations/' || name FROM schema_migrations ORDER BY name" > "$1"
}
snapshot() {
  local label=$1
  docker exec "$db" pg_dump -Fc -U rollback_owner -d rollback_121 > "$output/$label.dump"
  docker exec -i "$db" pg_restore --list < "$output/$label.dump" > "$output/$label.dump-manifest.txt"
  sha256sum "$output/$label.dump" > "$output/$label.dump-sha256.txt"
}

stage=baseline-probes
node "$engine/probe.cjs" before "$output/browser-fixture.json" > "$output/before-probes.json"
record_ledger "$output/ledger-108.txt"
cmp "$output/ledger-108.txt" "$output/previous-image-migration-sha256.txt"
snapshot before-108
collect_logs
docker rm -f "$web" "$api" >/dev/null

stage=migrate-121
apply_candidate() {
  docker run --rm "${runtime[@]}" --mount "type=bind,src=$migration_dir,dst=/qa-migrations,readonly" \
    -e "DATABASE_URL=$owner_dsn" --entrypoint node "$image" /qa-engine/fixtures.cjs migrate /qa-migrations
}
apply_candidate > "$output/candidate-migrate.log"
record_ledger "$output/ledger-121-before-rollback.txt"
cmp "$output/candidate-migration-sha256.txt" "$output/ledger-121-before-rollback.txt"
head -108 "$output/ledger-121-before-rollback.txt" | cmp "$output/ledger-108.txt" -
apply_candidate > "$output/candidate-migrate-repeat.log"
record_ledger "$output/ledger-121-after-repeat.txt"
cmp "$output/ledger-121-before-rollback.txt" "$output/ledger-121-after-repeat.txt"
grant_runtime
psql_db --quiet <<'SQL'
REVOKE DELETE ON TABLE listing_activity_totals FROM rollback_runtime;
SQL
role_proof=$(psql_db -Atc "SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,has_table_privilege(rolname,'listing_activity_totals','SELECT'),has_table_privilege(rolname,'listing_activity_totals','INSERT'),has_table_privilege(rolname,'listing_activity_totals','UPDATE'),has_table_privilege(rolname,'listing_activity_totals','DELETE') FROM pg_roles WHERE rolname='rollback_runtime'")
test "$role_proof" = 'rollback_runtime|f|f|f|t|t|t|f'
printf '%s\n' "$role_proof" > "$output/activity-grants.txt"
test "$(psql_db -Atc "SELECT recorded_views||'|'||favorite_additions FROM listing_activity_totals WHERE listing_id='$listing_id'")" = '1|0'

stage=post-migration-draft-fixture
docker run --rm -i "${runtime[@]}" -e "DATABASE_URL=$owner_dsn" --entrypoint node \
  "$image" /qa-engine/fixtures.cjs prepare-draft-121 < "$output/browser-fixture.json" \
  > "$output/draft-121-prepared.json"

stage=old-services-rollback
phase=after
start_app
timeout 120s docker run --rm "${runtime[@]}" "$image" search --once > "$output/after-search-queue.log"
node "$engine/probe.cjs" after "$output/browser-fixture.json" > "$output/after-probes.json"
test "$(psql_db -Atc "SELECT recorded_views||'|'||favorite_additions FROM listing_activity_totals WHERE listing_id='$listing_id'")" = '2|1'
record_ledger "$output/ledger-121-after-rollback.txt"
cmp "$output/ledger-121-before-rollback.txt" "$output/ledger-121-after-rollback.txt"
snapshot after-121
node -e 'const a=require(process.argv[1]); const b=require(process.argv[2]); const assert=require("node:assert/strict"); assert.equal(a.listingId,b.listingId); assert.deepEqual(a.photoIds,b.photoIds);' \
  "$output/before-probes.json" "$output/after-probes.json"
printf '{"previous":"%s","candidateSql":"%s","image":"%s","ledgerBefore":108,"ledgerAfter":121,"ledgerPreserved":true,"oldApiWrites":true,"publicAndPrivateCertificates":true,"storageAndSearchReused":true,"runtimeEnvironment":"isolated-staging"}\n' \
  "$previous" "$candidate" "$image" > "$output/engine-receipt.json"
