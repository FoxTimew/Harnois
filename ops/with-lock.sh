#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/common.sh"
load_config "${1:?Configuration required}"
shift
[[ $# -gt 0 ]] || fail COMMAND_REQUIRED
exec "$@"
