#!/usr/bin/env bash
# Root-only repository administration with the same configuration and operation lock.
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Configuration required}"
shift
restic_config
exec "$RESTIC_BIN" "$@"
