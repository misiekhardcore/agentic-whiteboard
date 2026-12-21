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
| Image         | One multi-stage Node 22 image in `Dockerfile`, run as a non-root user. Web runs the Next.js `standalone` output; agent and collab run their esbuild bundles; migrations run the bundled `packages/db/dist/migrate.js`. |
| Build inputs  | No secret is an image layer or a build argument. `.dockerignore` keeps local env files, secrets, dependencies and build output out of the context. Only the public site URL is passed to the build. |
| App Compose   | Root `compose.yml` starts `migrate` once, then `web`, `agent` and `collab`. It uses `agentic-whiteboard:${TAG}` with `pull_policy: never`, a `mem_limit` per service, one collab replica and `stop_grace_period: 60s`. No service publishes a port. |
| Networks      | `web`, `agent` and `collab` join the external `proxy` network with aliases `web`, `agent` and `collab`. They reach the Supabase stack over the external `supabase_default` network. |
| Delivery      | `scripts/deploy.sh` builds the image on the laptop, streams it with `docker save | gzip | ssh ... docker load`, syncs `compose.yml` and the production env file to `/opt/agentic-whiteboard`, starts the stack, smoke-tests the public HTTPS URL and rolls back to the previous image when startup or the smoke test fails. |
| Caddy         | The existing `~/caddy` stack serves `http://<hostname>` behind the Cloudflare tunnel. `deploy/Caddyfile` is the site block: `handle_path` sends `/doc/*` to `collab:3003`, `/canvas/*` to `collab:3004`, `/agent/*` to `agent:3002`, and the rest to `web:3000`. Caddy proxies WebSocket upgrades. |
| Canvas rooms  | Collab keeps per-room SQLite files in the named volume `canvas-data` mounted at `CANVAS_SYNC_DATA_DIR` (`/app/data/canvas`). |
| Supabase      | The Supabase stack remains in `supabase/docker-compose.yml` and is the only Compose file that starts a database. `DATABASE_URL`, `SUPABASE_URL` and the media URL name its services over the shared Docker network. |

The hostname is a deployment value: it appears in the server Caddyfile, the
Cloudflare tunnel public hostname and the server `.env` as `APP_HOSTNAME`, which
Compose and the deploy script read.

## Consequences

- A deploy needs the image stream and two config files, not a checkout on the
  server.
- The app stack and the Supabase stack start and stop independently, while the
  app services fail together when the app stack is down.
- Rolling back switches the app services to the previous image tag; migrations
  stay forward-only and are applied once before the services start.
- Moving canvas rooms from SQLite to Postgres is #233 and updates this record.
