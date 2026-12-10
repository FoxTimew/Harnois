#!/usr/bin/env bash
# Inject restic's partial-backup exit status AFTER a real candidate snapshot exists.
set -Eeuo pipefail
umask 077
grep -qx 'HARNOIS_PROJECT=harnois-ops-source' /control/source.ops
cp /control/source.ops /control/partial.ops
printf 'RESTIC_BIN=/control/partial-restic\n' >> /control/partial.ops
cat > /control/partial-restic <<'EOF'
#!/usr/bin/env bash
if [[ ${1:-} == backup ]]; then
  /usr/local/bin/restic "$@" || exit $?
  /usr/local/bin/restic snapshots --json --tag pending > /control/partial-candidates.json
  exit 3
fi
exec /usr/local/bin/restic "$@"
EOF
chmod 700 /control/partial-restic
before=$(jq -r .id /control/source-state/last-backup.json)
result=0
bash /import/ops/backup.sh /control/partial.ops > /control/partial-run.log 2>&1 || result=$?
[[ "$result" == 3 ]]
jq -e 'length==1 and (.[0].tags|index("pending"))!=null and (.[0].tags|index("complete"))==null' /control/partial-candidates.json >/dev/null
[[ $(jq -r .id /control/source-state/last-backup.json) == "$before" ]]
source /import/ops/common.sh
load_config /control/source.ops
restic_config
for service in app worker seaweedfs; do healthy "$service"; done
"$RESTIC_BIN" snapshots --json > /control/partial-after.json
jq -e 'all(.[]; (.tags|index("pending"))==null)' /control/partial-after.json >/dev/null
printf '{"fault":"injected exit 3 after real candidate snapshot","exitCode":3,"candidateExisted":true,"candidateRemoved":true,"servicesHealthy":true,"previousCompleteSnapshotPreserved":true}\n'
