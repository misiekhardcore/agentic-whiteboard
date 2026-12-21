# The audit log: one row per call, one row per commit

Status: accepted
Date: 2026-12-09

## Context

[workspace-activity](workspace-activity.md) gave a workspace a history of its
lifecycle: created, renamed, described, moved, archived and restored. It could
not answer the questions the product now asks: which agent run changed this
document, who approved it, how long the call took, or what a content commit
touched. Tool calls lived only as parts of a chat message, and a document save
was a stored snapshot with no actor.

The audit log is the answer: one append-only table for capability calls,
workspace lifecycle changes and content commits, so "what touched this
workspace, and who let it" is a query and not an investigation.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| One shape | `workspace_activity` carries all three surfaces: `WORKSPACE`, `DOC` and `CANVAS`, each row with a kind, an actor, a target, an outcome and a duration | A second table for content would need a second query, a second read model and a second set of rules; the reader asks one question. |
| Kinds | A workspace row's kind is its lifecycle change (`CREATED`, `RENAMED`, `DESCRIBED`, `STAGE_MOVED`, `ARCHIVED`, `RESTORED`, `DELETED`); a content row's kind is `DOC_EDITED`, `DOC_SAVED`, `CANVAS_EDITED` or `CANVAS_SAVED`; a capability row's kind is the capability name | The kind names the one thing that happened, so the history needs no second discriminator. |
| Actor | `actor_type` is `PERSON` or `AGENT`, with `actor_user_id`, `requested_by_user_id`, `approved_by_user_id`, `run_id` and `proposal_id` | An agent call names the run and the person who asked; an approved call also names the person who answered. An applied content change carries its proposal and approver on the apply request, from the capability's context. |
| Outcome | Every call writes one row, including `REFUSED`, `INVALID_INPUT`, `NOT_FOUND` and `FAILED` | A trail that shows only successes is a marketing page, not an audit. |
| No payload | The table stores a SHA-256 `input_hash`, never the input; no column in the table or the response carries a payload | The log is queryable metadata, not a second copy of content or arguments. |
| Summary | A content row carries `added`, `modified`, `removed`, at most 50 ids and the full total | One large paste cannot write a megabyte of jsonb; the UI still says "added 60 blocks". |
| Details | A workspace row carries the prior and next value (`from`/`to`) in `details` | "Renamed from X to Y" is what a reader wants, and it is what a revert applies. |
| Target ids are values | `workspace_id` is a plain text column with no foreign key; a deleted workspace's rows stay readable | The history outlives what it describes, so a delete cannot erase the record of it. |
| One writer per change | The workspace store writes its row inside the change's transaction; the document room owner writes its row inside the snapshot transaction; the kernel writes the generic row for every other call | One change, one row, committed with the change it describes. A crash cannot leave content without its row. |
| Kernel suppression | A capability that declares `ownerRecordsChange` does not get the kernel's success row; a refusal still gets one | The store or the room is the only writer that can name the actor and the prior value, so the kernel must not write a second row for a committed change. |
| Workspace change | `create`, `update`, `archive` and `restore` pass an audit subject to the store; a field that already holds the asked value writes no row | The capability row is the change row; a no-op is not a change. |
| Content change | A person's typing is debounced to 5 seconds after the last update (30 seconds of continuous editing) and the room owner writes one row per actor in that window; an explicit save writes `DOC_SAVED`; a server apply writes one row from its request key | A burst is one change, two people are two changes, and a replay applies and records nothing. |
| Net-zero | A block inserted and removed again in one window writes no row | Nothing changed, so the log says nothing. |
| Attribution | A person's row names the user in the room connection's context; an agent's row names the run and the requester from the apply request | The room owner is the only writer that sees both the content and who changed it. |
| No outbox yet | The document room owner and the audit recorder share Postgres, so the snapshot and its rows commit in one transaction | The outbox in the ticket is only needed when the recorder runs in another process; this deployment does not need a dispatcher, and one transaction is stronger. |
| Same permission rule | A content commit is authorized by the room token; recording does not re-check permission | The log is a shadow, not a gate. A revert is a new write and is authorized. |

## What is deferred

- **History views and revert.** The rows and the prior values are stored so a
  history page and `revertChange` can read them. The pages and the Keep/Revert
  actions are #80, #170 and #186; this slice does not add a UI. The rule they
  follow is the revision below.
- **Publishing a content commit.** A capability's declared changes already
  publish after `invoke`. A content commit does not pass through `invoke`, so
  its announcement is #104's, which publishes what these rows record.
- **Stage neighbours.** v2 has stages but no ordered column: the board's
  `moveWorkspace` and its `position` are not implemented yet. A `STAGE_MOVED` row
  carries `from` and `to`; when the move lands, it writes `previousId` and
  `nextId` in the same row.
- **Canvas content rows.** Canvas writes are recorded as capability rows with
  the canvas surface and their target. A person's tldraw commits and the
  per-shape summary belong to #49, where a canvas save moves the workspace's
  last activity.
- **An outbox and dispatcher.** Adopt them when the recorder stops sharing the
  content writer's Postgres.

## Revision 2026-12-13: undoing a change is a revert

A person undoes a change from these rows, not from a snapshot browser. Restore
and revert are one idea: the newest change on a surface is undone first, and
the log is what says what it was.

| Area | Decision | Why |
| --- | --- | --- |
| The source | A revert reads the same rows the history page lists. There is no snapshot store and no second timeline. | The log already states who changed what; a snapshot would be a second copy that can disagree. |
| The reach | One row, or a selection of them, is reverted newest first, over the last hundred changes on each surface, with no time limit. | A fixed window would hide the row the person wants; a hundred is what each surface keeps revertible. |
| What is written | A revert keeps the change's own kind and carries a marker that names the row it undoes, rather than adding a `REVERTED` kind. | A renamed workspace that is reverted reads as a rename again, and one kind answers "what happened" in both directions. |
| Revertibility | Every commit records enough for a closed change to be undone, so a write that already finished can still be reverted. | A change the log can read but not undo is a history a person cannot act on. |
| The agent | A revert is agent-callable and always approved, like the change it undoes. | Undoing is a write, and a model that mishears which change to undo must not erase one. |

## Consequences

- `workspace_update` and its peers pass an audit subject, so every caller that
  writes a workspace names the actor once; the store writes the row in the same
  transaction as the field change.
- A document or canvas capability declares its surface once, through
  `defineDocCapability` or `defineCanvasCapability`, so a new declaration does
  not repeat it.
- A capability that writes a surface declares `ownerRecordsChange`, and its
  success writes one row from the surface's writer; its refusal still writes the
  kernel's row.
- The index read joins the person on `coalesce(actor_user_id,
  requested_by_user_id)`, so an agent-created workspace still says who asked.
- A migration backfills `organization_id` from the workspace and drops the cascading
  foreign key; existing rows keep their kind in upper case.
