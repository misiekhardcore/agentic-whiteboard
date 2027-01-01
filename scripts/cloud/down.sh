#!/usr/bin/env bash
# Stops what scripts/cloud/up.sh started, and nothing else.
#
#   scripts/cloud/down.sh            # stop every process it recorded
#   scripts/cloud/down.sh --purge    # also remove .tmp-cloud, .canvas-sync and
#                                    # the Chromium binary @sparticuz extracts
#
# Only recorded PIDs are signalled: matching processes by name would also match
# another chat's server and the agent's own shell command line.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

state=".tmp-cloud"
purge=0
[ "${1:-}" = "--purge" ] && purge=1

# Every service is started through corepack -> pnpm -> tsx -> node, so the
# recorded PID is the wrapper: signalling it alone leaves the server holding
# its port. Walk the children first, then the wrapper itself.
kill_tree() {
  local pid="$1" child
  for child in $(ps -o pid= --ppid "$pid" 2>/dev/null); do
    kill_tree "$child"
  done
  kill "$pid" 2>/dev/null || true
}

for name in web agent collab pg redis; do
  pid_file="${state}/${name}.pid"
  [ -f "$pid_file" ] || continue

  pid="$(cat "$pid_file")"
  if kill -0 "$pid" 2>/dev/null; then
    echo "[cloud] stopping ${name} (${pid})"
    kill_tree "$pid"

    for _ in $(seq 1 30); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done

    if kill -0 "$pid" 2>/dev/null; then
      echo "[cloud] ${name} did not stop; kill ${pid}" >&2
    fi
  fi

  rm -f "$pid_file"
done

if [ "$purge" = "1" ]; then
  echo "[cloud] removing state directories"
  rm -rf "$state" .canvas-sync
  rm -rf /tmp/chromium
fi

# A process that outlived its record is left alone, but say which port is taken.
# Servers take a moment to release a socket, so give them that moment first.
for port in 55433 3003 3013 3014 3210 63790; do
  for _ in $(seq 1 20); do
    (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null || break
    sleep 0.25
  done

  if (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null; then
    exec 3>&- 3<&-
    echo "[cloud] :${port} is still in use (not started by this script?)" >&2
  else
    exec 3>&- 3<&- 2>/dev/null || true
  fi
done

echo "[cloud] stopped"
