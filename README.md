# Agentic Whiteboard — v2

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
`doc.connection` capability authorizes the actor and answers read-only from the
workspace's lifecycle; the room verifies the claims and sets `readOnly` itself.
See [docs/architecture/doc-room-owner.md](docs/architecture/doc-room-owner.md).

An archived workspace opens the same editor read-only: the toolbar is disabled,
the reason is shown, and the room refuses a write even if the browser ignores
both. The seeded `ws_demo_archived` workspace is there to try it from the demo
page.

A server can write into that document too. The "Insert from template" control
beside the editor calls `doc.append` through the app; the block appears in every
open editor without a reload, and activating it twice with the same request key
leaves one block. The room owner's authenticated apply door validates the whole
batch, records the key inside the document in the same transaction as the
blocks, broadcasts the update and saves the snapshot. A retry returns the
current revision with zero operations applied.

Typing advances the document's revision once the room has been quiet for a
moment, and the badge in the editor bar follows it over the same socket, so no
reload and no second delivery channel are needed. `Ctrl+S` (or `Cmd+S`) saves
immediately through the `doc.save` capability: the room counts the pending burst
and writes the snapshot before it answers, so the revision it returns is the one
already stored. The revision is part of the Yjs state, so the `doc_room`
snapshot is the only place it is persisted.

A deployment without the document service is supported: the workspace header,
the agent status and the rest of the page render, and only the document area
reports itself as unavailable.

The workspace also reports the agent service's health. The agent process answers
`/health` and nothing else in this slice.

## Layout

| Path                    | Owns                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts`    | The actor, capability, change and room token types, `RoomOwnerPort`, and the port's conformance suite.                                          |
| `packages/capabilities` | `define`, `invoke`, the registry, `can()`, and the `workspace.read`, `doc.connection`, `doc.read`, `doc.append` and `doc.replace` capabilities. |
| `packages/db`           | Drizzle schema, the Postgres client, the migrations, the document snapshot and room lease stores.                                               |
| `packages/config`       | The shared TypeScript base, ESLint preset and Vitest preset.                                                                                    |
| `apps/web`              | Next.js routes, the adapters that implement the kernel's ports, the token route and the document editor.                                        |
| `apps/collab`           | The document room owner: Hocuspocus, token verification, the room lease and debounced snapshots.                                                |
| `apps/agent`            | The agent service. This slice ships its health endpoint only.                                                                                   |

Content only ever moves through a room owner. Metadata lives in Postgres.
`packages/capabilities` imports no framework, no database client and no app;
`packages/db` is the only package allowed a database client and DDL, and only
`apps/collab` imports the document body store. The dependency rules are enforced
by `packages/config/test/workspace-boundaries.test.ts`, not by review.

## Running it

Requirements: Node 22+, pnpm 12, and Docker for the local Postgres.

```bash
pnpm install
cp .env.example .env   # the document service secret must match on both sides
# `.env.local` and `.env.<NODE_ENV>` (plus their `.local` variants) are read too,
# overriding `.env`; variables the environment already exports always win.
pnpm db:up             # Postgres on :54322 and the mail catcher on :2500/:9002
pnpm db:setup          # apply the migrations, then seed the demo workspaces
pnpm dev               # start the web app, agent and document service
```

`pnpm dev` starts the three processes only; it does not touch the database. Run
`pnpm db:setup` first, and again after a schema change.

Identity mail (verification links, password resets and invitations) goes to the
Supabase mail catcher from `pnpm db:up` when `SMTP_HOST`/`SMTP_PORT` name it —
copy the block from `.env.example` into `.env.local`. Its inbox is at
<http://localhost:9002>; without an SMTP host, development prints each link to
the server log instead.

Open <http://localhost:3000> — it redirects to the seeded workspace. The editor
connects to the document service on `:3003`; the agent's health is at
<http://localhost:3002/health>.

`pnpm start` runs the migration job, then the built apps, without the seed.

## Gates

```bash
pnpm verify   # format:check, lint, typecheck, test, build
```

`pnpm verify` is the one root command. Each gate fans out with `pnpm -r`, which
already orders packages topologically; there is deliberately no build
orchestrator until a measured build-time trigger says otherwise.

## End-to-end tests

The browser suite starts the real document service and the Next dev server on
`3100` and `3103`, so stop `pnpm dev` first; Next allows one dev server per
project directory. Postgres must be running, and the root command applies the
migrations and seed before Playwright starts.

```bash
pnpm --filter @v2/web exec playwright install chromium   # once per machine
pnpm test:e2e
```

The specs cover two tabs syncing, a reload keeping the text, an archived
workspace staying read-only, a failed token request leaving the rest of the
workspace usable, and a server insert landing once, replaying, and surviving a
reload. CI runs the same command against its own Postgres.

## What is temporary in this slice

- The demo actor and the seeded demo workspaces stand in for sessions and
  accounts, which arrive in a later slice.
- The insert-from-template control exists so a person can observe the server
  write path before the agent does. The proposal slice replaces it and deletes
  it.
- The page is the document slice's surface, not the final workspace interface.
