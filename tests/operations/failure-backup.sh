#!/usr/bin/env bash
# Fault injection around a REAL restic upload; only the named disposable source is allowed.
set -Eeuo pipefail
umask 077
grep -qx 'HARNOIS_PROJECT=harnois-ops-source' /control/source.ops
cp /control/source.ops /control/failure.ops
printf 'RESTIC_BIN=/control/slow-restic\n' >> /control/failure.ops
cat > /control/slow-restic <<'EOF'
#!/usr/bin/env bash
if [[ ${1:-} == backup ]]; then exec /usr/local/bin/restic "$@" --limit-upload 128; fi
exec /usr/local/bin/restic "$@"
EOF
chmod 700 /control/slow-restic
before=$(jq -r .id /control/source-state/last-backup.json)
bash /import/ops/backup.sh /control/failure.ops > /control/failure-run.log 2>&1 &
pid=$!
deadline=$((SECONDS+180))
until [[ -s /scratch/work/backup.jsonl ]]; do
  kill -0 "$pid" || exit 1
  (( SECONDS < deadline )) || exit 1
  sleep 1
done
# The process is writing real encrypted data packs over SFTP.
sleep 2
kill -TERM "$pid"
result=0
wait "$pid" || result=$?
[[ "$result" == 143 ]]
[[ $(jq -r .id /control/source-state/last-backup.json) == "$before" ]]
source /import/ops/common.sh
load_config /control/source.ops
restic_config
for service in app worker seaweedfs; do healthy "$service"; done
"$RESTIC_BIN" snapshots --json > /control/failure-snapshots.json
jq -e 'all(.[]; (.tags|index("pending"))==null)' /control/failure-snapshots.json >/dev/null
printf '{"fault":"SIGTERM during real restic upload","exitCode":143,"servicesHealthy":true,"previousCompleteSnapshotPreserved":true,"pendingSnapshots":0}\n'
