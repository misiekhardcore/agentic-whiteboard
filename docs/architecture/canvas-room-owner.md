# The canvas room owner

Status: accepted
Date: 2026-12-02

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

| Area        | Decision                                                                                                                         | Why                                                                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Engine      | tldraw v5 in the browser, one room per canvas in `apps/collab`                                                                   | The engine owns its own document model; re-encoding it into Yjs would mean a second implementation of its semantics.                      |
| Authority   | One room per canvas, in a separate long-running process                                                                          | Concurrent edits need one owner that orders them.                                                                                         |
| Durability  | Each room is a SQLite file written by `SQLiteSyncStorage`; the room's content is the shape records themselves                    | The sync adapter owns the records and the clock, so there is no second copy in Postgres and no projection to keep in step.                |
| Lease       | The room's SQLite file holds `canvas_room_lease` (`room_id`, `holder`, `expires_at`); acquiring expires stale rows and upserts one claim | A second instance refuses the room and names the holder, and the claim is visible to every process opening the same file.               |
| Apply       | `POST /apply/:roomId` accepts `{ actor, idempotencyKey, ops }` behind the service credential and writes through `room.updateStore` | A server must be able to write without impersonating a socket; tldraw broadcasts the committed transaction to open boards.               |
| Verbs       | The operations are tldraw's editor verbs — `create-shapes`, `update-shapes`, `delete-shapes` — not a canvas-shaped vocabulary | A server write is the same kind of transaction as a draw, so the room has one model instead of a mapping between two.                     |
| Identity    | A shape's id comes from the operation, so a replay collides with the shape that already exists rather than adding one             | The canvas equivalent of recording applied keys inside the document.                                                                      |
| Idempotency | The request key and the revision it produced are recorded on the document's canvas state, so a replay applies nothing             | tldraw diffs are not idempotent.                                                                                                          |
| Safety      | Granular shape edits are allowed: a batch names shape identities, and an invalid operation writes nothing                         | Derived identities plus the idempotency key keep replays and partial failures safe.                                                       |
| Bindings    | An arrow attaches through tldraw's own `TLArrowBinding` record, created by `create-bindings`; its id is the arrow and the end  | The binding is the fact that makes the arrow follow a shape. A shape prop would be a second copy of it, and tldraw would not read it.      |

## Apply contract

A capability never imports the canvas engine. It sends
`{ actor, idempotencyKey, ops }` to `POST /apply/:roomId`, where `ops` is a batch
of `create-shapes`, `update-shapes` and `delete-shapes` operations:

- `create-shapes` carries complete shape records built by
  `createCanvasShape` in `packages/contracts`, so the fake owner and the tldraw
  owner agree on the defaults for a `geo`, `arrow`, `text`, `note` or `frame`
  shape and on `meta.canvasWrittenBy`, which attributes the write. The defaults
  are generated from tldraw's own shape utils by
  `apps/collab/scripts/generate-canvas-shape-defaults.ts`, and the collab suite
  fails if the generated map drifts from tldraw.
- `create-bindings` carries complete `TLArrowBinding` records built by
  `createCanvasArrowBinding`, so an arrow's start or end attaches to a shape and
  the arrow follows it when the shape moves. The binding's id is derived from the
  arrow and the end (`binding:<arrow>-<start|end>`), so rebinding an end collides
  with the binding that already exists rather than stacking a second one. The
  arrow must be on the board (or created earlier in the same batch), the target
  must exist, and one arrow end is attached once. The binding's default props
  come from tldraw's binding util, generated beside the shape defaults.
- `update-shapes` carries tldraw shape partials: an existing id and the fields
  it changes.
- `delete-shapes` carries the ids to remove. A binding cannot outlive the shape
  it attaches to, so deleting a shape plans a `delete-binding` step for every
  binding that names it, and releases the arrow end that binding held: a single
  batch can delete a shape and bind that arrow end to a shape the same batch
  created, rather than needing a second apply.

The door does not re-read membership: the app's `authorize` step already
answered it, and the service credential is the room's proof that this is the app
speaking. A request key is one string.

The shared plan in `packages/contracts` validates the whole batch against the
content the room holds before any record is written, so a second invalid
operation leaves the first unapplied, and a shape named twice in one batch is
refused rather than applied twice. The owner then writes the matching records in
one `room.updateStore` transaction. Because tldraw commits the transaction
through its storage, every connected board receives the diff immediately and
the person can keep drawing. A replay applies zero operations and returns the
revision the first request produced.

## Capabilities

`canvas.read`, `canvas.create-shapes`, `canvas.create-bindings`,
`canvas.update-shapes` and `canvas.delete-shapes` are kernel capabilities. They authorize through
`workspace.read` and `workspace.write`, refuse an archived workspace as
read-only, and reach the room through `RoomOwnerPort`, whose `kind: "canvas"`
room id is the workspace id — the same room the browser's token names.

The app and the agent share one client, `@v2/room-client`: the room's kind
chooses the document or the canvas service, and the doors and refusal codes are
the same on both. The agent's tool catalog is the registry's tool projection, so
the five canvas capabilities appear as its tools without a second list.

## Identity derivation

A server-created shape keeps the id the operation names, stored as
`shape:<id>`. A replay therefore collides with the shape that already exists
instead of drawing a duplicate, and an update or delete of a shape that is not
on the board refuses the batch. The room records the request key beside the
revision; a retried apply returns the recorded revision with `applied: 0`.

## Safety decision

Granular edits are safe: operations name shape identities rather than offsets,
an invalid batch writes nothing, and an archived room refuses every apply while
keeping its content readable. The toolset is not restricted to whole-diagram
replacement; derived identities plus the idempotency key keep replays and
partial failures safe.
