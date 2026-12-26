# The canvas room owner

Status: accepted
Date: 2026-12-03

## Context

A workspace's canvas has to behave like a canvas: a person draws on it, an
agent's edit appears on the open board without a reload, and a person can keep
dragging while it happens — and undo what the agent did. The canvas room is
tldraw sync + SQLite in `apps/collab`: one `TLSocketRoom` per workspace, one
SQLite file per room, reached over `ws` with a short-lived room token.

PR #124 introduced the room but split the work between two vocabularies: the
model sent tldraw records, a planner validated a batch, generated defaults
completed them, and an in-memory fake pretended to be a room. This record is the
rewrite: one vocabulary (tldraw's), records built in the collab app, and the
open board applying the agent's actions.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Vocabulary | The model sends **focused shapes** and one verb per call: `create`, `update`, `delete`, `read`, `label`, `move`, `place`, `align`, `stack`, `distribute`. | One intent per action, the same words a person uses, and no batch planner. |
| Records | The collab app builds the full `ShapeRecord` / `BindingRecord` from an intent, with hand-written `SHAPE_DEFAULTS`. | The browser must never build defaults or geometry; there is one record builder, validated by a real tldraw store. |
| Bindings | An arrow carries `fromId` / `toId`; the builder writes the binding records, and an arrow that names fewer than two ends, or itself, is refused. There is no binding verb. | The binding is a fact of the arrow, not a second edit a model has to remember; an arrow with a free end keeps tldraw's default body, so it hung off or floated over the blocks it was meant to join. |
| Defaults | A hand-written map beside the applier, not a generated file. | A generator and its drift test were a second copy of tldraw's schema with no reader. |
| Duplicate id | A create whose id is already on the board refuses with `invalid-input`; nothing is rewritten. | The model picks another id; a silent rename would make the tool result a lie. |
| Bookkeeping | `canvas_room_state` and `canvas_room_lease` live in Postgres, reached through `packages/db`; the room's SQLite file holds only tldraw content. | Content stays behind the room owner; lease and revision state must be visible across instances, so they share the Postgres store like the document room lease. |
| State port | The owner reads and changes that row through `CanvasRoomStateStore` (read, apply, ack, revoke). The SQLite adapter is in `packages/db`, a test store is in `apps/collab` test support, and the owner holds no database client. | One owner per fact: the owner decides what an action means, the store decides how the row is kept. The owner can then run the room-owner conformance suite, which a database client in its constructor made impossible. |
| Attribution | `meta.canvasWrittenBy` and `meta.agentAction` travel on every record the agent writes. | A person can see and undo what the agent touched. |
| Applier | `apply` takes a mode. `server` writes through `room.updateStore`; `client` writes nothing and returns the records. `auto` chooses by presence. | A headless run still draws; an open board applies the edit and keeps the undo stack. |
| Presence | The canvas service counts its own WebSocket connections per room and reports `{ boards }`. | No presence service, no second transport, no new table. |
| Ack | The board acks the revision it produced after the tool result hands it the records. The result reports `appliedOnBoard: false` until that ack; it never guesses. | The result is true about what has happened, and the ack advances the room's stored revision. |
| Replay key | Derived from `(runId, tool-call id)` in `apps/agent`; never in a model-facing schema. | The model cannot invent or reuse a key, and a retried call applies once. |
| Tests | A real `TLSocketRoom` over a temp SQLite file, run through `describeRoomOwnerContract` once over the SQLite state store and once over the in-memory one; the Postgres state and lease stores have their own suite in `packages/db`. | A fake owner only tested the fake; the shared suite is what both room owners must pass, so the canvas owner proves the same contract as the document owner. |
| Old room files | Existing `CANVAS_SYNC_DATA_DIR` files keep only the tldraw content; their `canvas_room_state` and `canvas_room_lease` rows are ignored and not migrated. | Those rows held a lease that is only valid for the process that wrote it and a revision that starts again at 1 in Postgres; a board reconnects and resyncs from the content. |

## Who applies an action

```
agent calls canvas_create
  → capability authorizes, sends one verb to the canvas service
  → service: boards === 0 → apply records, bump revision   → { mode: "server" }
             boards  > 0 → return records unapplied         → { mode: "client", action }
  → browser: CanvasActions hands them to the board
  → tool result carries { mode: "client", appliedOnBoard: false, records }
  → board: editor.run(() => store.put(records)), then POST /api/…/canvas/ack
  → the ack advances the stored revision; a later read sees the edit
```

A person's write always uses `server`: the browser already writes through
tldraw sync, and the capability is not on that path.

The records are absolute — full records with explicit ids — so two tabs
applying the same action converge, and an action applied twice lands in the
same place. Undo removes an agent's shape because the board applied it inside
its own editor transaction.

## What is lost, and what happens without a board

Presence is read at apply time, so a tab open when the call arrives gets the
records. The records reach that tab only with the tool result, which is why the
capability cannot wait for an ack: it hands them over, says
`appliedOnBoard: false`, and the board applies and acks afterwards. If the tab
closes after the handover the edit is lost; the next read shows the board's
real state, so the loss surfaces as a fact rather than a claim. No tool call
blocks on the board's round trip, and nothing is retried behind the person's
undo stack.

## Capabilities and the port

The ten verbs live in `packages/capabilities`, one module per verb, each one
`apply` per call. A read answers with the room's revision, a one-line summary of
what the board holds, and the focused shapes in z-order with the ids the verbs
take; a refusal carries a hint, so a model that cannot reach the canvas tells
the person instead of describing a board it did not read. Every one is a tool
the agent may perform, so the board and the agent reach the same `authorize` and
`run`. They reach the room
through `RoomOwnerPort`, whose canvas door is the workspace id — the same room
the browser's token names. The workspace and the replay key come from the run,
never from the model.

`packages/contracts` owns the wire model (`canvas.ts`), the focused intents and
the pure geometry (`canvas-intent.ts`); the collab applier owns the records;
`packages/db` owns the room's SQL bookkeeping. Geometry exists once: the browser
applies coordinates, it never computes them.
