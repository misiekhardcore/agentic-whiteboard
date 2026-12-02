# The canvas room owner

Status: accepted
Date: 2026-12-01

## Context

A workspace's canvas has to behave like a canvas: a person draws on it, a
server-side edit appears on the open board without a reload, and a person can
keep dragging while it happens. The canvas service from PR #53 carries its
socket, room, snapshots and revoke-on-archive into v2 unchanged, and gains the
half of the room-owner contract it was missing: a service-authenticated apply
plus a snapshot read.

Since PR #124 the canvas room owner is backed by **tldraw sync + SQLite** (see `apps/collab/src/canvas-sync.ts`) running in a separate Node process, instead of the earlier JSON HTTP service. The new service uses `@tldraw/sync-core`'s `NodeSqliteWrapper` + `SQLiteSyncStorage` + `TLSocketRoom`, with `verifyRoomToken` audience `"canvas"`, and `mintRoomToken` for bearer tokens. The SQLite storage lives in per‑room files under a configurable data directory, giving persistence and concurrency handling across restarts. The web client fetches a short‑lived token from `/api/workspaces/:id/canvas/token` and connects via `ws` to `/connect/:roomId?token=…` using `@tldraw/sync` `useSync` and `tldraw`'s `Tldraw`.


## Decisions

| Area        | Decision                                                                                                                                  | Why                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine      | tldraw v5 in the browser, one room per canvas in `apps/collab`                                                                            | The engine owns its own document model; re-encoding it into Yjs would mean a second implementation of its semantics.                                 |
| Authority   | One room per canvas, in a separate long-running process                                                                                    | Concurrent edits need one owner that orders them.                                                                                                    |
| Durability  | The row is the durable copy; the room loads `canvas.content` once and writes back after a debounce                                         | The live document cannot be rebuilt from a row on every edit.                                                                                       |
| Lease       | `canvas_room_lease` holds `room_id`, `holder` and `expires_at`; acquiring is one atomic upsert                                              | A second instance refuses the room and names the holder.                                                                                             |
| Apply       | `POST /apply/:roomId` accepts `{ actor, idempotencyKey, ops }` behind the service credential and applies a batch inside one transaction    | A server must be able to write without impersonating a socket.                                                                                      |
| Identity    | Shapes created by the server get identities derived from the operation key, so a replay collides with the existing shape instead of drawing a duplicate | The canvas equivalent of recording applied keys inside the document.                                                                                 |
| Idempotency | The request key is recorded in the room with the operations, so a replay applies nothing                                                    | Yjs/tldraw operations are not idempotent.                                                                                                           |
| Safety      | Granular shape edits are allowed: a batch names shape identities, and an invalid operation writes nothing                                   | Derived identities plus the idempotency key keep replays and partial failures safe.                                                                  |

## Apply contract

A capability never imports the canvas engine. It sends `{ actor, idempotencyKey, ops }`
to `POST /apply/:roomId`, where `ops` is a batch of `add-node`, `replace-node`,
`add-edge` and `replace-edge` operations naming shape identities. The door does
not re-read membership: the app's `authorize` step already answered it, and the
service credential is the room's proof that this is the app speaking. A request
key is one string. The shared plan in `packages/contracts` validates the whole
batch before the room owner opens a transaction, so a second invalid operation
leaves the first unapplied. Inside the transaction it writes the shapes and
records both the new revision and the request key. A replay applies zero
operations and returns the current revision.

## Identity derivation

Shapes created by the server derive their identity from the operation key, so a
replay collides with the existing shape instead of drawing a duplicate. The room
records the request key beside the content it wrote; a retried apply returns the
current revision with `applied: 0`.

## Safety decision

Granular edits are safe: operations name shape identities rather than offsets,
and an invalid batch writes nothing. The toolset is not restricted to
whole-diagram replacement. Derived identities plus the idempotency key keep
replays and partial failures safe.
