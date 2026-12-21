#!/usr/bin/env bash
set -Eeuo pipefail

# Restore a backup.sh dump (full schema + data, plain or gzipped) into a
# PostgreSQL database on the Supabase compose db service. The load runs as one
# transaction: on any error or Ctrl-C the target is left unchanged.
#
# Usage: restore.sh <dump.sql[.gz]> --docker-compose [options]
#   --docker-compose   restore through the Supabase compose db service
#   --database NAME    target database (default: agentic_whiteboard_v2)
#   --create           create the target database when it does not exist
#   --force            drop and recreate the target database before loading
#   --dry-run          print what would run, without touching the database
#   -h, --help         print this usage and exit
#
# Environment:
#   SUPABASE_DIR       directory holding the Supabase compose files
#                      (default: supabase)
#   POSTGRES_USER      role inside the compose Postgres (default: supabase_admin)
#   COMPOSE_FILE       override the base compose path
#
# Exit codes: 2 usage errors, 1 operational failures, 128+sig when interrupted.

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

DUMP_FILE=''
DOCKER_COMPOSE=0
DB_NAME=''
CREATE_DB=0
FORCE=0
DRY_RUN=0
SUPABASE_DIR="${SUPABASE_DIR:-supabase}"
COMPOSE_FILE="${COMPOSE_FILE:-$SUPABASE_DIR/docker-compose.yml}"
PROD_COMPOSE_FILE="${PROD_COMPOSE_FILE:-$SUPABASE_DIR/docker-compose.prod.yml}"
DB_SERVICE="${DB_SERVICE:-db}"
PGUSER="${POSTGRES_USER:-supabase_admin}"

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
    echo 'run restore.sh --help for usage' >&2
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
  --docker-compose)
    DOCKER_COMPOSE=1
    shift
    ;;
  --database)
    require_value --database "${2:-}"
    DB_NAME="$2"
    shift 2
    ;;
  --create)
    CREATE_DB=1
    shift
    ;;
  --force)
    FORCE=1
    shift
    ;;
  --dry-run)
    DRY_RUN=1
    shift
    ;;
  -h | --help)
    usage
    exit 0
    ;;
  -*)
    echo "error: unknown argument: $1" >&2
    echo 'run restore.sh --help for usage' >&2
    exit 2
    ;;
  *)
    if [[ -n "$DUMP_FILE" ]]; then
      echo "error: unexpected extra argument: $1" >&2
      echo 'run restore.sh --help for usage' >&2
      exit 2
    fi
    DUMP_FILE="$1"
    shift
    ;;
  esac
done

if [[ -z "$DUMP_FILE" ]]; then
  echo 'error: pass the dump file' >&2
  echo 'run restore.sh --help for usage' >&2
  exit 2
fi
if [[ "$DOCKER_COMPOSE" -ne 1 ]]; then
  echo 'error: restore runs against the Supabase compose stack - pass --docker-compose' >&2
  exit 2
fi
if [[ "$CREATE_DB" -eq 1 && "$FORCE" -eq 1 ]]; then
  echo 'error: --create and --force are mutually exclusive' >&2
  exit 2
fi

DB_NAME="${DB_NAME:-agentic_whiteboard_v2}"

compose() {
  export TAG="${TAG:-backup}"
  docker compose -f "$COMPOSE_FILE" -f "$PROD_COMPOSE_FILE" "$@"
}

TARGET_DISPLAY="database '$DB_NAME' on the Supabase compose db service"

read_dump() {
  if [[ "$DUMP_FILE" == *.gz ]]; then
    gzip -dc <"$DUMP_FILE"
  else
    cat <"$DUMP_FILE"
  fi
}

if [[ "$DRY_RUN" -ne 1 ]]; then
  [[ "$DUMP_FILE" == *.gz ]] && require_tool gzip
  require_tool docker
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  if [[ "$DUMP_FILE" == *.gz ]]; then
    reader="gzip -dc < $DUMP_FILE"
  else
    reader="cat < $DUMP_FILE"
  fi
  if [[ "$FORCE" -eq 1 ]]; then
    echo "dry-run: docker compose -f $COMPOSE_FILE -f $PROD_COMPOSE_FILE exec -T $DB_SERVICE dropdb -U $PGUSER --force $DB_NAME && createdb -U $PGUSER $DB_NAME   # drops the target database"
  elif [[ "$CREATE_DB" -eq 1 ]]; then
    echo "dry-run: docker compose -f $COMPOSE_FILE -f $PROD_COMPOSE_FILE exec -T $DB_SERVICE createdb -U $PGUSER $DB_NAME   # only when the database is missing"
  fi
  printf "dry-run: %s | sed '/^SET transaction_timeout/d' | docker compose -f %s -f %s exec -T %s psql -U %s -d %s -X --single-transaction -v ON_ERROR_STOP=1 -q > /dev/null\n" \
    "$reader" "$COMPOSE_FILE" "$PROD_COMPOSE_FILE" "$DB_SERVICE" "$PGUSER" "$DB_NAME"
  echo 'restore: dry-run complete - nothing was executed'
  exit 0
fi

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "error: dump file not found: $DUMP_FILE" >&2
  exit 1
fi
if [[ ! -r "$DUMP_FILE" ]]; then
  echo "error: dump file not readable: $DUMP_FILE" >&2
  exit 1
fi
if [[ "$DUMP_FILE" == *.gz ]] && ! gzip -t "$DUMP_FILE" 2>/dev/null; then
  echo "error: $DUMP_FILE is not a valid gzip archive" >&2
  exit 1
fi

read -r TABLES ROWS CREATES < <(read_dump | awk '
  /^COPY /        { t++; in_copy = 1; next }
  /^\.$/          { in_copy = 0; next }
  in_copy         { r++; next }
  /^CREATE TABLE / { c++ }
  END             { print t + 0, r + 0, c + 0 }
')
if [[ "$TABLES" -eq 0 && "$CREATES" -eq 0 ]]; then
  echo "error: $DUMP_FILE contains no tables - the dump is empty or not a pg_dump output" >&2
  exit 1
fi

if [[ ! "$DB_NAME" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "error: database name must match [A-Za-z0-9_]+ (got '$DB_NAME')" >&2
  exit 2
fi

exists="$(compose exec -T "$DB_SERVICE" psql -U "$PGUSER" -d postgres -X -tAc \
  "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'")" || {
  echo 'error: could not reach the Supabase compose db service' >&2
  exit 1
}

if [[ "$FORCE" -eq 1 ]]; then
  if [[ "$exists" == '1' ]]; then
    compose exec -T "$DB_SERVICE" dropdb -U "$PGUSER" --force "$DB_NAME"
    echo "restore: dropped database $DB_NAME"
  fi
  compose exec -T "$DB_SERVICE" createdb -U "$PGUSER" "$DB_NAME"
  echo "restore: created database $DB_NAME"
elif [[ "$exists" != '1' ]]; then
  if [[ "$CREATE_DB" -ne 1 ]]; then
    echo "error: target database '$DB_NAME' does not exist - pass --create, or create it first" >&2
    exit 1
  fi
  compose exec -T "$DB_SERVICE" createdb -U "$PGUSER" "$DB_NAME"
  echo "restore: created database $DB_NAME"
fi

table_count="$(compose exec -T "$DB_SERVICE" psql -U "$PGUSER" -d "$DB_NAME" -X -tAc \
  "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")"

if ((table_count > 0)); then
  echo "error: target $TARGET_DISPLAY already contains $table_count table(s)" >&2
  echo '  pass --force to drop and recreate the database, or restore into an empty database' >&2
  exit 1
fi

interrupted() {
  local sig="$1" code
  case "$sig" in
  INT) code=130 ;;
  TERM) code=143 ;;
  HUP) code=129 ;;
  QUIT) code=131 ;;
  *) code=130 ;;
  esac
  echo "restore: interrupted (SIG$sig) - the load runs in a single transaction, so $TARGET_DISPLAY was left unchanged" >&2
  exit "$code"
}
trap 'interrupted INT' INT
trap 'interrupted TERM' TERM
trap 'interrupted HUP' HUP
trap 'interrupted QUIT' QUIT

run_psql() {
  compose exec -T "$DB_SERVICE" psql -U "$PGUSER" -d "$DB_NAME" -X --single-transaction \
    -v ON_ERROR_STOP=1 -q
}

echo "restore: loading $DUMP_FILE into $TARGET_DISPLAY ($TABLES table(s), $ROWS row(s)) ..."
if ! read_dump | sed '/^SET transaction_timeout/d' | run_psql >/dev/null; then
  echo "error: restore failed - the load was rolled back" >&2
  exit 1
fi
trap - INT TERM HUP QUIT

echo "restore: done - loaded $TABLES table(s), $ROWS row(s) into $TARGET_DISPLAY from $DUMP_FILE"
