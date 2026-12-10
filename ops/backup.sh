#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Root-owned operations configuration required}"
restic_config
private_tmp
PAYLOAD="$WORK/payload"
mkdir -m 700 "$PAYLOAD"
APP_WAS_RUNNING=false WORKER_WAS_RUNNING=false STORAGE_WAS_RUNNING=false
INTERRUPTION_START=0 RESTARTED=false SUCCESS=false
BACKUP_PID=
WRITER_PIDS=()
capture_snapshot() {
  "$RESTIC_BIN" backup --json --verbose=2 --host "$HARNOIS_BACKUP_ID" --tag harnois --tag pending --tag "run:$RUN_ID" "$PAYLOAD" "$STORAGE" &
  BACKUP_PID=$!
  local result=0
  wait "$BACKUP_PID" || result=$?
  BACKUP_PID=
  return "$result"
}
discard_candidate() {
  local candidate
  local -a candidates=()
  "$RESTIC_BIN" snapshots --json --host "$HARNOIS_BACKUP_ID" --tag "harnois,run:$RUN_ID,pending" >"$WORK/candidates.json" || return 1
  jq -e 'all(.[]; .id|test("^[0-9a-f]{64}$"))' "$WORK/candidates.json" >/dev/null || return 1
  mapfile -t candidates < <(jq -r '.[].id' "$WORK/candidates.json")
  for candidate in "${candidates[@]}"; do
    # A tag filter without an ID or retention policy does not delete snapshots.
    "$RESTIC_BIN" forget "$candidate" || return 1
  done
}

restart_services() {
  if [[ "$STORAGE_WAS_RUNNING" == true ]]; then
    stage START_STORAGE start_existing seaweedfs >>"$WORK/restart.log" 2>&1 || return 1
    stage WAIT_STORAGE_HEALTH wait_healthy seaweedfs || return 1
  fi
  if [[ "$WORKER_WAS_RUNNING" == true ]]; then
    stage START_WORKER start_existing worker >>"$WORK/restart.log" 2>&1 || return 1
    stage WAIT_WORKER_HEALTH wait_healthy worker || return 1
  fi
  if [[ "$APP_WAS_RUNNING" == true ]]; then
    stage START_APP start_existing app >>"$WORK/restart.log" 2>&1 || return 1
    stage WAIT_APP_HEALTH wait_healthy app || return 1
  fi
  RESTARTED=true
  if (( INTERRUPTION_START > 0 )); then event SERVICE_INTERRUPTION "$(( $(now_ms) - INTERRUPTION_START ))" >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"; fi
}
stop_writers() {
  local app_pid worker_pid failed=0
  # Independent drains remain concurrent; both must finish cleanly before inventory/dump.
  (trap - EXIT INT TERM; stage STOP_APP compose stop --timeout 60 app) & app_pid=$!
  WRITER_PIDS+=("$app_pid")
  (trap - EXIT INT TERM; stage STOP_WORKER compose stop --timeout 60 worker) & worker_pid=$!
  WRITER_PIDS+=("$worker_pid")
  wait "$app_pid" || failed=1
  wait "$worker_pid" || failed=1
  WRITER_PIDS=()
  return "$failed"
}
finish() {
  local code=$?
  trap - EXIT INT TERM
  # Never race a still-running drain with recovery when interrupted during STOP_WRITERS.
  for writer_pid in "${WRITER_PIDS[@]}"; do wait "$writer_pid" 2>/dev/null || true; done
  if [[ -n "$BACKUP_PID" ]]; then
    kill -TERM "$BACKUP_PID" 2>/dev/null || true
    for ((attempt=0; attempt<30; attempt++)); do
      kill -0 "$BACKUP_PID" 2>/dev/null || break
      sleep 1
    done
    kill -KILL "$BACKUP_PID" 2>/dev/null || true
    wait "$BACKUP_PID" 2>/dev/null || true
  fi
  if [[ "$SUCCESS" != true ]]; then
    # Exit 3 can have created a partial snapshot. It must never acquire the complete tag.
    if ! discard_candidate >"$WORK/discard.log" 2>&1; then
      event CANDIDATE_DISCARD_FAILED >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"
    fi
    event BACKUP_FAILED >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"
  fi
  if [[ "$RESTARTED" != true ]]; then
    if ! restart_services; then event RESTART_FAILED >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"; code=1; fi
  fi
  remove_work
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Repository access and the complete dependency set are checked before interruption.
"$RESTIC_BIN" snapshots --json >"$WORK/snapshots.json" 2>"$WORK/restic.stderr"
for service in app worker seaweedfs db; do running "$service" || fail REQUIRED_SERVICE_STOPPED; done
[[ -z $(compose ps --quiet migrate) ]] || fail MAINTENANCE_COMMAND_RUNNING
APP_WAS_RUNNING=true WORKER_WAS_RUNNING=true STORAGE_WAS_RUNNING=true
STORAGE=$(storage_path)
[[ -d "$STORAGE" && ! -L "$STORAGE" && "$STORAGE" == /* ]] || fail INVALID_STORAGE_VOLUME
[[ -d "$ERASURE_LEDGER_DIR" && ! -L "$ERASURE_LEDGER_DIR" ]] || fail LEDGER_DIRECTORY_REQUIRED
INTERRUPTION_START=$(now_ms)
stage STOP_WRITERS stop_writers >"$WORK/stop-writers.log" 2>&1
if ! stopped_cleanly app || ! stopped_cleanly worker; then fail WRITERS_NOT_DRAINED; fi
stage VERIFY_LEDGER_MIRRORS privacy_cli verify >"$PAYLOAD/ledger-checkpoint.json" 2>"$WORK/ledger.stderr"
if [[ -f "$ERASURE_LEDGER_DIR/head.json" ]]; then
  jq -S '{version,count,digest}' "$ERASURE_LEDGER_DIR/head.json" >"$WORK/host-head.json"
  jq -S '{version,count,digest}' "$PAYLOAD/ledger-checkpoint.json" >"$WORK/container-head.json"
  cmp "$WORK/host-head.json" "$WORK/container-head.json" || fail LEDGER_MOUNT_MISMATCH
elif [[ -n $(find "$ERASURE_LEDGER_DIR" -mindepth 1 -print -quit) ]]; then fail LEDGER_HEAD_REQUIRED;
elif [[ $(jq -r .count "$PAYLOAD/ledger-checkpoint.json") != 0 ]]; then fail LEDGER_MOUNT_MISMATCH; fi
stage STORAGE_CLEANUP operation_cli prepare-backup --writers-stopped >"$WORK/cleanup.jsonl" 2>"$WORK/cleanup.stderr"
stage LOGICAL_INVENTORY operation_cli inventory >"$PAYLOAD/inventory.json" 2>"$WORK/inventory.stderr"
stage POSTGRES_DUMP dump_database
stage STOP_STORAGE compose stop --timeout 60 seaweedfs >"$WORK/stop-storage.log" 2>&1
stopped_cleanly seaweedfs || fail STORAGE_NOT_DRAINED
cp -a -- "$ERASURE_LEDGER_DIR" "$PAYLOAD/erasure-ledger"
image_inventory
REVISION=$(git -C "$HARNOIS_CHECKOUT" rev-parse HEAD)
stage MANIFEST python3 "$OPS_ROOT/metadata.py" manifest "$PAYLOAD" "$STORAGE" "$REVISION" "$WORK/images.json"
stage RESTIC_BACKUP capture_snapshot >"$WORK/backup.jsonl" 2>"$WORK/backup.stderr"
SNAPSHOT=$(jq -er 'select(.message_type=="summary") | .snapshot_id // empty' "$WORK/backup.jsonl")
[[ "$SNAPSHOT" =~ ^[0-9a-f]{8,64}$ ]] || fail SNAPSHOT_MISSING
jq 'select(.message_type=="summary") | {files_new,files_changed,files_unmodified,data_added,data_added_packed,total_files_processed,total_bytes_processed,total_duration}' "$WORK/backup.jsonl" >"$HARNOIS_STATE_DIR/$RUN_ID-summary.json"
jq -s '[.[]|select(.message_type=="verbose_status")|{action,item,data_size,data_size_in_repo,duration}]' "$WORK/backup.jsonl" >"$HARNOIS_STATE_DIR/$RUN_ID-files.json"
stage RESTART restart_services
# A completed snapshot is published only after both data capture and verified recovery.
stage PUBLISH "$RESTIC_BIN" tag --add complete --remove pending "$SNAPSHOT" >"$WORK/publish.log" 2>&1
SUCCESS=true
"$RESTIC_BIN" snapshots --json --host "$HARNOIS_BACKUP_ID" --tag "harnois,run:$RUN_ID,complete" | jq -e 'if length==1 then .[0] | {id,time,hostname,tags} else error("Snapshot count") end' >"$HARNOIS_STATE_DIR/last-backup.json"
stage RETENTION "$RESTIC_BIN" forget --host "$HARNOIS_BACKUP_ID" --tag harnois,complete --group-by host --keep-daily 30 --prune >"$WORK/retention.log" 2>&1
stage INTEGRITY "$RESTIC_BIN" check --read-data-subset="$((10#$(date +%u)))/7" >"$WORK/integrity.log" 2>&1
event BACKUP_COMPLETED
