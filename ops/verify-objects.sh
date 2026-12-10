#!/usr/bin/env bash
# Online monthly content verification. Reports contain private keys/IDs; never send them to journald.
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Root-owned operations configuration required}"
STATE="$HARNOIS_STATE_DIR/object-verification.json"
MONTH=$(TZ=Europe/Paris date +%Y-%m)
MODE=${2:-resume}
[[ "$MODE" == resume || "$MODE" == --new-cycle ]] || fail INVALID_VERIFICATION_MODE
if [[ -s "$STATE" ]]; then
  if [[ "$MODE" == --new-cycle ]] || jq -e --arg month "$MONTH" '.done and (.startedAt[0:7] != $month)' "$STATE" >/dev/null; then
    mv -- "$STATE" "$HARNOIS_STATE_DIR/object-verification-$(jq -er .runId "$STATE").json"
  elif jq -e .done "$STATE" >/dev/null; then
    jq -e '.errors == 0' "$STATE" >/dev/null || fail OBJECT_VERIFICATION_DISCREPANCIES
    exit 0
  fi
fi
[[ -f "$STATE" ]] || : >"$STATE"
BATCH="$HARNOIS_STATE_DIR/object-verification-batch.json"
while true; do
  operation_cli verify-objects <"$STATE" >"$BATCH" 2>"$HARNOIS_STATE_DIR/object-verification.stderr"
  jq -e '.state.version==1 and (.state.runId|test("^[a-f0-9-]{36}$")) and (.issues|type=="array")' "$BATCH" >/dev/null
  SCAN=$(jq -er .state.runId "$BATCH")
  # Append report before advancing the cursor. Replay can duplicate a batch after a crash, never skip it.
  cat "$BATCH" >>"$HARNOIS_STATE_DIR/object-verification-$SCAN.jsonl"
  jq .state "$BATCH" >"$STATE.next"
  mv -- "$STATE.next" "$STATE"
  jq -e .done "$STATE" >/dev/null && break
  sleep 0.25
done
event OBJECT_VERIFICATION_COMPLETED
jq -e '.errors == 0' "$STATE" >/dev/null || fail OBJECT_VERIFICATION_DISCREPANCIES
