#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
OPS_ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

fail() { printf '{"level":"error","event":"%s"}\n' "$1" >&2; exit 1; }
private_file() {
  [[ -f "$1" && ! -L "$1" && $(stat -c %u "$1") == 0 ]] || fail PRIVATE_FILE_REQUIRED
  local mode
  mode=$(stat -c %a "$1")
  (( (8#$mode & 077) == 0 )) || fail PRIVATE_FILE_PERMISSIONS
}
load_config() {
  [[ $(id -u) == 0 ]] || fail ROOT_REQUIRED
  private_file "$1"
  # This is an explicitly trusted, root-owned shell configuration; never the application's env-file.
  # shellcheck disable=SC1090
  source "$1"
  : "${HARNOIS_PROJECT:?}" "${HARNOIS_CHECKOUT:?}" "${HARNOIS_ENV_FILE:?}" "${HARNOIS_LOCK_FILE:?}"
  : "${HARNOIS_BACKUP_ID:?}" "${HARNOIS_TMP_DIR:?}" "${HARNOIS_STATE_DIR:?}" "${ERASURE_LEDGER_DIR:?}"
  [[ "$HARNOIS_PROJECT" =~ ^[a-z0-9][a-z0-9_-]+$ && "$HARNOIS_BACKUP_ID" =~ ^[a-zA-Z0-9_-]+$ ]] || fail INVALID_INSTALLATION_ID
  private_file "$HARNOIS_ENV_FILE"
  mkdir -p -- "$HARNOIS_STATE_DIR" "$(dirname -- "$HARNOIS_LOCK_FILE")"
  chmod 700 "$HARNOIS_STATE_DIR"
  exec 9>"$HARNOIS_LOCK_FILE"
  flock -n 9 || fail OPERATION_ALREADY_RUNNING
  export COMPOSE_PROJECT_NAME="$HARNOIS_PROJECT"
  COMPOSE=(docker compose --project-name "$HARNOIS_PROJECT" --env-file "$HARNOIS_ENV_FILE")
  for file in "${HARNOIS_COMPOSE_FILES[@]}"; do COMPOSE+=(-f "$file"); done
  RUN_ID=$(cat /proc/sys/kernel/random/uuid)
}
restic_config() {
  : "${RESTIC_ENV_FILE:?}"
  private_file "$RESTIC_ENV_FILE"
  set -a
  # shellcheck disable=SC1090
  source "$RESTIC_ENV_FILE"
  set +a
  : "${RESTIC_PASSWORD_FILE:?}" "${RESTIC_REPOSITORY_FILE:?}"
  private_file "$RESTIC_PASSWORD_FILE"
  private_file "$RESTIC_REPOSITORY_FILE"
  local repository
  repository=$(<"$RESTIC_REPOSITORY_FILE")
  [[ "$repository" == sftp:* || "$repository" == s3:* ]] || fail OFF_SERVER_REPOSITORY_REQUIRED
  unset RESTIC_PASSWORD RESTIC_PASSWORD_COMMAND RESTIC_REPOSITORY DEBUG_LOG
  RESTIC_BIN=${RESTIC_BIN:-/usr/local/bin/restic}
  [[ "$("$RESTIC_BIN" version)" == 'restic 0.20.0 '* ]] || fail RESTIC_VERSION_MISMATCH
}
compose() { "${COMPOSE[@]}" "$@"; }
container_id() { compose ps --all --quiet "$1"; }
running() { [[ $(docker inspect --format '{{.State.Running}}' "$(container_id "$1")") == true ]]; }
healthy() { [[ $(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(container_id "$1")") == healthy ]]; }
wait_healthy() {
  local deadline=$((SECONDS + 180))
  until healthy "$1"; do (( SECONDS < deadline )) || return 1; sleep 0.5; done
}
start_existing() {
  # Restart the exact existing service container; dependencies are already checked by the caller.
  local id
  id=$(container_id "$1")
  [[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || return 1
  docker start "$id"
}
stopped_cleanly() {
  local value
  value=$(docker inspect --format '{{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}' "$(container_id "$1")")
  [[ "$value" == 'false false 0' || "$value" == 'false false 143' ]]
}
storage_path() {
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$(container_id seaweedfs)"
}
now_ms() { date +%s%3N; }
event() { python3 "$OPS_ROOT/metadata.py" event "$1" "$RUN_ID" "${2:-0}"; }
stage() {
  local name=$1 start result=0; shift
  start=$(now_ms)
  "$@" || result=$?
  if (( result != 0 )); then name="${name}_FAILED"; fi
  event "$name" "$(( $(now_ms) - start ))" >>"$HARNOIS_STATE_DIR/$RUN_ID.jsonl"
  return "$result"
}
private_tmp() {
  [[ $(findmnt -T "$HARNOIS_TMP_DIR" -n -o FSTYPE) == tmpfs ]] || fail TMPFS_REQUIRED
  [[ -d "$HARNOIS_TMP_DIR" && ! -L "$HARNOIS_TMP_DIR" ]] || fail INVALID_TMPFS
  WORK="$HARNOIS_TMP_DIR/work"
  [[ ! -e "$WORK" ]] || fail STALE_WORKSPACE_REQUIRES_REVIEW
  mkdir -m 700 -- "$WORK"
}
remove_work() {
  # Only this invocation's fixed workspace, on the validated tmpfs, may be removed.
  [[ -n ${WORK:-} && "$WORK" == "$HARNOIS_TMP_DIR/work" && -d "$WORK" && ! -L "$WORK" ]] || return 0
  rm -rf --one-file-system -- "$WORK"
}
operation_cli() {
  compose --profile tools run --rm --no-deps --entrypoint node migrate --conditions=react-server --import tsx scripts/operations.ts "$@"
}
privacy_cli() {
  compose --profile tools run --rm --no-deps -T --entrypoint node migrate --conditions=react-server --import tsx scripts/privacy-erasure.ts "$@"
}
dump_database() {
  # Variables belong to the container, not the host shell.
  # shellcheck disable=SC2016
  compose exec -T db sh -ceu 'pg_dump --version | grep -q " 17\."; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-acl' >"$PAYLOAD/database.dump" 2>"$WORK/dump.stderr"
}
image_inventory() {
  local service image
  for service in app worker db seaweedfs; do
    image=$(docker inspect --format '{{.Image}}' "$(container_id "$service")") || return 1
    docker image inspect "$image" | jq --arg service "$service" '.[0] | {service:$service,id:.Id,digests:.RepoDigests,size:.Size}' || return 1
  done | jq -s . >"$WORK/images.json"
}
