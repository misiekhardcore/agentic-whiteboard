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
| Delivery      | `scripts/deploy.sh` builds all four images on the laptop, streams each one with `docker save | gzip | ssh ... docker load`, syncs `compose.yml` and the production env file to `/opt/agentic-whiteboard`, starts the stack, smoke-tests the public HTTPS URL and rolls back the app services to the previous tag when startup or the smoke test fails. |
| Caddy         | The existing `~/caddy` stack serves `http://<hostname>` behind the Cloudflare tunnel. The site block lives only on the server in `~/caddy/Caddyfile`, not in this repository: `handle_path` sends `/doc/*` to `collab:3003`, `/canvas/*` to `collab:3004`, `/agent/*` to `agent:3002`, and the rest to `web:3000`. Caddy proxies WebSocket upgrades. |
| Canvas rooms  | Collab keeps per-room SQLite files in the named volume `canvas-data` mounted at `CANVAS_SYNC_DATA_DIR` (`/app/data/canvas`). |
| Supabase      | The Supabase stack remains in `supabase/docker-compose.yml` and is the only Compose file that starts a database. `DATABASE_URL`, `SUPABASE_URL` and the media URL name its services over the shared Docker network. |

The hostname is a deployment value: it appears in the server Caddyfile, the
Cloudflare tunnel public hostname and the server `.env` as `APP_HOSTNAME`, which
Compose and the deploy script read.

## Consequences

- A deploy needs four image streams and two config files, not a checkout on the
  server.
- The app stack and the Supabase stack start and stop independently, while the
  app services fail together when the app stack is down.
- Rolling back switches the app services to the previous image tag; migrations
  stay forward-only and are applied once before the services start.
- Moving canvas rooms from SQLite to Postgres is #233 and updates this record.
