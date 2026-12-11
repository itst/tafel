#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: prune-boards.sh [--dry-run] [DATA_DIR]

Deletes shared boards from DATA_DIR whose files have not changed for MAX_AGE_DAYS days (default 7).
A board's last change is the newest modification time of its <id>.json and <id>.log files and
their .tmp versions; all of them are deleted together. Files not named after a board id are never touched.
DATA_DIR defaults to $DATA_DIR. --dry-run lists what would be deleted without deleting.
EOF
}

DRY_RUN=0
DIR="${DATA_DIR:-}"
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help) usage; exit 0 ;;
    -*) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
    *) DIR="$arg" ;;
  esac
done

MAX_AGE_DAYS="${MAX_AGE_DAYS:-7}"
[[ "$MAX_AGE_DAYS" =~ ^[0-9]+$ ]] || { echo "MAX_AGE_DAYS must be a whole number of days" >&2; exit 2; }
[ -n "$DIR" ] || { echo "No data directory given" >&2; usage >&2; exit 2; }
[ -d "$DIR" ] || { echo "Not a directory: $DIR" >&2; exit 2; }

BOARD_ID='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
NOW=$(date +%s)
CUTOFF=$((NOW - MAX_AGE_DAYS * 86400))

shopt -s nullglob
declare -A boards=()
for file in "$DIR"/*.json "$DIR"/*.json.tmp "$DIR"/*.log "$DIR"/*.log.tmp; do
  name=$(basename "$file")
  id=${name%%.*}
  [[ "$id" =~ $BOARD_ID ]] && boards[$id]=1
done

deleted=0
kept=0
for id in "${!boards[@]}"; do
  files=()
  newest=0
  for file in "$DIR/$id.json" "$DIR/$id.json.tmp" "$DIR/$id.log" "$DIR/$id.log.tmp"; do
    [ -e "$file" ] || continue
    files+=("$file")
    modified=$(stat -c %Y "$file")
    ((modified > newest)) && newest=$modified
  done
  if ((newest >= CUTOFF)); then
    kept=$((kept + 1))
    continue
  fi
  last_change=$(date -d "@$newest" '+%Y-%m-%d %H:%M')
  if [ "$DRY_RUN" = 1 ]; then
    echo "would delete $id (last change $last_change)"
  else
    rm -f -- "${files[@]}"
    echo "deleted $id (last change $last_change)"
  fi
  deleted=$((deleted + 1))
done

echo "$(date '+%Y-%m-%d %H:%M') $([ "$DRY_RUN" = 1 ] && echo "dry run: " || true)$deleted board(s) older than $MAX_AGE_DAYS days $([ "$DRY_RUN" = 1 ] && echo "to delete" || echo "deleted"), $kept kept"
