#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Configuration required}"
[[ ${2:-} == --confirm-no-unapplied-erasures && ${3:-} == --confirm-outbound-review ]] || fail RESTORE_REVIEW_CONFIRMATIONS_REQUIRED
private_file "$HARNOIS_STATE_DIR/restore-review.json"
jq -e --arg project "$HARNOIS_PROJECT" '.project==$project and .reviewRequired==true' "$HARNOIS_STATE_DIR/restore-review.json" >/dev/null
[[ $(git -C "$HARNOIS_CHECKOUT" rev-parse HEAD) == "$(jq -r .commit "$HARNOIS_STATE_DIR/restore-review.json")" ]] || fail RESTORE_CHECKOUT_MISMATCH
private_tmp
finish() {
  local result=$?
  trap - EXIT INT TERM
  if (( result != 0 )); then compose stop --timeout 60 app worker >"$WORK/stop.log" 2>&1 || true; fi
  remove_work
  exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
image_inventory
jq -S 'map({service,id})|sort_by(.service)' "$WORK/images.json" >"$WORK/current-images.json"
jq -S '.images|map({service,id})|sort_by(.service)' "$HARNOIS_STATE_DIR/restore-review.json" >"$WORK/expected-images.json"
cmp "$WORK/current-images.json" "$WORK/expected-images.json" || fail RESTORE_IMAGE_MISMATCH
stage VERIFY_REPLAY_CHECKPOINT privacy_cli verify >"$WORK/current-checkpoint.json" 2>"$WORK/ledger.stderr"
private_file "$HARNOIS_STATE_DIR/restore-ledger-checkpoint.json"
jq -S '{version,count,digest}' "$HARNOIS_STATE_DIR/restore-ledger-checkpoint.json" >"$WORK/replayed-head.json"
jq -S '{version,count,digest}' "$WORK/current-checkpoint.json" >"$WORK/current-head.json"
cmp "$WORK/replayed-head.json" "$WORK/current-head.json" || fail NEW_ERASURES_REQUIRE_REPLAY
if [[ -n ${ERASURE_LEDGER_CHECKPOINT_FILE:-} || $(jq -r .count "$WORK/current-head.json") != 0 ]]; then
  private_file "${ERASURE_LEDGER_CHECKPOINT_FILE:?Latest off-server checkpoint required}"
  jq -S '{version,count,digest}' "$ERASURE_LEDGER_CHECKPOINT_FILE" >"$WORK/offsite-head.json"
  cmp "$WORK/current-head.json" "$WORK/offsite-head.json" || fail LEDGER_FRESHNESS_UNCONFIRMED
fi
resume_worker() { compose start worker && wait_healthy worker; }
resume_app() { compose start app && wait_healthy app; }
stage RESUME_WORKER resume_worker >"$WORK/start-worker.log" 2>&1
stage RESUME_APP resume_app >"$WORK/start-app.log" 2>&1
mv -- "$HARNOIS_STATE_DIR/restore-review.json" "$HARNOIS_STATE_DIR/last-restoration.json"
event RESTORE_SERVICES_READY
