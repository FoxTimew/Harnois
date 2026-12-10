#!/usr/bin/env bash
set -Eeuo pipefail
export HARNOIS_LAB_BRANCH=feat/12-privacy-erasure
bash /import/tests/operations/setup-lab.sh
install -d -m 700 -o 65532 -g 65532 /control/ledger /mirror
openssl rand -hex 32 > /control/secrets/ledger-key
chown 65532:65532 /control/secrets/ledger-key
chmod 400 /control/secrets/ledger-key
python3 - <<'PY'
from pathlib import Path
root=Path('/control')
code='/var/lib/docker/volumes/harnois-ops-code/_data'
host='/var/lib/docker/volumes/harnois-ops-control/_data'
for name in ['source','restored']:
    p=root/f'{name}.config'
    with p.open('a') as f:
        f.write(f'PRIVACY_LEDGER_HOST_DIR={host}/ledger\nPRIVACY_LEDGER_MIRROR_HOST_DIR=/var/lib/docker/volumes/harnois-ops-erasure-mirror/_data\nPRIVACY_LEDGER_KEY_HOST_PATH={host}/secrets/ledger-key\n')
    p=root/f'{name}.ops'
    text=p.read_text().replace(f'{code}/tests/operations/runtime.yml', f'{code}/tests/privacy-erasure/runtime.yml {code}/compose.privacy.yml')
    p.write_text(text+'ERASURE_LEDGER_CHECKPOINT_FILE=/control/latest-offsite-head.json\n')
PY
printf '{"fixture":"erasure","configured":true}\n'
