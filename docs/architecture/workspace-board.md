# Moving a workspace on the board

Status: accepted
Date: 2026-11-22
Revised: 2026-12-13 — a drop whose nearest target is the dragged card's own preview
still settles and writes the move. The position column and the canvas room id are written at
creation, the move is `workspace.move` with its own audit row, an archive
revokes both room owners and a restore lifts that revoke. The move also locks
the neighbour rows and derives the position from the nearest row after the
previous one, so two drops into one gap cannot tie.

## Context

The board places each non-archived workspace in a stage column, ordered by its
manual `position`. Nothing wrote that order: a stage could only be changed from
the edit dialog, and the browser had no way to say where in the new column the
card belonged. A stage and an order are one intent, so a stage change that left
the old position behind could tie with a neighbour or silently reverse columns.

## Decisions

| Area            | Decision                                                                                                                           | Why                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One capability  | `moveWorkspace`: `{ workspaceId, status, previousId?, nextId? }`, which the agent may perform                        | The board and the agent use the same validation, authorization and write; the edit dialog's stage field stays a separate edit until the card is unified. |
| Position source | The browser names the cards the dragged card lands between; the server derives the number                                          | A client-provided number is an ordering write for a column the client did not prove it can see, and it cannot react to a neighbour that moved.           |
| Neighbours      | `previousId` and `nextId` must be non-archived rows of the target column and the workspace's own organization                           | A stale, archived or foreign neighbour is absent from the column, so the move appends instead of refusing; the drop against a stale board still lands.   |
| Position math   | Midpoint between the neighbours; one whole step from a missing one; an empty column starts at zero                                 | `doublePrecision` inserts between neighbours without touching siblings, which keeps the common move to one row.                                          |
| Drop on itself  | A drop settles from the previewed board and writes when that preview changed the card's place, even when the nearest target is the dragged card itself | The preview moves the card under the pointer, so the collision often names the card itself; an early return left the card in its new column on screen and in its old column after a reload |
| Neighbour lock  | The move locks the named neighbour rows (`for update`, in id order) before it derives the position, then takes the nearest row after `previousId` as `nextId` | Two cards dropped into one gap at the same time cannot derive from the same pair and tie, and a card that already landed in that gap narrows it instead of sharing its position |
| Underflow       | A gap below `1e-6` renumbers that column to whole steps once, then places between the renumbered neighbours                        | Repeated drops between the same two cards exhaust a double; renumbering is the repair that keeps every other move O(1).                                  |
| Atomicity       | The stage, the position and any renumber write in one transaction, under an advisory lock on the moved row                         | A half-applied move cannot exist, and two simultaneous drops into one column cannot derive from the same neighbour positions.                            |
| Optimism        | The card moves immediately; a refusal restores the board it had before that drop and reports the reason                            | A drag that waits for a round trip feels broken; the refusal still comes from the server, never from the browser's guess.                                |
| Drag surface    | The whole card is the activator; the mouse sensor waits for 5px of movement and the touch sensor for a 250ms press                 | A handle costs a target inside an already dense card, and the activation constraints leave a click on the card's link and menu working.                  |
| Drag feedback   | A floating copy follows the pointer while the card's own place moves with it, and crossing into a column inserts the preview there | A drop must never happen where the card cannot be seen; the previous board left the card behind in its own column until the write came back.             |
| In-place order  | A drop inside a column follows dnd-kit's `arrayMove`: the card takes the place of the card it was dropped on, in both directions   | The neighbour-based insert was off by one moving down, so moving the first card to second place needed a drop on the third.                              |
| Accessibility   | The same whole-card activator drives mouse, touch and keyboard sensors, with announcements that name the card and column           | A pointer-only board excludes the people who cannot drag; one activator per card keeps every input mode on the same element.                             |
| Changes         | A move publishes `workspaces` and `workspace:<id>` on the organization scope                                                            | Every open board of the organization re-reads, and a workspace page showing its stage re-reads with it, through the existing keys.                            |
| Activity        | A stage change records `STAGE_MOVED` with its `from`, its `to` and the validated `previousId` and `nextId` in the move's own transaction | The history is #27's table; the move reuses its `stageMoveActivity` rule, so a reorder within one column records no stage change rather than a fake one. |
| Creation        | `createWithinLimit` writes the row, its `position`, its `docRoomId`, its `canvasRoomId` and the `CREATED` activity in one transaction | A workspace has both surfaces from the moment it exists, so the board never reads a workspace that still waits for a canvas. |
| Archive         | `workspace.archive` revokes the document and canvas rooms after the stamp, and `workspace.restore` lifts it | A live document and canvas turn read-only at once, and the restore makes them writable again instead of leaving the room revoked forever. |
| Agent tool      | `workspace.move` is a tool with no approval, and its result names the stage and the new position | The agent changes the board through the same capability the browser does; the person's archive stays the reversible act. |

## Consequences

- `position` has one writer (`moveWorkspace`) and one reader (the board query).
  A position means something only relative to the neighbours in its column.
- Renumbering touches at most one column and only when precision runs out.
- A stale neighbour costs the place the person aimed at, not the move.
- The move is one of the writers #27's history expects: the same service writes
  the stage and its `STAGE_MOVED` activity, so the board and the agent tool
  produce identical history and a refusal records nothing.
- A reorder inside one column changes only `position`, which the history does not
  track: #27 owns the activity kinds and has none for an order change.
