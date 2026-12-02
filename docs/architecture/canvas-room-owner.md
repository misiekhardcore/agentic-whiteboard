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

Since PR #124 the canvas room owner is backed by **tldraw sync + SQLite** (see
`apps/collab/src/canvas-sync.ts` and `apps/collab/src/canvas-owner.ts`) in a
separate Node process. The service uses `@tldraw/sync-core`'s
`NodeSqliteWrapper` + `SQLiteSyncStorage` + `TLSocketRoom`, verifies
`verifyRoomToken` with audience `"canvas"`, and mints bearer tokens with
`mintRoomToken`. Each room is a SQLite file under the configured data
 directory, so the room survives a restart. The browser fetches a short-lived
token from `/api/workspaces/:id/canvas/token`, which authorizes through
`readWorkspace` (so an archived workspace is read-only and another account's
workspace is not found), and connects over `ws` to
`/connect/:roomId?token=…` with `@tldraw/sync` `useSync` and `Tldraw`.

## Decisions

| Area        | Decision                                                                                                                                  | Why                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine      | tldraw v5 in the browser, one room per canvas in `apps/collab`                                                                            | The engine owns its own document model; re-encoding it into Yjs would mean a second implementation of its semantics.                                 |
| Authority   | One room per canvas, in a separate long-running process                                                                                    | Concurrent edits need one owner that orders them.                                                                                                    |
| Durability  | Each room is a SQLite file written by `SQLiteSyncStorage`; the projection also lives on the document record                                   | The sync adapter owns the records and the clock, so there is no second copy in Postgres.                                                             |
| Lease       | The room's SQLite file holds `canvas_room_lease` (`room_id`, `holder`, `expires_at`); acquiring expires stale rows and upserts one claim      | A second instance refuses the room and names the holder, and the claim is visible to every process opening the same file.                             |
| Apply       | `POST /apply/:roomId` accepts `{ actor, idempotencyKey, ops }` behind the service credential and writes through `room.updateStore`            | A server must be able to write without impersonating a socket; tldraw broadcasts the committed transaction to open boards.                           |
| Identity    | A server node is `shape:<nodeId>` and its identity comes from the operation, so a replay collides with the existing shape rather than adding one | The canvas equivalent of recording applied keys inside the document.                                                                                 |
| Idempotency | The request key and the revision it produced are recorded on the document's canvas state, so a replay applies nothing                         | tldraw diffs are not idempotent.                                                                                                                    |
| Safety      | Granular shape edits are allowed: a batch names shape identities, and an invalid operation writes nothing                                   | Derived identities plus the idempotency key keep replays and partial failures safe.                                                                  |

## Apply contract

A capability never imports the canvas engine. It sends `{ actor, idempotencyKey, ops }`
to `POST /apply/:roomId`, where `ops` is a batch of `add-node`, `replace-node`,
`add-edge` and `replace-edge` operations naming shape identities. The door
does not re-read membership: the app's `authorize` step already answered it, and
the service credential is the room's proof that this is the app speaking. A
request key is one string.

The shared plan in `packages/contracts` validates the whole batch against the
current projection before any record is written, so a second invalid operation
leaves the first unapplied. The owner then writes both the updated projection
(on `document:document`'s `meta.canvas`) and the matching `geo`/`arrow` shapes
in one `room.updateStore` transaction. Because tldraw commits the transaction
through its storage, every connected board receives the diff immediately and
the person can keep drawing. A replay applies zero operations and returns the
revision the first request produced.

## Identity derivation

A server-created node is stored as `shape:<nodeId>` (an edge as
`shape:<edgeId>`), and `nodeId` comes from the operation rather than a counter.
A replay therefore collides with the shape that already exists instead of
drawing a duplicate. The room records the request key beside the projection; a
retried apply returns the recorded revision with `applied: 0`.

## Safety decision

Granular edits are safe: operations name node and edge identities rather than
offsets, an invalid batch writes nothing, and an archived room refuses every
apply while keeping its content readable. The toolset is not restricted to
whole-diagram replacement; derived identities plus the idempotency key keep
replays and partial failures safe.
