#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
case "$(uname -m)" in
  x86_64) arch=amd64; checksum=0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7 ;;
  aarch64) arch=arm64; checksum=1188daded239bccb5952a01d2ad33e77a0d3dc34f9d9fc1e7fdda618d44938ef ;;
  *) echo 'Unsupported architecture' >&2; exit 1 ;;
esac
destination=${1:-/usr/local/bin/restic}
temporary=$(mktemp -d)
trap 'rm -rf -- "$temporary"' EXIT
curl --fail --location --silent --show-error --proto '=https' --tlsv1.2 --output "$temporary/restic.bz2" "https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_$arch.bz2"
printf '%s  %s\n' "$checksum" "$temporary/restic.bz2" | sha256sum --check --strict
bzip2 --decompress --stdout "$temporary/restic.bz2" >"$temporary/restic"
chmod 755 "$temporary/restic"
"$temporary/restic" version
install -m 0755 "$temporary/restic" "$destination"
