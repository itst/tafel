#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/package-release.sh <version> <output-dir>

Packages a built dist/ (run `npm run build` first) into the two release downloads:

  tafel.html                       the single-file app to open from disk
  tafel-server-<version>.tar.gz    dist/ in a folder named tafel/: page, relay, prune script, licenses
  SHA256SUMS                       checksums of both
EOF
}

case "${1:-}" in -h | --help) usage; exit 0 ;; esac
if [ $# -ne 2 ]; then usage >&2; exit 2; fi
version="$1"
out="$2"

cd "$(dirname "$0")/.."
for file in index.html server.js prune-boards.sh THIRD-PARTY-LICENSES.txt; do
  [ -f "dist/$file" ] || { echo "dist/$file is missing; run npm run build first" >&2; exit 1; }
done

mkdir -p "$out"
out="$(cd "$out" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

cp dist/index.html "$out/tafel.html"

cp -R dist "$stage/tafel"
cp LICENSE "$stage/tafel/LICENSE"
tar -czf "$out/tafel-server-$version.tar.gz" -C "$stage" tafel

(cd "$out" && shasum -a 256 tafel.html "tafel-server-$version.tar.gz" > SHA256SUMS)
ls -l "$out"
