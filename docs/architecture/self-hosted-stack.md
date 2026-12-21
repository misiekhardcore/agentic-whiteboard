# The self-hosted stack

Status: accepted
Date: 2026-11-28

## Context

The design of record keeps two services the workspace has to run itself:
[live-updates](live-updates.md) delivers change keys over private Realtime
channels, and [media-store](media-store.md) keeps bytes in the stack's private
Storage bucket. [platform-layers](platform-layers.md) decided, at L5, to keep
Supabase Realtime rather than replace it.

Until now the tree did not carry the stack: `compose.yaml` was a bare
`postgres:16` plus a mail catcher added with the mail adapter. A developer had a
database with no REST, no Storage and no Realtime, and the policies those
services read existed only on v1's `main`.

## Decision

The slim self-hosted stack lives in `supabase/` and is the workspace's
only database.

| Concern    | Decision                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Compose    | Two files: `supabase/docker-compose.yml` starts the stack (studio, api-gw, rest, realtime, minio, storage, imgproxy, meta, db and the mail catcher) and is the only one that starts a database; root `compose.yml` starts the app services (`web`, `agent`, `collab`, one-shot `migrate`) and reaches the stack over the external `supabase_default` network. See [deployment](deployment.md). |
| Entry      | The Envoy gateway on `:8000` is the only public entry point. Clients hold the opaque `sb_` keys; the gateway matches them and rewrites the request with a pre-signed ES256 token, and every service verifies against the one EC public key in `JWT_JWKS`. There is no legacy key generation and no shared secret a client could hold. |
| Database   | One database, `agentic_whiteboard_v2`, on `127.0.0.1:54322`. `pnpm db:up` writes the app's single connection string into the workspace `.env`. |
| Mail       | The stack's mail catcher: SMTP on `:2500`, Inbucket at `:9002`. There is no second mail catcher.                    |
| Config     | Stack secrets live only in the gitignored `supabase/.env`; the app values derived from them are merged into the workspace `.env` idempotently, and every process reads them through `@v2/config/env/read`. |
| Policies   | `utils/better-auth-rls.sql` and `utils/realtime-rls.sql` are applied by `pnpm db:policies`, after the app's migrations. |
| Verification | `pnpm stack:check` proves REST, Storage and a private Realtime broadcast through the gateway, as a script rather than a manual check. |

Two authorization mechanisms are deliberately kept apart. The stack's keys
authorize REST, Storage and Realtime; Better Auth stays the only issuer for the
app, and nothing in the app derives policy from a stack JWT. The one place they
meet is the Realtime token #104 mints, signed with the stack's EC private key
(`SUPABASE_JWT_PRIVATE_KEY`) and carrying Better Auth's person as `sub`. `app_private.is_org_member` is the only
table-driven membership question Realtime asks, so it cannot drift from `can()`.

## Consequences

- A fresh clone needs Docker and one command (`pnpm db:up`) before `pnpm dev`.
- `volumes/db/*.sql` run only while initialising an empty data directory, so a
  change to them is invisible on a cluster created earlier. `pnpm db:reset` is
  the one-command recreation, and `supabase/README.md` says so next to
  the instruction.
- The stack is nine containers. CI keeps format, lint, typecheck, unit tests and the build on the cheap path, and gives the stack its own job for the suites that need a real Postgres.
- The app adds one Compose file on the home server; hosting and delivery are recorded in [deployment](deployment.md), while backups and the rest of the L8 epic remain open.

## Revision 2026-12-14: every image is pinned by digest

The stack job in CI failed once while `minio-createbucket` exited with no
output, and passed on a rerun of the same commit. Two images moved: `minio`
carried no tag, so it meant `latest`, and `minio-client` carried `latest-dev`,
so the bucket step could change under a commit that did not change.

Every service now names its tag and its digest, `repo:tag@sha256:...`. A stack
then runs the bytes that were verified, on any machine, until someone edits the
file on purpose. Moving an image is a visible change in the diff, and it goes
through CI like any other change.

A digest is the multi-architecture index, so the same file works on amd64 and
arm64 hosts. `docker buildx imagetools inspect <image>` is the command that
answers a new digest when a bump is wanted.

`redis:7.4-alpine` carried a moving minor tag for the same reason: a new patch
of 7.4 would arrive without a commit. It is pinned too, so the stack has no
floating reference left.
