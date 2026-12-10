#!/usr/bin/env bash
set -Eeuo pipefail
C=/var/lib/docker/volumes/harnois-ops-code/_data
D=(docker compose -p harnois-ops-restored --env-file /control/restored.config -f "$C/compose.prod.yml" -f "$C/tests/operations/runtime.yml")
probe() {
  "${D[@]}" --profile tools run --rm --no-deps --entrypoint node migrate --conditions=react-server --import tsx tests/operations/health-failure.ts "$1"
}
trap '"${D[@]}" start db seaweedfs worker >/dev/null 2>&1' EXIT
"${D[@]}" stop --timeout 60 worker >/dev/null
probe worker
"${D[@]}" start worker >/dev/null
sleep 3
"${D[@]}" stop --timeout 60 seaweedfs >/dev/null
probe storage
"${D[@]}" start seaweedfs >/dev/null
sleep 5
"${D[@]}" stop --timeout 60 db >/dev/null
result=0
"${D[@]}" exec -T app node .next/worker/health.mjs app > /control/health-database-down.json || result=$?
[[ "$result" == 1 ]]
jq -e '.status=="unavailable" and .checks.database=="unavailable"' /control/health-database-down.json
"${D[@]}" start db >/dev/null
printf '{"scenario":"database-down","internalCheckExit":1,"boundedFailure":true}\n'
