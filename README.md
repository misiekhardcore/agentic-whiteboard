# WorkspAIce — v2

v2 is the rebuild of the product as a workspace of packages and processes. The
design of record is
[docs/architecture/platform-layers.md](docs/architecture/platform-layers.md);
the words the code and the interface use are defined in
[docs/ubiquitous-language.md](docs/ubiquitous-language.md).

v1 remains runnable on `main`. This branch is the `v2` tree: no shims, no dual
writes, and no attempt to match the old behaviour.

## What this slice contains

A real rich-text document. A person opens a workspace, types, and a second tab
on the same document shows the typing without a reload. Both tabs can close and
a fresh browser profile loads the same text, because the document room owner
writes a debounced Yjs snapshot back to Postgres.

The document has its own room owner, `apps/collab`: one Hocuspocus room per
document, a Postgres lease that keeps a second instance from holding the same
room, and a service-authenticated door the app calls to revoke live sessions
when a workspace is archived. The app mints a one-minute token after the
`doc_connection` capability authorizes the actor and answers read-only from the
workspace's lifecycle; the room verifies the claims and sets `readOnly` itself.
See [docs/architecture/doc-room-owner.md](docs/architecture/doc-room-owner.md).

An archived workspace opens the same editor read-only: the toolbar is disabled,
the reason is shown, and the room refuses a write even if the browser ignores
both. The seeded `ws_demo_archived` workspace is there to try it from the demo
page.

A server can write into that document too. The "Insert from template" control
beside the editor calls `doc_append` through the app; the block appears in every
open editor without a reload, and activating it twice with the same request key
leaves one block. The room owner's authenticated apply door validates the whole
batch, records the key inside the document in the same transaction as the
blocks, broadcasts the update and saves the snapshot. A retry returns the
current revision with zero operations applied.

Typing advances the document's revision once the room has been quiet for a
moment, and the badge in the editor bar follows it over the same socket, so no
reload and no second delivery channel are needed. `Ctrl+S` (or `Cmd+S`) saves
immediately through the `doc_save` capability: the room counts the pending burst
and writes the snapshot before it answers, so the revision it returns is the one
already stored. The revision is part of the Yjs state, so the `doc_room`
snapshot is the only place it is persisted.

A deployment without the document service is supported: the workspace header,
the agent status and the rest of the page render, and only the document area
reports itself as unavailable.

The workspace also reports the agent service's health, and a chat panel beside
the document talks to it. A chat is a thread row: its title, person, membership,
organization, optional workspace context and archive state live in Postgres, and its id is the
LangGraph checkpoint's `thread_id`. The header carries New chat and a menu with
Rename, Archive and Delete; History lists the person's chats, and Archived keeps
a removed one readable for thirty days. A turn is one posted message keyed by its
identity; the agent runs a LangGraph `reason`/`tools` graph with `doc_read` as
its one tool. The panel renders the AI SDK UI message stream with `useChat`, so a
reload, a restarted agent process and a fresh browser all read the same thread
from the checkpoint. The agent is refused on every thread capability and names
the chat actions. The run row records who
asked, the lease, the token usage and the terminal state (`idle`, `stopped`,
`aborted`, `failed` or the reaper's `interrupted`). Configure a provider's
key and URL (`OPENROUTER_API_KEY` and `OPENROUTER_BASE_URL`, for example), then
select the provider and model for each use case: `CHAT_AI_PROVIDER` and
`CHAT_AI_MODEL` for chat, `TITLE_AI_PROVIDER` and `TITLE_AI_MODEL` for titles,
and `RAG_AI_PROVIDER` and `RAG_AI_MODEL` for help retrieval. No provider, URL or
model has a default. Without a chat model the panel says so instead of spinning. The record is
[agent-service](docs/architecture/agent-service.md).

## Layout

| Path                    | Owns                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts`    | The actor, capability, change and room token types, `RoomOwnerPort`, and the port's conformance suite.                                            |
| `packages/capabilities` | `define`, `invoke`, the registry, `can()`, and the `workspace_read`, document and canvas capabilities.                                            |
| `packages/http`         | The JSON answer and body, the room route patterns and the room-owner refusal every service door shares.                                           |
| `packages/room-client`  | The app's and the agent's `RoomOwnerPort`: the room's kind chooses the document or the canvas service, one set of doors and error codes for both. |
| `packages/db`           | Drizzle schema, the Postgres client, the migrations, the document snapshot and room lease stores.                                                 |
| `packages/config`       | The shared TypeScript base, ESLint preset and Vitest preset, and the `MODEL_KEY_KEK` parser.                                                      |
| `packages/secrets`      | `seal` and `open`: AES-256-GCM over a provider API key with the organization id as associated data.                                               |
| `apps/web`              | Next.js routes, the adapters that implement the kernel's ports, the token route and the document editor.                                          |
| `apps/collab`           | The room owners: Hocuspocus for documents, tldraw sync for canvases, token verification, the room lease and debounced snapshots.                  |
| `apps/agent`            | The agent service: the LangGraph graph, the tool catalog, the run wrapper and the AI SDK stream.                                                  |

Content only ever moves through a room owner. Metadata lives in Postgres.
`packages/capabilities` imports no framework, no database client and no app;
`packages/db` is the only package allowed a database client and DDL, and only
`apps/collab` imports the document body store. The dependency rules are boundary
suites in the package each rule protects, not review; the layers and the
services each one needs are recorded in
[docs/architecture/testing.md](docs/architecture/testing.md).

## Running it

Requirements: Node 22+, pnpm 12, and Docker for the self-hosted stack.

```bash
pnpm install
cp .env.example .env   # `pnpm db:up` fills in the stack values and a session secret
# `.env.local` and `.env.<NODE_ENV>` (plus their `.local` variants) are read too,
# overriding `.env`; variables the environment already exports always win.
pnpm db:up             # stack up: Postgres :54322, gateway :8000, mail :2500/:9002
pnpm db:setup          # migrations, demo workspaces and the RLS policies
pnpm dev               # start the web app, agent and document service
```

`pnpm db:up` writes the app values into `.env`, or into `.env.local` when the
machine keeps one — that file is read after `.env` per variable, so writing the
other one would let a copy of `.env.example`, stack keys blank, shadow them. It
starts the stack in `supabase/`: Postgres on `:54322`, and
its Studio, REST, Storage and Realtime behind the gateway on `:8000`. Nothing
else in the repository starts a database, and `DATABASE_URL` is the only
connection string — the script derives it from the stack and merges it into
`.env` without touching the lines it does not own. The app refuses to boot,
naming the variable, when a stack value it needs is missing.

`pnpm db:down` removes the containers and the volumes, so the next `db:up`
initialises a fresh cluster; `pnpm db:reset` does that and then migrates, seeds
and installs the policies in one command.

`pnpm dev` starts the three processes only; it does not touch the database. Run
`pnpm db:setup` first, and again after a schema change.

Identity mail (verification links, password resets and invitations) goes to the
stack's mail catcher, which `pnpm db:up` starts and points `SMTP_HOST`/
`SMTP_PORT` at; its inbox is at <http://localhost:9002>. Without an SMTP host,
development prints each link to the server log instead.

Open <http://localhost:3000> — it redirects to the seeded workspace. The editor
connects to the document service on `:3003`; the agent's health is at
<http://localhost:3002/health>.

`pnpm start` runs the migration job, then the built apps, without the seed.

## The stack

[`supabase/`](supabase/README.md) holds the slim self-hosted
Supabase: Postgres, PostgREST, Storage with imgproxy, Realtime, Studio and the
Envoy gateway, plus the mail catcher that receives identity mail at
<http://localhost:9002>. It is the workspace's only database; the decision is
recorded in
[docs/architecture/self-hosted-stack.md](docs/architecture/self-hosted-stack.md).

| Command            | Does                                                                       |
| ------------------ | -------------------------------------------------------------------------- |
| `pnpm db:up`       | Bootstrap the stack's env, start every service, write the app values       |
| `pnpm db:down`     | Stop the stack and drop its volumes                                        |
| `pnpm db:reset`    | `db:down`, `db:up`, then migrate, seed and policies — after an init change |
| `pnpm db:setup`    | Migrate, seed and install the RLS policies against the running stack       |
| `pnpm db:policies` | Re-apply `supabase/utils/*.sql` after a migration                          |
| `pnpm stack:check` | Prove REST, Storage and a private Realtime broadcast through the gateway   |

`volumes/db/*.sql` run only while initialising an empty data directory, so a
change to them — or a cluster created by the previous `compose.yaml` — needs
`pnpm db:reset`. That drops the database and the bucket, and
[the stack's README](supabase/README.md) says so next to the command.

## Gates

```bash
pnpm verify     # format:check, lint, typecheck, test:unit, build
pnpm test:unit  # every unit suite; needs no Postgres, Redis or Chromium
pnpm test:int   # the service-backed suites; needs the data services
pnpm test       # both layers, package by package
```

`pnpm verify` is the one root command. Each gate fans out with `pnpm -r`, which
already orders packages topologically; there is deliberately no build
orchestrator until a measured build-time trigger says otherwise. It needs the
stack values in `.env` (`pnpm db:up` writes them), because the app checks them
at boot, but not a running database.

The database suite is the one integration layer. `pnpm db:up --services db,redis`
starts only the data services, writes `DATABASE_URL` and `REDIS_URL` into the app
environment file, and skips the gateway; the suite migrates its own template
database, so `db:setup` is not needed for it.

Every task also reaches a single target from the root, so nothing needs a `cd`
or a remembered `--filter`:

| Command                 | Does                                                  |
| ----------------------- | ----------------------------------------------------- |
| `pnpm dev:web`          | One app: `dev:web`, `dev:agent`, `dev:collab`         |
| `pnpm build:web`        | One build: `build:web`, `build:agent`, `build:collab` |
| `pnpm start:web`        | One process, after a build                            |
| `pnpm test:web`         | One package's tests (`test:db`, `test:config`, …)     |
| `pnpm test:e2e`         | Build, migrate and seed, then the browser suite       |
| `pnpm test:e2e:install` | Playwright's Chromium, once per machine               |

`packages/config/test/workspace-scripts.test.ts` holds the surface together: a
root proxy that names a task its package does not define fails the unit suite, as
does a package that stops defining `lint`, `typecheck`, `test` or `test:unit`,
and a package with a `*.spec.ts` file but no `test:int`.

## End-to-end tests

The browser suite runs the built apps: `next start` and the built document
service on `3100` and `3103`, plus the agent stub. Stop `pnpm dev` first. The
stack must be up (`pnpm db:up`), and the root command builds, then applies the
migrations, the seed and the policies before Playwright starts.

```bash
pnpm test:e2e:install   # once per machine
pnpm test:e2e
```

The specs cover two tabs syncing, a reload keeping the text, an archived
workspace staying read-only, a failed token request leaving the rest of the
workspace usable, a server insert landing once, replaying, and surviving a
reload, and a shape drawn in one of two live sessions arriving in the other.
The real-agent flows run against a fake model provider:
`pnpm --filter @v2/web test:e2e:agent` covers usage rows, help search with a
cited page, and an approval card whose approval runs once while a rejection
records the decision without running the change. CI starts the stack in its
own `e2e` job and runs both Playwright suites against the built apps.

## What is temporary in this slice

- The demo actor and the seeded demo workspaces stand in for sessions and
  organizations, which arrive in a later slice.
- The agent writes the document through `doc_append` and `doc_replace`, and
  `workspace_archive` parks for a person's approval; the card is the only way
  a gated change lands.
- The page is the document slice's surface, not the final workspace interface.
