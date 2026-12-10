#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Root-owned operations configuration required}"
restic_config
SNAPSHOT=${2:?Explicit completed snapshot ID required}
[[ "$SNAPSHOT" =~ ^[0-9a-f]{64}$ ]] || fail FULL_SNAPSHOT_ID_REQUIRED
: "${HARNOIS_RESTORE_DIR:?}"
[[ -z $(compose ps --all --quiet) ]] || fail FRESH_INSTALLATION_REQUIRED
for volume in postgres-data s3-data s3-config; do
  if docker volume inspect "${HARNOIS_PROJECT}_$volume" >/dev/null 2>&1; then
    path=$(docker volume inspect --format '{{.Mountpoint}}' "${HARNOIS_PROJECT}_$volume")
    [[ -d "$path" && ! -L "$path" && -z $(find "$path" -mindepth 1 ! -type d -print -quit) ]] || fail FRESH_VOLUMES_REQUIRED
  fi
done
[[ -d "$ERASURE_LEDGER_DIR" ]] || fail CURRENT_LEDGER_REPLAY_REQUIRED
private_tmp
RESTORE_PARENT=$(realpath -m -- "$HARNOIS_RESTORE_DIR")
[[ "$RESTORE_PARENT" != / && ! -L "$HARNOIS_RESTORE_DIR" ]] || fail INVALID_RESTORE_DIRECTORY
mkdir -p -- "$RESTORE_PARENT"
chmod 700 "$RESTORE_PARENT"
RESTORE="$RESTORE_PARENT/$RUN_ID"
mkdir -m 700 -- "$RESTORE"
TOTAL_START=$(now_ms)
finish() {
  local result=$?
  trap - EXIT INT TERM
  if (( result != 0 )); then
    # Never reopen the restored database or deliver restored notifications after failure.
    compose stop --timeout 60 app worker >"$WORK/restore-stop.log" 2>&1 || true
    event RESTORE_FAILED_SERVICES_REMAIN_STOPPED
  fi
  remove_work
  exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$RESTIC_BIN" snapshots --json "$SNAPSHOT" >"$WORK/snapshot.json" 2>"$WORK/snapshot.stderr"
jq -e --arg host "$HARNOIS_BACKUP_ID" 'length==1 and .[0].hostname==$host and (.[0].tags|index("complete"))!=null and (.[0].tags|index("pending"))==null' "$WORK/snapshot.json" >/dev/null
stage RESTIC_RESTORE "$RESTIC_BIN" restore --verify --target "$RESTORE" "$SNAPSHOT" >"$WORK/restore.log" 2>&1
stage VERIFY_ARCHIVE python3 "$OPS_ROOT/metadata.py" verify "$RESTORE" "$WORK/snapshot.json"
PAYLOAD=$(jq -er .payload "$RESTORE/verified.json")
SOURCE_STORAGE=$(jq -er .storage "$RESTORE/verified.json")
REVISION=$(jq -er .commit "$RESTORE/verified.json")
[[ $(git -C "$HARNOIS_CHECKOUT" rev-parse HEAD) == "$REVISION" ]] || fail RESTORE_CHECKOUT_MISMATCH
stage CREATE_INSTALLATION compose create --no-build db seaweedfs app worker >"$WORK/create.log" 2>&1
image_inventory
jq -S 'map({service,id})|sort_by(.service)' "$WORK/images.json" >"$WORK/current-images.json"
jq -S '.images|map({service,id})|sort_by(.service)' "$RESTORE/verified.json" >"$WORK/snapshot-images.json"
cmp "$WORK/current-images.json" "$WORK/snapshot-images.json" || fail RESTORE_IMAGE_MISMATCH
TARGET_STORAGE=$(storage_path)
# Docker may copy empty directories (filerldb2) from the image into a new volume.
[[ -d "$TARGET_STORAGE" && ! -L "$TARGET_STORAGE" && -z $(find "$TARGET_STORAGE" -mindepth 1 ! -type d -print -quit) ]] || fail EMPTY_STORAGE_REQUIRED
stage RESTORE_STORAGE cp -a -- "$SOURCE_STORAGE/." "$TARGET_STORAGE/"
start_database() { compose start db && wait_healthy db; }
stage START_DATABASE start_database >"$WORK/start-db.log" 2>&1
# shellcheck disable=SC2016
TABLES=$(compose exec -T db sh -ceu 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname=current_schema()"')
[[ "$TABLES" == 0 ]] || fail EMPTY_DATABASE_REQUIRED
restore_database() {
  # shellcheck disable=SC2016
  compose exec -T db sh -ceu 'pg_restore --version | grep -q " 17\."; exec pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error --no-owner --no-acl' <"$PAYLOAD/database.dump" >"$WORK/pg-restore.log" 2>&1
}
stage POSTGRES_RESTORE restore_database
start_storage() { compose up -d --no-build seaweedfs s3-bucket && wait_healthy seaweedfs; }
stage START_STORAGE start_storage >"$WORK/start-storage.log" 2>&1
stage RESTORED_INVENTORY operation_cli inventory-verified >"$WORK/restored-inventory.json" 2>"$WORK/inventory.stderr"
stage COMPARE_RESTORATION python3 "$OPS_ROOT/metadata.py" compare "$PAYLOAD/inventory.json" "$WORK/restored-inventory.json" "$HARNOIS_STATE_DIR/restore-comparison.json"
stage VERIFY_CURRENT_LEDGER privacy_cli verify >"$WORK/current-checkpoint.json" 2>"$WORK/ledger.stderr"
if [[ -f "$PAYLOAD/ledger-checkpoint.json" ]]; then cp -- "$PAYLOAD/ledger-checkpoint.json" "$WORK/snapshot-checkpoint.json";
else printf '{"version":1,"count":0,"digest":"%064d"}\n' 0 >"$WORK/snapshot-checkpoint.json"; fi
if [[ -n ${ERASURE_LEDGER_CHECKPOINT_FILE:-} || $(jq -r .count "$WORK/current-checkpoint.json") != 0 || $(jq -r .count "$WORK/snapshot-checkpoint.json") != 0 ]]; then
  : "${ERASURE_LEDGER_CHECKPOINT_FILE:?Latest off-server checkpoint required}"
  private_file "$ERASURE_LEDGER_CHECKPOINT_FILE"
  jq -n --slurpfile current "$ERASURE_LEDGER_CHECKPOINT_FILE" --slurpfile snapshot "$WORK/snapshot-checkpoint.json" '{current:$current[0],snapshot:$snapshot[0]}' >"$WORK/replay-input.json"
  stage REPLAY_ERASURES privacy_cli replay --writers-stopped <"$WORK/replay-input.json" >"$WORK/replay.json" 2>"$WORK/replay.stderr"
fi
cp -- "$WORK/current-checkpoint.json" "$HARNOIS_STATE_DIR/restore-ledger-checkpoint.json"
stage QUARANTINE_RESTORED_DELIVERIES operation_cli quarantine-restore --writers-stopped >"$WORK/quarantine.jsonl" 2>"$WORK/quarantine.stderr"
jq --arg project "$HARNOIS_PROJECT" --arg snapshot "$SNAPSHOT" --arg run "$RUN_ID" '{project:$project,snapshot:$snapshot,run:$run,commit:.commit,images:.images,reviewRequired:true}' "$RESTORE/verified.json" >"$HARNOIS_STATE_DIR/restore-review.json"
event RESTORE_DATA_COMPLETE "$(( $(now_ms) - TOTAL_START ))" >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"
# Sensitive temporary material is no longer needed. The authoritative copy remains encrypted in restic.
[[ "$RESTORE" == "$RESTORE_PARENT/$RUN_ID" && $(realpath -- "$RESTORE") == "$RESTORE" ]] || fail RESTORE_CLEANUP_PATH_INVALID
rm -rf --one-file-system -- "$RESTORE"
event RESTORE_READY_FOR_OPERATOR_REVIEW
