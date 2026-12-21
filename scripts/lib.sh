# shellcheck shell=bash

require_value() {
  if [[ -z "${2:-}" ]]; then
    echo "error: $1 needs a value" >&2
    echo "run ${0##*/} --help for usage" >&2
    exit 2
  fi
}

require_tool() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "error: $1 not found in PATH - install it or skip the step that needs it" >&2
    exit 1
  fi
}
