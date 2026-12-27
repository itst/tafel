#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/check.sh [--if-needed]

Runs the linter, the typecheck, all tests and the browser tests in Chromium (needs
`npx playwright install chromium` once). When they pass, remembers the git tree of the
working directory (tracked and untracked files, .gitignore respected), so the
same files are never checked twice: committing or merging them keeps the tree.
Ends with the known bugs whose tests are parked (docs/testing.md).

  --if-needed   skip the checks when this exact tree already passed
EOF
}

case "${1:-}" in
  -h | --help) usage; exit 0 ;;
  "" | --if-needed) ;;
  *) usage >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
STAMP="$(git rev-parse --git-path tafel-checked-tree)"

working_tree() {
  local index
  index="$(mktemp)"
  cp "$(git rev-parse --git-path index)" "$index"
  GIT_INDEX_FILE="$index" git add -A
  GIT_INDEX_FILE="$index" git write-tree
  rm -f "$index"
}

list_known_bugs() {
  local found
  found="$(grep -rhoE --include='*.ts' '\.fails?\("\[card: [^]]+\]' src test e2e | sed -E 's/.*\[card: (.*)\]/    - \1/' | sort -u || true)"
  if [ -n "$found" ]; then printf '  Known bugs, not fixed yet (cards in the backlog):\n%s\n' "$found"; fi
}

TREE="$(working_tree)"
if [ "${1:-}" = "--if-needed" ] && [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$TREE" ]; then
  echo "  lint, types, tests and browser tests already passed for these exact files, skipping"
  list_known_bugs
  exit 0
fi

rm -f "$STAMP"
npm run lint --silent -- --quiet
npm run typecheck --silent
npm test --silent
E2E_BROWSER=chromium npm run test:e2e --silent
echo "$TREE" > "$STAMP"
list_known_bugs
