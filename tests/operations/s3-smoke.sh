#!/usr/bin/env bash
# Independent disposable S3 backend, never an application bucket.
set -Eeuo pipefail
umask 077
export RESTIC_PASSWORD_FILE=/control/secrets/restic-password
export RESTIC_CACHE_DIR=/control/s3-cache
export AWS_ACCESS_KEY_ID=backup-app AWS_SECRET_ACCESS_KEY=backup-app-fixture-only AWS_DEFAULT_REGION=us-east-1
repository=s3:http://store:8333/harnois-backups/restic
install -d -m 700 /control/s3-source /control/s3-restored
printf 'Synthetic off-server S3 backup proof\n' > /control/s3-source/proof.txt
restic -r "$repository" init > /control/s3-init.log
restic -r "$repository" backup --json /control/s3-source > /control/s3-backup.jsonl
restic -r "$repository" check --read-data > /control/s3-check.log
restic -r "$repository" restore --verify --target /control/s3-restored latest > /control/s3-restore.log
cmp /control/s3-source/proof.txt /control/s3-restored/control/s3-source/proof.txt
printf '{"backend":"S3","backup":true,"integrityReadAll":true,"restoreVerified":true}\n'
