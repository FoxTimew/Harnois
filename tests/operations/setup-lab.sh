#!/usr/bin/env bash
# Disposable Docker Desktop/Linux laboratory. All credentials below are fictitious.
set -Eeuo pipefail
umask 077
CODE=/var/lib/docker/volumes/harnois-ops-code/_data
[[ -d /import/.git && -d /control && -d "$CODE" ]] || exit 1
if [[ ! -e "$CODE/.git" ]]; then git -c safe.directory=/import clone --no-hardlinks --branch "${HARNOIS_LAB_BRANCH:-feat/12-operations}" /import "$CODE"; fi
# This volume contains only committed source, never env-files. Tooling runs as UID 1000.
chmod -R a+rX "$CODE"
install -d -m 700 /control/ledger /control/secrets /root/.ssh
if [[ ! -f /root/.ssh/id_ed25519 ]]; then ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/id_ed25519; fi
cp /root/.ssh/id_ed25519.pub /keys/backup.pub
chmod 644 /keys/backup.pub
python3 - <<'PY'
from pathlib import Path
import json, os, secrets
root=Path('/control')
password=root/'secrets/restic-password'
if not password.exists(): password.write_text(secrets.token_urlsafe(40)+'\n')
(root/'secrets/restic-repository').write_text('sftp:opsbackup@harnois-backup-test:/repo/harnois\n')
(root/'restic.config').write_text('RESTIC_PASSWORD_FILE=/control/secrets/restic-password\nRESTIC_REPOSITORY_FILE=/control/secrets/restic-repository\nRESTIC_CACHE_DIR=/control/restic-cache\n')
code='/var/lib/docker/volumes/harnois-ops-code/_data'
for name,port in [('source',3052),('restored',3053)]:
    values={'APP_PORT':str(port),'POSTGRES_USER':'harnois','POSTGRES_PASSWORD':'operations-fixture-only','POSTGRES_DB':'harnois_test','DATABASE_URL':'postgresql://harnois:operations-fixture-only@db:5432/harnois_test','BETTER_AUTH_SECRET':'operations-fixture-auth-secret-at-least-32','BETTER_AUTH_URL':f'http://localhost:{port}','ENCRYPTION_KEY':'ab'*32,'ENCRYPTION_KEY_ID':'operations-current','ENCRYPTION_DECRYPTION_KEYS':json.dumps({'primary':'cd'*32},separators=(',',':')),'TRUSTED_PROXY_IP_HEADER':'x-real-ip','S3_ENDPOINT':'http://seaweedfs:8333','S3_REGION':'us-east-1','S3_BUCKET':'harnois-files','S3_ACCESS_KEY':'fixture-app','S3_SECRET_KEY':'fixture-app-secret-only','S3_BOOTSTRAP_ACCESS_KEY':'fixture-bootstrap','S3_BOOTSTRAP_SECRET_KEY':'fixture-bootstrap-secret-only','S3_FORCE_PATH_STYLE':'true','SMTP_HOST':'mailpit','SMTP_PORT':'1025','SMTP_FROM':'fixture@example.invalid','SMTP_SECURE':'false','SMTP_REQUIRE_TLS':'false','LOG_LEVEL':'debug'}
    (root/f'{name}.config').write_text(''.join(f'{key}=\'{value}\'\n' for key,value in values.items()))
    (root/f'{name}.ops').write_text(f'''HARNOIS_PROJECT=harnois-ops-{name}
HARNOIS_CHECKOUT={code}
HARNOIS_COMPOSE_FILES=({code}/compose.prod.yml {code}/tests/operations/runtime.yml)
HARNOIS_ENV_FILE=/control/{name}.config
HARNOIS_LOCK_FILE=/control/operations.lock
HARNOIS_BACKUP_ID=operations-fixture
HARNOIS_TMP_DIR=/scratch
HARNOIS_STATE_DIR=/control/{name}-state
HARNOIS_RESTORE_DIR=/control/restored-files
ERASURE_LEDGER_DIR=/control/ledger
RESTIC_ENV_FILE=/control/restic.config
''')
for path in root.rglob('*'):
    if path.is_file(): os.chmod(path,0o600)
PY
cat > /root/.ssh/config <<'EOF'
Host harnois-backup-test
  HostName sftp
  User opsbackup
  IdentityFile /root/.ssh/id_ed25519
  BatchMode yes
  StrictHostKeyChecking yes
EOF
chmod 600 /root/.ssh/config
printf '{"fixture":"operations","configured":true}\n'
