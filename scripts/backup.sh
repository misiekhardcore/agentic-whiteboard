#!/usr/bin/env bash
set -Eeuo pipefail

# Nightly backup for agentic-whiteboard - run from cron on the server.
#
#   1. Full Postgres dump from the Supabase compose db service, gzipped into
#      <backup-dir>/<stamp>.sql.gz.
#   2. Local rotation: keep only the newest --keep dumps.
#   3. MinIO media mirror: copy the media bucket to a second bucket in the same
#      MinIO instance so deleted or overwritten objects stay recoverable.
#   4. Optional off-site copy with rsync when BACKUP_OFFSITE_DIR is set.
#
# Usage: backup.sh --docker-compose [options]
#   --backup-dir DIR   dump directory (default: /opt/backups/agentic-whiteboard)
#   --keep N           number of dumps to retain (default: 14)
#   --stamp STAMP      filename stamp instead of date -u +%Y%m%d-%H%M%S
#   --dry-run          print every command without executing it
#   --skip-media       skip the MinIO media mirror step
#   --skip-offsite     skip the off-site rsync step
#   --docker-compose   dump via docker compose exec db pg_dump and mirror media
#                      through the minio container
#   -h, --help         print this usage and exit
#
# Environment:
#   BACKUP_DIR          dump directory (same as --backup-dir)
#   BACKUP_KEEP         retention count (same as --keep)
#   BACKUP_OFFSITE_DIR  rsync destination for the dump directory
#   SUPABASE_DIR        directory holding the Supabase compose files
#                       (default: supabase)
#   MEDIA_BUCKET        live media bucket (default: media)
#   MC_MIRROR_DST       mc destination for the mirror
#                       (default: backup-src/<MEDIA_BUCKET>-backup)

if [[ -n "${BASH_SOURCE[0]:-}" ]]; then
  lib_dir="${BASH_SOURCE[0]%/*}"
  [[ "$lib_dir" == "${BASH_SOURCE[0]}" ]] && lib_dir='.'
  if [[ -r "$lib_dir/lib.sh" ]]; then
    # shellcheck disable=SC1090,SC1091
    source "$lib_dir/lib.sh"
  fi
fi

for helper in require_tool require_value; do
  if ! declare -F "$helper" >/dev/null; then
    echo "error: scripts/lib.sh is missing next to ${0##*/} - install it alongside" >&2
    exit 1
  fi
done

DEFAULT_BACKUP_DIR='/opt/backups/agentic-whiteboard'
DEFAULT_KEEP=14

BACKUP_DIR="${BACKUP_DIR:-$DEFAULT_BACKUP_DIR}"
KEEP="${BACKUP_KEEP:-$DEFAULT_KEEP}"
STAMP=''
DRY_RUN=0
SKIP_MEDIA=0
SKIP_OFFSITE=0
DOCKER_COMPOSE=0
SUPABASE_DIR="${SUPABASE_DIR:-supabase}"
DB_SERVICE="${DB_SERVICE:-db}"
MEDIA_SERVICE="${MEDIA_SERVICE:-minio}"
MC_ENDPOINT="${MC_ENDPOINT:-http://127.0.0.1:9000}"
MEDIA_BUCKET="${MEDIA_BUCKET:-media}"
MC_MIRROR_DST="${MC_MIRROR_DST:-}"

usage() {
  local text=''
  if [[ -n "${BASH_SOURCE[0]:-}" && -r "${BASH_SOURCE[0]}" ]]; then
    text="$(awk 'NR == 1 { next }
                 !/^#/ { if (seen) exit; next }
                 { print substr($0, 3); seen = 1 }' "${BASH_SOURCE[0]}")"
  fi
  if [[ -n "$text" ]]; then
    printf '%s\n' "$text"
  else
    echo 'run backup.sh --help for usage' >&2
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
  --backup-dir)
    require_value --backup-dir "${2:-}"
    BACKUP_DIR="$2"
    shift 2
    ;;
  --keep)
    require_value --keep "${2:-}"
    KEEP="$2"
    shift 2
    ;;
  --stamp)
    require_value --stamp "${2:-}"
    STAMP="$2"
    shift 2
    ;;
  --dry-run)
    DRY_RUN=1
    shift
    ;;
  --skip-media)
    SKIP_MEDIA=1
    shift
    ;;
  --skip-offsite)
    SKIP_OFFSITE=1
    shift
    ;;
  --docker-compose)
    DOCKER_COMPOSE=1
    shift
    ;;
  -h | --help)
    usage
    exit 0
    ;;
  *)
    echo "error: unknown argument: $1" >&2
    echo 'run backup.sh --help for usage' >&2
    exit 2
    ;;
  esac
done

if [[ "$DOCKER_COMPOSE" -ne 1 ]]; then
  echo 'error: agentic-whiteboard backups run against the Supabase compose stack - pass --docker-compose' >&2
  exit 2
fi

if [[ ! "$KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "error: --keep must be a positive integer (got '$KEEP')" >&2
  exit 2
fi
if ((${#KEEP} > 18)); then
  echo 'error: --keep is too large (max 18 digits)' >&2
  exit 2
fi

if [[ -n "$STAMP" && ! "$STAMP" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "error: --stamp must match [A-Za-z0-9._-]+ (got '$STAMP')" >&2
  exit 2
fi

if [[ -z "$MC_MIRROR_DST" ]]; then
  MC_MIRROR_DST="backup-src/${MEDIA_BUCKET}-backup"
fi

COMPOSE_FILE="$SUPABASE_DIR/docker-compose.yml"
PROD_COMPOSE_FILE="$SUPABASE_DIR/docker-compose.prod.yml"

compose() {
  export TAG="${TAG:-backup}"
  docker compose -f "$COMPOSE_FILE" -f "$PROD_COMPOSE_FILE" "$@"
}

STAMP="${STAMP:-$(date -u +%Y%m%d-%H%M%S)}"
DUMP_FILE="$BACKUP_DIR/$STAMP.sql.gz"
PARTIAL_FILE="$DUMP_FILE.partial"

# shellcheck disable=SC2016
MEDIA_SCRIPT='set -eu
dst="$1"
bucket="$2"
endpoint="$3"
export MC_CONFIG_DIR="${MC_CONFIG_DIR:-/tmp/.mc}"
mc alias set backup-src "$endpoint" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
case "$dst" in
  backup-src/*) mc mb --ignore-existing "$dst" >/dev/null ;;
esac
mc mirror --overwrite --remove "backup-src/$bucket" "$dst" >/dev/null
echo "backup: media $(mc du "$dst" | tail -1)"'

cleanup_partial() { rm -f "$PARTIAL_FILE"; }
trap cleanup_partial EXIT
trap 'cleanup_partial; exit 130' INT
trap 'cleanup_partial; exit 143' TERM
trap 'cleanup_partial; exit 129' HUP
trap 'cleanup_partial; exit 131' QUIT

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "dry-run: mkdir -p $BACKUP_DIR"
else
  mkdir -p "$BACKUP_DIR"
fi

DUMP_DISPLAY="docker compose -f $COMPOSE_FILE -f $PROD_COMPOSE_FILE exec -T $DB_SERVICE sh -c 'pg_dump -U postgres -d \"\$POSTGRES_DB\" --no-owner --no-acl'"
run_dump() {
  # shellcheck disable=SC2016
  compose exec -T "$DB_SERVICE" sh -c 'pg_dump -U postgres -d "$POSTGRES_DB" --no-owner --no-acl' </dev/null
}

if [[ "$DRY_RUN" -ne 1 ]]; then
  require_tool docker
  require_tool gzip
  if [[ "$SKIP_OFFSITE" -ne 1 && -n "${BACKUP_OFFSITE_DIR:-}" ]]; then
    require_tool rsync
  fi
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  printf 'dry-run: %s | gzip -9 > %s\n' "$DUMP_DISPLAY" "$DUMP_FILE"
elif ! run_dump | gzip -9 >"$PARTIAL_FILE"; then
  echo "error: dump failed - removed partial $PARTIAL_FILE" >&2
  exit 1
fi

if [[ "$DRY_RUN" -ne 1 ]]; then
  if ! gzip -t "$PARTIAL_FILE" 2>/dev/null || [[ ! -s "$PARTIAL_FILE" ]]; then
    echo "error: $PARTIAL_FILE is empty or not a valid gzip archive" >&2
    exit 1
  fi
  mv "$PARTIAL_FILE" "$DUMP_FILE"
  trap - EXIT INT TERM HUP QUIT
  echo "backup: wrote $DUMP_FILE ($(du -h "$DUMP_FILE" | cut -f1))"
fi

if [[ -d "$BACKUP_DIR" ]]; then
  mapfile -t dumps < <(find "$BACKUP_DIR" -maxdepth 1 -name '*.sql.gz' -type f | sort)
  total=${#dumps[@]}
  if [[ "$DRY_RUN" -eq 1 && ! -e "$DUMP_FILE" ]]; then
    total=$((total + 1))
  fi
  excess=$((total - KEEP))
  if ((excess > 0)); then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      printf 'dry-run: rotate - remove %d dump(s), keep newest %d:\n' "$excess" "$KEEP"
      for ((i = 0; i < excess; i++)); do
        printf 'dry-run:   rm %s\n' "${dumps[i]}"
      done
    else
      rm -f "${dumps[@]:0:excess}"
      echo "backup: rotated - removed $excess old dump(s), kept $KEEP"
    fi
  fi
fi

if [[ "$SKIP_MEDIA" -eq 1 ]]; then
  echo 'backup: --skip-media - skipping the MinIO mirror'
elif [[ "$DRY_RUN" -eq 1 ]]; then
  printf 'dry-run: docker compose -f %s -f %s exec -T %s sh -c "mc mirror --overwrite --remove backup-src/%s %s"\n' \
    "$COMPOSE_FILE" "$PROD_COMPOSE_FILE" "$MEDIA_SERVICE" "$MEDIA_BUCKET" "$MC_MIRROR_DST"
else
  if ! compose exec -T "$MEDIA_SERVICE" sh -c "$MEDIA_SCRIPT" backup "$MC_MIRROR_DST" "$MEDIA_BUCKET" "$MC_ENDPOINT" </dev/null; then
    echo 'error: media mirror failed - the database dump is complete, but the media copy is stale' >&2
    exit 1
  fi
  echo "backup: mirrored media to $MC_MIRROR_DST"
fi

if [[ "$SKIP_OFFSITE" -eq 1 ]]; then
  echo 'backup: --skip-offsite - skipping the off-site copy'
elif [[ -z "${BACKUP_OFFSITE_DIR:-}" ]]; then
  echo 'backup: BACKUP_OFFSITE_DIR unset - skipping off-site copy (set it to mirror dumps off this server)'
else
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf 'dry-run: rsync -a --delete %s/ %s/\n' "$BACKUP_DIR" "$BACKUP_OFFSITE_DIR"
  else
    if ! rsync -a --delete "$BACKUP_DIR/" "$BACKUP_OFFSITE_DIR/"; then
      echo "error: off-site copy to $BACKUP_OFFSITE_DIR failed" >&2
      exit 1
    fi
    echo "backup: copied dumps to $BACKUP_OFFSITE_DIR"
  fi
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo 'backup: dry-run complete - nothing was executed'
else
  kept="$(find "$BACKUP_DIR" -maxdepth 1 -name '*.sql.gz' -type f | wc -l)"
  echo "backup: done - $kept dump(s) kept in $BACKUP_DIR"
fi
