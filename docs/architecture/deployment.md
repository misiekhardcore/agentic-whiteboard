# Deployment on the home server

Status: accepted
Date: 2026-12-21

## Context

v2 runs three long-running processes, `web` on `:3000`, `agent` on `:3002` and
`collab` on `:3003` (document) and `:3004` (canvas). The home server already
runs Caddy beside `cloudflared` in `~/caddy` on the external `proxy` network,
and the self-hosted Supabase stack stays its own Compose project.

The laptop builds the image. The server only loads and runs it: it never runs
git and never builds. The deployment is one Compose stack for the app.

## Decision

| Concern       | Decision                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Images        | One multi-stage Node 22 Dockerfile and image per service: `apps/web/Dockerfile` runs the Next.js `standalone` output, `apps/agent/Dockerfile` and `apps/collab/Dockerfile` run their esbuild bundles, and `packages/db/Dockerfile` runs the bundled `packages/db/dist/migrate.js`. Every image runs as a non-root user. |
| Build inputs  | No secret is an image layer or a build argument. `.dockerignore` keeps local env files, secrets, dependencies and build output out of the context. Only the public site URL is passed to the web build. |
| App Compose   | Root `compose.yml` starts `migrate` once, then `web`, `agent` and `collab`. Each service uses its own `agentic-whiteboard-<service>:${TAG}` image with `pull_policy: never`, a `mem_limit` per service, one collab replica and `stop_grace_period: 60s`. No service publishes a port. |
| Networks      | `web`, `agent` and `collab` join the external `proxy` network with aliases `web`, `agent` and `collab`. They reach the Supabase stack over the external `supabase_default` network. |
| Delivery      | `scripts/deploy.sh` builds all four images on the laptop tagged with the commit and `latest`, streams each one with `docker save | gzip | ssh ... docker load`, syncs `compose.yml`, `supabase/`, both production env files and the ops scripts to `/opt/agentic-whiteboard`, starts the Supabase stack, dumps the database to `backups/pre-<tag>.sql.gz`, starts the app stack, applies the database grants and policies, creates the private media bucket, smoke-tests the public HTTPS URL and rolls back the app services to the previous tag when startup or the smoke test fails. After a successful deploy it keeps the newest `DEPLOY_KEEP_RELEASES` commit tags per service (never `latest`) and the same count of pre-deploy dumps, then removes the local image copies. |
| Backups       | `scripts/backup.sh` runs nightly from cron and dumps the Supabase `db` service into `/opt/backups/agentic-whiteboard`, rotates to 14 dumps and mirrors the `media` bucket to `media-backup` in MinIO; `scripts/restore.sh` restores a dump into a scratch or live database. See [backup-and-restore.md](../backup-and-restore.md). |
| Env           | `scripts/production-env.ts --hostname <hostname>` creates fresh `.env.production` and `supabase/.env.production` files from the local env file: new stack keys, database password and app secrets, copied provider credentials and internal `db`, `redis` and `api-gw` addresses. Billing uses Stripe test mode: the generator refuses live Stripe keys and preserves an existing `STRIPE_WEBHOOK_SECRET`. Both files are gitignored and mounted only through `env_file`. |
| Caddy         | The existing `~/caddy` stack serves `http://<hostname>` behind the Cloudflare tunnel. The site block lives only on the server in `~/caddy/Caddyfile`, not in this repository: `handle_path` sends `/doc/*` to `collab:3003`, `/canvas/*` to `collab:3004`, `/agent/*` to `agent:3002`, and exact `/doc`, `/canvas` and `/agent` go to the same services; `/realtime/*`, `/rest/*` and `/storage/*` go unchanged to `supabase-gateway:8000`; and the rest goes to `web:3000`. The exact paths matter because the browser opens the Hocuspocus WebSocket at `wss://<hostname>/doc` with no trailing path. Caddy proxies WebSocket upgrades. |
| Canvas rooms  | Collab keeps per-room SQLite files in the named volume `canvas-data` mounted at `CANVAS_SYNC_DATA_DIR` (`/app/data/canvas`). |
| Supabase      | The Supabase stack remains its own Compose project in `supabase/docker-compose.yml`, with `supabase/docker-compose.prod.yml` adding the gateway to the external `proxy` network as `supabase-gateway`. It is the only Compose file that starts a database. The app reaches `db`, `redis` and `api-gw` over the shared `supabase_default` network; the browser reaches `https://<hostname>/realtime/v1/websocket` through Caddy and the gateway. `scripts/deploy.sh` syncs the stack, its volumes and utils, starts every service except the local mail catcher, and applies the three SQL files in `supabase/utils/`. |
| Stripe        | The production stack starts no Stripe listener. Stripe sends signed test-mode events directly over HTTPS to `https://<hostname>/api/billing/webhook`; `pnpm stripe:listen` and its `stripe listen` process are for the local stack only. |
| Help index    | The agent image ships the help CLI (`apps/agent/dist/help-cli.js`) and `docs/help`, so a release can reconcile the help index without git or a build on the server. Run `TAG=<tag> docker compose run --rm --no-deps --entrypoint node agent apps/agent/dist/help-cli.js index` in `/opt/agentic-whiteboard`; it reads `DATABASE_URL` and the `RAG_AI_*` and provider variables from the production env and skips unchanged chunks. |

The hostname is a deployment value: it appears in the server Caddyfile, the
Cloudflare tunnel public hostname, the server `.env` as `APP_HOSTNAME` and
`SUPABASE_PUBLIC_URL` in `supabase/.env`. The deploy script refuses a pair that
disagrees.

## Consequences

- A deploy needs four image streams and two config files, not a checkout on the
  server.
- The app stack and the Supabase stack start and stop independently, while the
  app services fail together when the app stack is down.
- Rolling back switches the app services to the previous image tag; migrations
  stay forward-only and are applied once before the services start.
- A deploy leaves `latest` on the server for each service, plus the newest
  release tags, so the previous releases stay available for rollback without
  keeping every historic image on disk.
- Moving canvas rooms from SQLite to Postgres is #233 and updates this record.
