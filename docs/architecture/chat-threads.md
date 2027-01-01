# Chat threads: a row for identity, a checkpoint for the transcript

Status: accepted · Date: 2026-12-09 · Scope: chat lifecycle (issue #128)

## Context

The agent's transcript lives in the LangGraph checkpoint, keyed by a
`conversationId`. Until this slice that key was derived from the person alone
(`user:<id>`), so a person had exactly one conversation, no name to show, nothing
to list, and no way to start again without carrying the previous task in the
model's context.

A thread must be a stored fact if it is to be listed, renamed, archived and
deleted. It must not become a second transcript: messages stay in the
checkpoint, which the agent service alone writes.

## Decision

| Area | Decision | Why |
| --- | --- | --- |
| Identity | One `chat_thread` row per membership: `member_id` references `member.id`, including the one membership of a personal organization. Its `id` is the checkpoint's `thread_id`. | The membership names the person and organization in one row, and its id stays the same when a removed member is re-invited. A run's `conversation_id`, the checkpoint's `thread_id` and the thread's `id` are the same string. |
| Content | The row carries identity and metadata only: owning membership, workspace context, title, last activity, archive state. No message column. | One owner per fact: the checkpoint owns the transcript, Postgres owns the metadata. |
| Context | `workspace_id` is a nullable hint with no foreign key and no cascade. | A thread is not owned by a workspace. Archiving or deleting a workspace leaves the chat and its checkpoint untouched, and the run still decides what the workspace allows. |
| Title | Created as "New chat"; the first accepted message replaces it once; after the turn settles a model names it once; a person or the agent can rename it. Renaming changes nothing else, including last activity. | A thread exists before it has a message, so its title cannot wait for one. `nameFromFirstMessage` only writes while the title is still the default. The model names only the thread's first answered turn, so no later turn names it and a rename made after it stays. The model's name replaces an earlier rename. |
| Last activity | `updated_at`, advanced when a turn is opened, never by a rename, archive or restore. | The history shows when the conversation was last used, not when its label changed. |
| Archive | `archived_at` plus `deleted_at = now + 30 days`. Restoring clears both. | Archiving is reversible for thirty days, and the deletion date is a stored fact rather than a query's arithmetic. |
| Deletion | The agent service deletes the checkpoint thread first, then the row, and answers 500 without touching the row when the checkpoint delete fails. The thirty-day purge does the same for every due row. | The transcript and the row must not drift apart. Deleting the checkpoint first means a failure leaves both; a row without a checkpoint is never the outcome of a failed attempt. |
| Lifecycle is human-only, but a rename | `chat_thread_create|list|read|archive|restore|delete` answer an agent actor with `AGENT_CALL` from `authorize` and a markdown answer from `run`. `chat_thread_rename` is the exception: an agent may name the thread it answers in. | The agent answers inside a conversation, so it cannot create, list or remove the container it runs in. Its own thread's name is part of the turn it already runs, and a rename is a plain title change. That is an authority limit, not a risk gate, so no approval is involved. |
| Authorization | `can(actor, "thread_read"|"thread_write", { memberId })`: a person acts only as their active membership; an agent acts only as the membership of the run's requester. `authorize` loads the row first and returns it. | One authorization function for people and agents, and a foreign thread is refused as not found rather than confirmed to exist. The membership id makes the thread owner independent of how the organization is named. |
| Title source | The web app derives the first title from the message text, in `threadTitleFromMessage`, and writes it through the store when the thread's first run opens. When the turn settles, the agent service names the thread from the turn's first exchange — the first prompt and the first reply, capped at `TITLE_SOURCE_MAX_LENGTH` — and writes it through the store's title write. | The derived title exists the moment the prompt is accepted, so the history never waits for a model. The model call belongs where the model and the checkpoint are, and it runs after the turn so the derived title is already in the row. |
| Changes | Every write publishes the `threads` key on the person's topic. | A second tab re-reads the history without a second delivery channel. |
| Generated thread title | The model writes a thread's title through the same plain title write a person's rename uses. No column records who wrote the title. | Naming runs only on the first answered turn, so it cannot overwrite a later rename and no equality check or flag is needed. A second source of truth for the title would add a column the history never reads. |
| Title configuration | An organization's `title` secret selects a title provider, URL, model and key of its own; otherwise `TITLE_AI_PROVIDER` and `TITLE_AI_MODEL` select one from the deployment's provider credentials. `TITLE_AI_REASONING_EFFORT` is sent only to a configured title endpoint. Without either the run's model names the thread; with no model at all the job does nothing. A failure, a timeout or an empty reply logs `[ai] titles …` and writes nothing, so the derived title stays. | Naming is cheap work on a cheap endpoint, and a failure must leave the derived title in place rather than break the turn. |

## Flow

1. `POST /api/agent/threads` invokes `chat_thread_create`; the row is written with
   the active membership and, on a workspace page, that workspace as its context.
2. The panel selects the thread and posts `{ threadId, workspaceId, messageId,
   text }` to `/api/agent/turns`.
3. The app invokes `chat_thread_read` to authorize the thread, then opens the run
   with the thread's id as `conversationId`. The run's workspace is the one the
   page sent, else the thread's context.
4. When the thread has no earlier run, the app writes the derived title; otherwise
   it only advances last activity.
5. When a turn settles, the agent service names the thread, unawaited, from the
   checkpoint it just wrote, but only when that checkpoint holds one prompt and
   a reply. It writes the title as a plain rename.
6. `GET /api/agent/thread?threadId=` authorizes the thread and reads its
   checkpoint through the agent service.
7. Rename, archive, restore and delete go through the capabilities. Delete calls
   the agent service, which removes the checkpoint and the row together.
8. The agent service's reaper removes every archived thread whose `deleted_at`
   has passed, checkpoint first and row second.

## What this does not add

- **The one panel on every surface** is recorded in
  [chat-panel-surfaces](chat-panel-surfaces.md). The lifecycle is the row, the
  checkpoint and this management surface; the panel only renders it.
- **Branching from an earlier message** is recorded in
  [chat-message-actions](chat-message-actions.md). A branch copies a checkpoint;
  it does not change how a thread is managed.
- **Sharing a thread with a teammate** is refused by construction: a thread's
  authorization names one membership, not an organization role.

## Consequences

- A person can hold several chats, switch between them, rename one, archive it,
  restore it before the thirty days end, or delete it.
- Deleting the container never leaves one half behind: the failure path keeps the
  row and the transcript together.
- The workspace is context, never ownership: nothing cascades from it, and the
  run still checks every workspace tool against the actor.
- The agent's tool list gains seven capabilities that always answer, and the
  registry stays the one inventory.

## Revision 2026-12-17: a thread list belongs to one organization

`chat_thread_list` scoped only by `userId`, so a person who switched from
personal to an organization (or back) still received threads from the other
organization. The capability now returns `{ userId, organizationId }` from `authorize`,
and `ChatThreadReader.list` and `ThreadStore.listForUser` filter both columns.
A thread id from another organization was already refused by `chat_thread_read`;
the list now matches that boundary.

## Revision 2026-12-17: thread ownership is one membership

Every organization now has a `member` row, personal organizations included, so a thread's
owner is the membership itself rather than the pair of `user_id` and
`organization_id`. `chat_thread` stores `member_id` with a foreign key to `member.id`
and an index on `(member_id, updated_at)`; the old columns and index are gone.
The migration maps every old row through the member row for its person and
organization. When the organization still exists but the person's membership was
removed before member rows were retained, it inserts a revoked member row with
the historical `member_revoked_<organization>_<user>` id, so the thread stays in its
old organization and stays inaccessible rather than moving to the personal organization.
Agent runs whose person or organization no longer exists are removed; a thread that
cannot resolve a membership fails the `NOT NULL` constraint instead of being
rehomed.

`UserActor` and `AgentActor` carry `memberId`. Session resolution reads the live
membership for the active shared organization, or the person's personal
membership when the organization is personal or the shared membership was lost.
`agent_run` stores the requester's `member_id` as well, so the agent actor and
the approval actor name the same membership as the thread they act on.

`ThreadStore` reads and lists by `member_id`; it joins `member` only to scope the
thread's workspace name to the membership's organization. `ChatThreadReader`,
the web and agent gateways, and the capability inputs carry only `memberId`.
The policy checks `actor.memberId === resource.memberId`: people can read and
write their own membership's threads, and an agent can write (not read) the
thread owned by the run's requester membership. Tests cover the policy, session
fallback, store scoping, cascade on person deletion, revoked membership
retention, re-invite continuity, and the migration preserving departed members'
ownership on a revoked row.
