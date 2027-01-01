#!/usr/bin/env bash
# Boots the v2 app in a Freebuff Cloud sandbox, where Docker is unavailable.
#
#   scripts/cloud/up.sh                       # install if needed, migrate, seed, start
#   SKIP_INSTALL=1 scripts/cloud/up.sh        # reuse an existing install
#   CLOUD_WEB_PORT=3010 scripts/cloud/up.sh   # move the app (and nothing else)
#   PREVIEW_ORIGIN=abc-3003.agent37.app scripts/cloud/up.sh   # allow a Cloud preview
#
# Starts PostgreSQL (embedded, :55433), the document + canvas service (:3013 and
# :3014), the agent (:3210) and the web app (:3003), each in the background with
# its output in .tmp-cloud/logs and its PID in .tmp-cloud/<name>.pid. Stop it
# with `scripts/cloud/down.sh`.
#
# Exported values win over the repository's `.env` files (every process layers
# `.env`, `.env.<NODE_ENV>`, `.env.local` under the exported environment), so the
# machine's own secrets - above all the agent model - are read, never written.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

state=".tmp-cloud"
logs="$state/logs"
mkdir -p "$logs"

db_port="${CLOUD_DB_PORT:-55433}"
db_name="${CLOUD_DB_NAME:-agentic_whiteboard_v2}"
# CLOUD_* rather than the app's own names: the sandbox already exports
# DOC_PORT and DOC_SERVICE_*, and inheriting them put the document service and
# the web app on the same port. These ports are the script's to choose, and the
# values below always override whatever the shell already carries.
web_port="${CLOUD_WEB_PORT:-3003}"
doc_port="${CLOUD_DOC_PORT:-3013}"
canvas_port="${CLOUD_CANVAS_PORT:-3014}"
agent_port="${CLOUD_AGENT_PORT:-3210}"

database_url="postgresql://postgres:postgres@127.0.0.1:${db_port}/${db_name}"

if [ ! -d apps/web/node_modules ] || [ ! -d apps/agent/node_modules ]; then
  if [ "${SKIP_INSTALL:-0}" = "1" ]; then
    echo "[cloud] workspace dependencies are missing and SKIP_INSTALL=1; run pnpm install" >&2
    exit 1
  fi

  echo "[cloud] installing workspace dependencies (this takes a few minutes)"
  corepack pnpm install --frozen-lockfile
fi

# The database, the app values and the dummy stack values. `BETTER_AUTH_SECRET`
# and the Realtime signing key are generated per run when the shell has none:
# nothing is written to disk, so no secret lands in a file.
if [ -z "${BETTER_AUTH_SECRET:-}" ]; then
  BETTER_AUTH_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64"))')"
fi

if [ -z "${SUPABASE_JWT_PRIVATE_KEY:-}" ]; then
  SUPABASE_JWT_PRIVATE_KEY="$(
    node -e '
      const { generateKeyPairSync } = require("node:crypto");
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      process.stdout.write(JSON.stringify(privateKey.export({ format: "jwk" })));
    '
  )"
fi

# Auth, storage and Realtime need the self-hosted stack that compose would
# start. Pointing them at a closed port keeps the app bootable and makes the
# features they carry fail loudly instead of silently pretending to work.
supabase_url="${SUPABASE_URL:-http://127.0.0.1:54321}"

export DATABASE_URL="$database_url"
export BETTER_AUTH_SECRET
export SUPABASE_URL="$supabase_url"
export SUPABASE_SECRET_KEY="${SUPABASE_SECRET_KEY:-sb_secret_cloud_sandbox}"
export SUPABASE_JWT_PRIVATE_KEY
export NEXT_PUBLIC_SUPABASE_URL="${NEXT_PUBLIC_SUPABASE_URL:-$supabase_url}"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-sb_publishable_cloud_sandbox}"
export MEDIA_BUCKET="${MEDIA_BUCKET:-media}"

export DOC_PORT="$doc_port"
export DOC_SERVICE_SECRET="${DOC_SERVICE_SECRET:-development-only-document-secret}"
export DOC_SERVICE_URL="ws://127.0.0.1:${doc_port}"
export DOC_SERVICE_INTERNAL_URL="http://127.0.0.1:${doc_port}"

export CANVAS_PORT="$canvas_port"
export CANVAS_SERVICE_SECRET="${CANVAS_SERVICE_SECRET:-development-only-canvas-secret}"
export CANVAS_SERVICE_URL="ws://127.0.0.1:${canvas_port}"
export CANVAS_SERVICE_INTERNAL_URL="http://127.0.0.1:${canvas_port}"

export AGENT_PORT="$agent_port"
export AGENT_URL="http://127.0.0.1:${agent_port}"
export AGENT_SERVICE_SECRET="${AGENT_SERVICE_SECRET:-development-only-agent-secret}"

export REDIS_URL="${REDIS_URL:-redis://localhost:63790}"
export OPENROUTER_BASE_URL="${OPENROUTER_BASE_URL:-https://openrouter.ai/api/v1}"

# The browser's origin. Next 16 blocks dev resources for origins it has not been
# told about, so a Cloud preview hostname goes in ALLOWED_DEV_ORIGINS; `localhost`
# is the origin an in-sandbox Chromium should use (127.0.0.1 is a different one).
export WEB_URL="${WEB_URL:-http://localhost:${web_port}}"
if [ -n "${PREVIEW_ORIGIN:-}" ]; then
  export ALLOWED_DEV_ORIGINS="${ALLOWED_DEV_ORIGINS:-$PREVIEW_ORIGIN}"
fi

wait_for_port() {
  local port="$1" name="$2" attempt
  for attempt in $(seq 1 120); do
    if (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null; then
      exec 3>&- 3<&-
      echo "[cloud] ${name} is listening on :${port}"
      return 0
    fi
    sleep 1
  done

  echo "[cloud] ${name} never listened on :${port}; see ${logs}/${name}.log" >&2
  return 1
}

start() {
  local name="$1"
  shift

  nohup "$@" >"${logs}/${name}.log" 2>&1 &
  echo $! >"${state}/${name}.pid"
}

running() {
  local pid_file="${state}/${1}.pid"
  [ -f "$pid_file" ] && kill -0 "$(cat "$pid_file")" 2>/dev/null
}

echo "[cloud] starting PostgreSQL on :${db_port}"
if running pg; then
  echo "[cloud] database already running"
else
  start pg node scripts/cloud/db.mjs
fi
wait_for_port "$db_port" db

# Redis backs the web app's rate limiting and caching. The binary is vendored
# under .tmp-redis (no Docker in the sandbox); start it on :63790 if needed.
redis_port="63790"
if (exec 3<>"/dev/tcp/127.0.0.1/${redis_port}") 2>/dev/null; then
  exec 3>&- 3<&-
  echo "[cloud] redis already listening on :${redis_port}"
else
  if [ -x "${root}/.tmp-redis/usr/bin/redis-server" ]; then
    echo "[cloud] starting Redis on :${redis_port}"
    start redis env LD_LIBRARY_PATH="${root}/.tmp-redis/usr/lib/x86_64-linux-gnu" "${root}/.tmp-redis/usr/bin/redis-server" --port "${redis_port}" --save "" --appendonly no
    wait_for_port "${redis_port}" redis
  else
    echo "[cloud] redis binary missing (.tmp-redis); the web app may fail without REDIS_URL" >&2
  fi
fi

echo "[cloud] migrating and seeding ${db_name}"
corepack pnpm --filter @v2/db migrate
corepack pnpm --filter @v2/db seed

# The BetterAuth signing key changes every run (BETTER_AUTH_SECRET is generated
# per run), so a stale jwks row makes the web app fail to decrypt the private
# key. Drop it so BetterAuth regenerates one for this run.
node -e "const fs=require('fs');const path=require('path');let pg;try{pg=require('pg');}catch{const dir=fs.readdirSync('${root}/node_modules/.pnpm').find(d=>d.startsWith('pg@'));pg=require(path.join('${root}/node_modules/.pnpm',dir,'node_modules/pg'));}const{Client}=pg;const c=new Client({host:'127.0.0.1',port:${db_port},user:'postgres',password:'postgres',database:'${db_name}'});c.connect().then(async()=>{try{await c.query('delete from jwks');}catch{}await c.end();}).catch(()=>process.exit(0));" 2>/dev/null || true

echo "[cloud] starting the document and canvas service on :${doc_port} and :${canvas_port}"
if running collab; then
  echo "[cloud] document service already running"
else
  start collab corepack pnpm --filter @v2/collab exec tsx src/index.ts
fi
wait_for_port "$doc_port" collab
wait_for_port "$canvas_port" canvas

echo "[cloud] starting the agent on :${agent_port}"
if running agent; then
  echo "[cloud] agent already running"
else
  start agent corepack pnpm --filter @v2/agent exec tsx src/index.ts
fi
wait_for_port "$agent_port" agent

echo "[cloud] starting the web app on :${web_port}"
if running web; then
  echo "[cloud] web app already running"
else
  start web corepack pnpm --filter @v2/web exec next dev --hostname 0.0.0.0 --port "$web_port"
fi

for _ in $(seq 1 180); do
  code="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://localhost:${web_port}/" || true)"
  if [ -n "$code" ] && [ "$code" != "000" ]; then
    echo "[cloud] web app answered ${code}"
    break
  fi
  sleep 1
done

cat <<SUMMARY

  web            ${WEB_URL}          (dev server on 0.0.0.0:${web_port})
  document room  ws://127.0.0.1:${doc_port}
  canvas room    ws://127.0.0.1:${canvas_port}
  agent          http://127.0.0.1:${agent_port}/health
  database       ${database_url}

  demo workspaces: ws_demo, ws_demo_archived (seeded)
  logs:            ${logs}/*.log    stop: scripts/cloud/down.sh
SUMMARY

if [ -n "${PREVIEW_ORIGIN:-}" ]; then
  echo "  cloud preview:   ${PREVIEW_ORIGIN}"
  echo
fi
