# Ubiquitous Language

Status: living document
Date: 2026-11-18

The words we use to talk about this product. One word, one meaning, and one
context that owns it. The same words appear in the interface, in the agent's
instructions, in the architecture record and in the code.

This is a vocabulary, not a specification and not a data dictionary. A
definition says what a word means and which rule it carries; the rule itself
lives in the code of the owning context. Module, layer, field and protocol names
are how we build, not how we talk about the domain, and they belong to
[docs/architecture](docs/architecture/module-boundaries.md). The vocabulary of
operations — a capability, its refusal, the answer an agent is given — is defined in
[docs/architecture/capabilities.md](docs/architecture/capabilities.md).

Add a term here before using it in code, and refine the definition when the
understanding changes. Two words for one concept, or one word with two meanings,
is a defect.

## Identity and tenancy

| Term             | Definition                                                                                                                                                 | Owner          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| person           | A signed-in human, the row the schema calls `user`. The agent acts on a person's behalf but is never that person.                                          | `apps/web` |
| session          | The row that makes a cookie authenticate. It names the person and their active organization; signing out deletes it, so a copied cookie is useless afterwards. The cookie is a lookup key, never a bearer credential. | `apps/web` |
| actor            | Who a capability call acts as: a signed-in person in one organization with their membership id, or the agent on a person's behalf with the requester's membership id. It is resolved from the session on the server, never read from a body, query or header. | `packages/contracts` |
| revoked membership | A membership whose `revoked_at` is set. It holds no seat, grants no authority and keeps the spend it made. | `packages/db` |
| personal organization | The one-person organization every person gets. Its id is the person's, it holds one owner membership, and it is never shared, listed or counted as an owned organization. When no shared organization is active, it is the scope a request acts in. | `packages/db` |
| active organization   | The organization the session is acting as. Switching it changes the session only; no row moves between organizations.                                                | `apps/web` |
| invitation       | A pending offer to one email address to join an organization with a role. Accepting is the invited person's own act and happens once, and only with a verified address; a spent or expired invitation is refused. | `apps/web` |
| verified address | An address the person proved they can read by following the link sent to it. Only a verified address can accept an invitation, because registering an address is not owning it. | `apps/web` |
| profile | The person's own display name and picture, read and changed only by that person. A change renames the author line, the audit rows and the agent's attribution, because those read the person row rather than a copy of the string. | `apps/web` |
| preferences | The person's own theme, time zone, read-aloud switch and voice. They follow the person to every device, and `system` follows the operating system. | `apps/web` |
| picture | An image on a person or on a shared organization. The image types are the media allow-list's, and the fallback is initials. A person's picture is not a workspace file. | `packages/capabilities` |
| organization switcher | The shell's one list of every organization the person belongs to, with their role, inside the header's organization menu. Switching re-scopes the session; the last organization used is kept. | `apps/web` |
| attempt budget | The attempts one action allows one key — an address or an IP — inside a sliding window. It lives in Redis under the action and the key, so every web instance reads one budget; a refusal names the wait. | `apps/web` |
| identity token | A short-lived Ed25519-signed JWT minted by the auth service that names the person, the organization and the membership they act in — never a role. `@v2/identity` verifies it against the published JWKS and turns it into the same `actor` a session produces, so a process without a session store can authorize a call. | `packages/identity` |

## Organizations

| Term              | Definition                                                                                                         | Owner               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------- |
| organization      | The shared tenancy and paying scope: members, invitations, a slug and at most one subscription. A personal organization is the other kind. Read from the session, never from a body, a form field or the model. | `lib/organizations` |
| member            | A person's membership in one organization, with a role. A removed member keeps the row with `revoked_at` set.       | `lib/organizations` |
| role              | `owner`, `admin` or `member`. Owners and admins invite, remove, change roles and pay; only an owner grants the owner role or renames the organization, and nobody edits their own role. | `packages/capabilities` |
| invitation        | A time-limited offer to an email address to join with a role. The emailed link states a 48 hour expiry.            | `lib/organizations` |
| organization slug | The organization's opaque address in every URL: a UUID minted at creation, never derived from its name and never edited. | `apps/web` |
| owned organization | An organization whose membership row for the person carries the `owner` role. A person may own one; a membership in somebody else's organization is not an owned organization and does not count towards the cap. | `apps/web` |
| seat              | One member counted on a per-member plan; accepting an invitation or removing a member re-syncs the count.          | `lib/billing`       |

## Workspace

| Term             | Definition                                                                                                                                                                                                    | Owner           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| workspace        | The unit of work in an organization: a name, a description, a status, at most one document, at most one canvas, and its agent history.                                                                             | `lib/workspace` |
| workspace status | Where the work stands: `PLANNING`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`. Archiving is not a status; an archived workspace keeps the one it had.                                                                 | `lib/workspace` |
| board            | The stage columns on `/workspaces`: every non-archived workspace of the active organization, placed by status and ordered inside its column.                                                                       | `lib/workspace` |
| column           | One status on the board. Fixed and always shown, so an empty stage is information rather than absence.                                                                                                        | `lib/workspace` |
| position         | A workspace's place inside its column, ascending. Only a move writes it, and a value means something only relative to its neighbours.                                                                         | `lib/workspace` |
| workspace access | A workspace and the person's relationship to it: personal or organization, the organization, and their role there.                                                                                            | `lib/workspace` |
| archive          | The reversible removal: hides a workspace from the dashboard, frees its plan slot, and keeps its content and history for a restore.                                                                           | `lib/workspace` |
| include archived | Whether a workspace list also reads archived rows. Off by default, so the reader drops every row with an `archivedAt` stamp.                                                                                                                             | `packages/capabilities` |
| restore          | Clearing the archive, undoing the person's own archive. The agent may restore.                                                                                                                                | `lib/workspace` |
| delete           | Permanent removal of an archived workspace and everything under it. Only an archived workspace can be deleted, so one request cannot erase live work.                                                         | `lib/workspace` |
| workspace limit  | The number of non-archived workspaces an organization may hold on a plan, checked under a lock so two creates cannot take the last slot.                                                                           | `lib/workspace` |
| activity         | One recorded state change of a workspace on one of its surfaces: the kind, the actor, the time and what changed. Append-only.                                                                                 | `lib/workspace` |
| activity kind    | The named change: created, renamed, described, stage moved, archived, restored, doc saved, canvas saved.                                                                                                      | `lib/workspace` |
| actor            | Who performed an activity: a person, or the agent acting on a person's behalf, which records that person as the requester.                                                                                    | `lib/workspace` |
| last activity    | A workspace's newest activity, counting the rows for its document and canvas. What a card shows.                                                                                                              | `lib/workspace` |
| workspace card   | The one rendering of a workspace in a grid: name, description, creator, the timestamp its state shows, and an overflow menu of the operations that state allows. A board card leaves the stage to its column. | `lib/workspace` |

## Shell and index (v2)

| Term            | Definition                                                                                                                                                    | Owner                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| shell           | The one signed-in layout: the header, the primary navigation, the organization and the person. Every signed-in page renders its content inside it and never restates it. | `apps/web`             |
| navigation      | The shell's destinations plus the sections inside settings, filtered by the same `can()` rule the capabilities enforce.                                       | `apps/web`             |
| workspaces index | `/workspaces`: every non-archived workspace of the active organization, newest activity first, with its stage, surfaces and preview.                               | `apps/web`             |
| stage           | Where a workspace's work stands, stored as `workspace.status`; labels are presentation.                                                                       | `packages/db`          |
| preview         | The workspace's description, as the index card states it and the search reads besides the name.                                                                | `packages/db`          |
| last activity   | The newest `workspace_activity` row of a workspace; the index falls back to the row's update time when none is recorded.                                       | `packages/capabilities` |
| touched by      | The person the newest activity names, or nothing when the row records the organization.                                                                            | `packages/capabilities` |

## Content surfaces

| Term            | Definition                                                                                                                                              | Owner           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| content surface | One of a workspace's two content containers, `doc` or `canvas`. Every workspace has both from creation; each holds at most one document or canvas, and neither has a name, status or description of its own. | `lib/workspace` |
| share link | The one opaque, revocable link that opens a workspace's document and canvas read-only at `/share/<token>` without a session. It names its creator, never grants a write, and is deleted by revoke, archive and delete. The agent never receives its token. | `packages/capabilities` |
| share permission | The `share` level of a workspace permission, between `view` and `edit`. A person who can edit holds it; it authorizes minting and revoking the workspace's share link. | `packages/contracts` |
| document        | The workspace's text surface. Its Yjs state is authoritative and the stored content is that state's projection.                                         | `lib/collab`    |
| canvas          | The workspace's shapes surface.                                                                                                                         | `lib/collab`    |
| arrow binding   | A tldraw record that attaches one arrow end to a shape, so the arrow follows the shape instead of floating over it. Its id is the arrow and the end.       | `lib/collab`    |
| intent          | What a model or a person asks a canvas to do, in focused shapes rather than tldraw records: one verb and its payload. The room turns it into records.          | `packages/contracts` |
| verb            | One canvas operation: `create`, `update`, `delete`, `read`, `label`, `move`, `place`, `align`, `stack` or `distribute`. One verb per call, one transaction.    | `packages/capabilities` |
| action          | The records one verb writes, named by the replay key: the shapes and bindings to put, the ids to remove. The unit a board applies and acks.                    | `apps/collab`   |
| records         | The full tldraw shape and binding records a verb produces, built by the room with every prop and `meta` filled. The browser applies them; it never builds them. | `apps/collab`   |
| applied         | The revision an action produced and the room recorded, so a retry applies nothing.                                                                               | `packages/db`   |
| acked           | The open board's confirmation that it applied an action at a given revision. A missing ack is reported, never assumed.                                          | `apps/web`      |
| presence        | How many boards are connected to a canvas room, counted from the canvas service's own sockets. It chooses who applies; it is not a people list.                 | `apps/collab`   |
| canvas board    | One open tldraw client connected to a canvas room. Distinct from the workspace board above, which is the stage columns on `/workspaces`.                        | `apps/web`      |
| plan            | On the canvas, removed: a canvas call is one verb, not a batch validated ahead of writing. Not the agent's plan, which is the `update_plan` tool call in the assistant message. | —               |
| snapshot        | A read-only view of a live surface: workspace, surface, revision marker, content. Never raw Yjs bytes.                                                  | `lib/collab`    |
| surface export  | Turning one surface into a downloadable file, gated by the plan's `pdfExport` capability. A document export reads the rich document projection on the server and writes a PDF from the stored snapshot with no open tab. A canvas export asks the capability for the file facts, then renders the open editor's shapes as an SVG through tldraw's own SVG export in the browser. Each file contains only its own surface, names the workspace and names an archived workspace as archived. | `packages/capabilities` |
| mutation        | One semantic intent such as adding a shape, applied in a single Yjs transaction. Never a whole-document replacement, so concurrent human edits survive. | `lib/collab`    |
| block           | One top-level unit of a document, addressed by a stable identity that survives edits above and below it. Operations name a block id, never an offset. | `apps/collab`   |
| operation key   | The request key — one string, which an agent composes from its run id and operation key (`runId_opKey`) and a person sends as a request id — recorded inside the document with the blocks it wrote. A replay applies nothing and returns the current revision. | `apps/collab`   |
| revision        | The document's own content revision: advanced once per quiet period of content changes, and immediately on a save, stored with the Yjs state. Compare it; do not parse it as a row count. | `apps/collab`   |
| save            | Writing the room's current Yjs state to its snapshot now, counting any change the revision debounce has not counted yet. The revision the save answers is already durable. | `apps/collab`   |

## Media

| Term          | Definition                                                                                                                                                                               | Owner                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| media         | A stored image: its row in Postgres plus its bytes in object storage. Scoped to the organization it was uploaded into, which is what decides who may read it; only its uploader may delete it. | `packages/capabilities` |
| media row     | The record a read or a delete is answered from: id, uploader, organization, declared content type, byte size and storage key. The bytes never enter the database.                              | `packages/db`           |
| media storage port | The object store as a capability sees it: put a bounded blob under a key, read it back, drop it. The adapter owns the protocol; nothing above it names a URL or a bucket.            | `packages/contracts`    |
| absent port | The stand-in the kernel puts in a call context for a gateway its caller did not supply. Reaching it throws, so a handler that needs a gateway its caller lacks fails loudly instead of reading `undefined`. A caller may pass a partial context, and a gateway given as `undefined` counts as left out. | `packages/capabilities` |
| storage key   | The name a media object is stored under in the bucket, minted with the media id. Never shown to a browser; a reader asks the app for the file by its media id instead.                    | `packages/capabilities` |
| media bucket  | The private bucket every media object is written into, created once with `pnpm media:bucket`. An app without it answers 503 rather than writing a row it cannot read back.               | `packages/config`       |

## Help

| Term         | Definition                                                                                                                                                                                                                                                                          | Owner                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| passage      | One indexed window of a help page section: its title, text, source url and similarity score. The search result carries passages, never authority to act, and a passage cannot approve a change.                                                                                    | `apps/agent`            |
| help_search  | The read capability that finds the passages closest to a question, returning at most five above the similarity floor, or an empty list when all are below it. Its pages are product guidance, not a replacement for a fixed answer.                                                | `packages/capabilities` |

## Billing and plans

| Term            | Definition                                                                                                                                                                                 | Owner         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| plan            | A catalog entry: name, audience, price, included credits, seats and features. `team` is the name of a plan, never a second word for an organization. | `packages/capabilities` |
| plan catalog    | The module of plan facts a surface reads instead of copying a number: `packages/capabilities/src/billing/plans.ts`, read by the landing page, the Billing section, checkout and the entitlement rules. | `packages/capabilities` |
| plan limit      | A counted number a plan allows: the seats it includes, and agent credits per month. | `packages/capabilities` |
| entitlement     | What one billing owner pays for right now: its plan, seats and period. One row keyed by `(owner_type, owner_id)`; a paid one applies until its period end and only a verified webhook writes it. It states the allowance; the usage row records the use. | `packages/capabilities` |
| default plan    | The free plan granted to a person or an organization the moment it is created, by `grant_default_plan`; the backfill gives the same plan to the rows that predate it. | `packages/db` |
| subscription    | Our mirror of one Stripe subscription, one row per billing owner. Active, trialing and past due grant the plan; a cancelled one keeps the period already paid for and its row. | `packages/db` |
| billing owner   | Who pays: a person or an organization, by that owner's id. A person's own plan and each organization's plan are independent rows. | `packages/capabilities` |
| seat            | One person a plan is bought for, and the holder of that plan's whole credit allowance. A checkout counts the organization's active members and refuses fewer, naming the number. | `packages/capabilities` |
| usage window    | The period a count belongs to: a subscriber's provider period, otherwise the UTC calendar month. | `packages/capabilities` |
| credit          | A thousand tokens of agent work. One person's allowance, that person's used and reserved figures and every charge are counted in credits, never in prompts. | `packages/capabilities` |
| credit usage    | One row per membership and period: what that membership used and reserved. The row follows the seat, so a removed member keeps their spend and the bill. | `packages/db` |
| credit reservation | The grant one live run holds against its spender's allowance, keyed by the run id. It is taken under a lock on the payer's entitlement, so two runs starting together cannot both spend the last grant. | `packages/db` |
| settlement      | Ending a run's reservation: the row moves to `settled` once, with what the run consumed. Every exit settles; a killed run is reconciled by settlement too. | `packages/capabilities` |
| run budget      | What a run may use now: limit, used, reserved, remaining, the grant a run reserves, the period end and the upgrade path. The chat composer and the billing page read the same figures. | `packages/capabilities` |
| plan change     | Repricing the existing subscription instead of opening a second one, prorated onto the next invoice. In this slice a live subscription is changed through the provider's portal, not a second checkout. | `packages/capabilities` |
| plan hand-off   | The chosen plan's id carried in `?plan=` from the landing page through sign-up to the Billing section, which marks that plan's card and opens its checkout. | `apps/web` |
| landing page    | The public `/` a signed-out visitor reads: hero, how it works, the surfaces, plans, closing call to action and footer. A signed-in visit redirects to the dashboard instead. | `apps/web` |

## Agent thread

| Term               | Definition                                                                                                                                                                                                                                                                                                    | Owner    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| agent              | The model participant. It acts as its own actor on behalf of the requester and never chooses the person, organization or workspace it writes to.                                                                                                                                                                   | `lib/ai` |
| prompt             | One accepted request to the agent: the billing unit and the execution unit in one row, from queued through running and awaiting approval to completed, failed or cancelled. A refused request records nothing. The architecture records still call this execution a run; it is this row, not a second record. | `lib/ai` |
| turn               | A prompt together with the messages it produced, as the thread reads it. The tip is a conversation's newest live prompt, and only a failed tip can be retried.                                                                                                                                                | `lib/ai` |
| plan               | The steps one turn intends to take: a short title and an ordered list of `{ title, status }` steps, set and updated by the model through the `update_plan` tool. Status is `done`, `running` or `pending`, with at most one step running. Not a billing plan or a canvas batch. | `apps/agent` |
| plan step          | One step of a turn's plan with its own status. The model marks a step running when it starts and done when it finishes by calling `update_plan` again. | `apps/agent` |
| update plan        | The internal `update_plan` tool the model calls to set or replace a turn's plan and its step statuses. It is registered as an internal tool beside the capabilities; its call and result are normal transcript and stream parts, and the panel reads the newest valid call in the turn and hides its raw tool row. | `apps/agent` |
| reason             | The visible model call, run by `reason`, that works the turn with the tool catalogue and `update_plan` bound; its text, reasoning, tool calls and results stream to the panel. | `apps/agent` |
| conversation       | The stored container a person's prompts belong to, in one organization: personal or organization, and never shared with a teammate. In v2 this is the chat thread, whose id is the checkpoint's `thread_id`.                                                                                                            | `lib/ai` |
| chat thread        | One membership's chat: a `chat_thread` row holding its owning membership (`member_id`), workspace context, title, last activity and archive state. Its id is the checkpoint's `thread_id`; the messages are never a second table.                                                                              | `packages/db` |
| thread context     | The workspace a chat was started about, or none. A hint for the run, never a permission and never a foreign key: archiving or deleting the workspace leaves the chat untouched.                                                                                                                               | `packages/db` |
| thread title       | The name a chat carries. A new chat starts as "New chat", takes the first line of its first accepted message once, is named once by the model after the first turn, and can be renamed by its person or by the agent; a rename changes nothing else.                                                          | `packages/capabilities` |
| generated thread title | A chat the model has named, on its first answered turn. The model writes the title the same way a person's rename does, so nothing records who wrote it: the model's name replaces an earlier rename and a later rename stays.                                              | `packages/db` |
| title endpoint     | The model that names a thread. The organization's `title` secret is its own provider, URL, model and key; otherwise the deployment selects one by `TITLE_AI_PROVIDER` and `TITLE_AI_MODEL`. Without either the run's model names the thread; with no model at all no name is asked for. | `apps/agent` |
| last activity      | The time a chat was last used: when a turn was opened. A rename, archive or restore never changes it.                                                                                                                                                                                                         | `packages/db` |
| LLM usage event    | One append-only row per model call: organization, member, conversation, run, message, use case (`chat` or `title`), provider, model, model source, token counts, cached tokens, latency, status and error reason. It records tokens, never cost, and a failed call writes a row too with the provider message cut to 300 characters and the key removed. | `packages/db` |
| model source       | Where the model call's provider, URL, model and key came from: `organization` for a row in `organization_secret`, or `deployment` for the deployment's environment. A failure on an organization source writes `last_failure_reason` and `last_failed_at` on that use case's secret row; a deployment failure writes none. | `apps/agent` |
| archived thread    | A chat hidden from the active history, kept readable and restorable for thirty days and then removed with its checkpoint.                                                                                                                                                                                     | `packages/capabilities` |
| chat actions       | The header control beside a chat's title that offers New chat, Rename, Archive and Delete. The agent's answers send a person here because it cannot manage the conversation it runs in, except for renaming its own thread.                                                                     | `apps/web` |
| prompt queue       | One chat's ordered list of text prompts waiting to be sent as ordinary turns, stored in Postgres, at most ten items of 1–32,000 characters each. Only the open chat drains it; archive, delete and branch drop it, and edit and retry keep it. | `packages/capabilities` |
| queue paused       | Whether a chat's queue runs. A queue loaded from the server opens paused, and stop, error or an interrupted turn pauses a non-empty queue; only Resume starts it again, while Send now keeps the queue's state. | `packages/capabilities` |
| chat message actions | The controls under one message: copy, read aloud, and the actions that belong to its role. A prompt offers Edit; the newest failed reply offers Retry; every message offers Branch.                                                                                                                          | `apps/web` |
| chat panel         | The one conversation component on the dashboard, the board and a workspace's split view. It renders the person's whole chat history, and the surface's context only says what the next run acts on. Its state lives above the routes, so navigation keeps the draft, the stream and the selected chat. | `apps/web` |
| surface context    | What a chat panel's surface gives the next run: the workspace the person is looking at, or none on the dashboard and the board. It is never an owner of a thread and never filters the history.                                                                                                                  | `apps/web` |
| conversation title | The name a conversation carries: derived from its first prompt when the row is created, then replaced once by a generated one. Never empty, never a route or an id.                                                                                                                                           | `lib/ai` |
| thread             | The live messages of one conversation, with superseded prompts filtered out. A view over stored rows, never a table of its own.                                                                                                                                                                               | `lib/ai` |
| message            | One stored chat row: system, user or assistant. Tool calls and results are parts of an assistant message, so there is no tool role.                                                                                                                                                                           | `lib/ai` |
| approval           | A capability's declaration that an agent call waits for a person, one of `destructive` (removes what cannot be restored) or `always` (reversible but must not happen silently). The declaration is the only source of approval, and only a capability the agent acts through declares one. | `packages/capabilities` |
| approval card      | The kit's `Tool` approval drawn inside the row of a parked agent call: the tool, the capability's own description and the call's arguments. The model writes none of it.                                                                                                                                  | `apps/web` |
| parked             | The state of a gated agent call between its interrupt and its answer: a suspended graph step in the checkpoint, with the run `awaiting_approval`. A parked call has no row; the checkpoint holds its description, and a reload rebuilds it. Any process can resume it.                                 | `apps/agent` |
| approval decision  | The record of a person's answer to one parked call: which call, `approved` or `rejected`, who answered it, their note and when. Keyed by `(run_id, tool_call_id)`, written once, and the only approval fact the checkpoint cannot hold.                                                                            | `apps/agent` |
| superseded         | Marked, never deleted, on a prompt or a message: invisible to the thread and the model, still counted by the allowance, still readable to an operator.                                                                                                                                                        | `lib/ai` |
| retry              | Re-running a chat's newest reply when its run failed and the prompt text is unchanged. The failed run row is reused, so the outage is not charged twice and the transcript keeps one turn.                                                                                                                   | `apps/agent` |
| rewind             | An edited prompt that replaces the branch point and everything after it. The checkpoint is truncated before the prompt and the edited text opens a new run; the replaced run rows stay as history.                                                                                                            | `apps/agent` |
| branch             | A new chat holding a checkpoint copy of another's turns through a chosen message, with `branched_from_id` and `branched_from_message_id` on the row. Copies are history: they open no run, are not counted, and cannot be edited.                                                                             | `packages/capabilities` |

## Live updates

| Term           | Definition                                                                                                                                                                             | Owner              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| change         | One dataset a successful call changed, named by a key and a scope. Declared by the capability that made the change, published by the kernel, never by the page.                        | `lib/capabilities` |
| change key     | The name of a dataset the interface shows: one of the coarse keys (`workspaces`, `conversations`, `organization`, `settings`) or a per-resource key such as `workspace:<id>`.               | `lib/shared`       |
| change scope   | Who may be told: `person` for the caller, `organization` for everyone in the active organization, which is the caller alone when the organization is personal.                                        | `lib/shared`       |
| change topic   | The Realtime channel a change travels on: `app:user:<id>` or `app:org:<id>`. A browser may read only the topics its session owns.                                                      | `lib/shared`       |
| broadcast      | The at-most-once delivery of a change over a private Realtime channel. A hint to re-read, so a lost message costs freshness and never truth.                                           | `lib/capabilities` |
| change outbox  | One row written in the same transaction as a document commit: the surface, transaction id, topic and change keys. Unique per `(surface, transaction_id)` and never content.         | `packages/db`      |
| dispatcher     | The `apps/collab` loop that delivers pending change outbox rows to Realtime and acknowledges them, retrying failures until acknowledged.                                              | `apps/collab`      |
| realtime token | The short-lived JWT the browser shows Realtime, minted from the session and signed with the stack's secret. It carries the person as `sub`, and RLS decides what that person may read. | `lib/identity`     |

## Audit

| Term             | Definition                                                                                                                                                                                                                                                              | Owner                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| audit row        | One append-only row in `workspace_activity`: what happened, on which surface, to which target, by which actor, with what outcome and how long it took. Capability calls, workspace changes and content commits share the shape; no row stores content or an input payload. | `packages/db` |
| audit surface    | `WORKSPACE`, `DOC` or `CANVAS`: what the row happened on. A workspace row names its lifecycle change as the kind; a content row names `DOC_EDITED`, `DOC_SAVED`, `CANVAS_EDITED` or `CANVAS_SAVED`; a capability row names the capability. | `packages/contracts` |
| audit outcome    | `SUCCEEDED`, `REFUSED`, `INVALID_INPUT`, `NOT_FOUND` or `FAILED`. Every call writes one, so a refusal is as visible as a success. | `packages/contracts` |
| input hash       | A SHA-256 of the input, stored instead of the input. Two equal inputs hash the same; the log cannot be replayed from it. | `packages/db` |
| change summary   | The counts a content row carries (`added`, `modified`, `removed`), at most 50 block or shape ids and the full total. | `packages/contracts` |
| records its own change | A capability declaration that its successful write is recorded by the store or the room owner, not by the kernel. A refusal is still the kernel's row. | `packages/capabilities` |
| content commit   | Writing a document or canvas snapshot together with its audit row in one transaction; a document commit also writes its outbox row. A commit lands 5 seconds after the last update, 30 seconds into continuous editing, or on an explicit save. | `apps/collab` |

## Testing

| Term             | Definition                                                                                                                                                                                                                                             | Owner                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| static check     | Format, lint, types and the workspace rules. It needs no service and runs beside the unit layer, not after it.                                                                                                                                         | `packages/config`      |
| unit test        | One module or package in memory, `*.test.ts`, needing no Postgres, Redis or browser.                                                                                                                                                                  | `packages/config`      |
| integration test | A package against real Postgres or Redis, or a started process without a browser, `*.spec.ts`. It declares the service it needs where it runs.                                                                                                        | `packages/db`          |
| end-to-end test  | A person's flow through the built web app, the built collab service, the agent stub and the full stack, driven by Playwright.                                                                                                                          | `apps/web`             |
| stack smoke      | `pnpm stack:check`: the gateway answers REST, Storage and Realtime, and the policies refuse what they must. It proves the stack, not a flow.                                                                                                          | `packages/config`      |
| boundary suite   | A static test that reads every package's files and manifests to assert one dependency rule. It lives in the package that rule protects, so a failure names the owner.                                                                                  | `packages/config`      |

## Platform layers

| Term       | Definition                                                                                                                                                                                                                                                                                                | Owner                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| room owner | The one process allowed to hold a content surface's CRDT and to apply writes to it. Everything reads and writes content through `RoomOwnerPort`; no query updates a body. A second instance holding the same room is a defect, not a race to resolve.                                                     | `packages/contracts`   |
| capability | One semantic operation: a name, a description, an input schema, an optional `approval`, an `authorize` step that returns a prepared call carrying the row it authorized, a handler and the datasets it changes. Its name uses underscores (`doc_read`), never dots, so it is also the tool name the model reads. A person's click and an agent's tool call invoke the same record. A capability that names changes is a write; one that names none is a read. | `packages/capabilities` |
| port | One interface a capability reads or writes through: the workspace reader, the room owner, the organization gateway, the person gateway, the billing gateway, the chat thread reader, media storage, media rows or the audit recorder. A capability receives the whole call context and reads the ports it needs. | `packages/capabilities` |
| prepared call | The authorizer's answer: the parsed input together with the row it loaded. `invoke` runs the handler with both and does not authorize again. A refusal is the other possible answer. | `packages/capabilities` |
| outcome | One shared result shape: `{ ok: true }` with the payload, or `{ ok: false }` with the data that explains the refusal. Capability results, room lease claims and renewals, and agent tool results use it. HTTP responses keep the status code as the discriminant. | `packages/contracts` |
| room token | A short-lived claim minted by the app naming the actor, room, organization and permission. The room owner verifies it and re-checks membership at apply time, because a run outlives a membership.                                                                                                             | `apps/web`             |
| room lease | The exclusive claim an instance of a room owner holds on one room, with an expiry. A second instance refuses the room and names the holder; an expired lease is the only way to take it over.                                                                                                             | `apps/collab`          |
| canvas room state store | The four operations a canvas room owner keeps on one room's bookkeeping: read, apply, ack and revoke. The owner holds this port, never a database client; the SQLite adapter is in `packages/db` and a test store is in `apps/collab` test support.                                                       | `packages/db`          |

## Live changes

| Term        | Definition                                                                                                                                                                                            | Owner                   |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| change      | The declared fact that a dataset a page shows differs after a successful write. It is a key and a scope, never a row, so it can be late but cannot be wrong.                                           | `packages/contracts`    |
| change key  | The dataset a page names and re-reads: `workspaces`, `organization`, or one workspace's own `workspace:<id>`. Not a route.                                                                             | `packages/contracts`    |
| change scope| `person` or `organization`. It decides the topic; the publisher never chooses one from a body, a query or a header.                                                                                         | `packages/contracts`    |
| topic       | The private Realtime channel a change is published on: `app:user:<personId>` or `app:org:<organizationId>`. A personal organization uses the organization topic.                                                      | `apps/web`              |
| publication | Handing a write's changes to the gateway. It is scheduled after the response, at most once, and its failure is logged rather than raised.                                                              | `apps/web`              |
| delivery    | Realtime handing a publication to a joined socket. It can fail, so every reaction re-reads through the app's own authorization.                                                                        | `apps/web`              |

## Agent runs

| Term             | Definition                                                                                                                                                       | Owner                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| run              | One turn of an agent conversation: a `agent_run` row keyed by `(conversation_id, message_id)`. It owns who asked, the lease, token usage and the terminal status. | `packages/db`              |
| conversation     | The transcript's identity: `user:<userId>`, the same conversation on every page. Chosen by the app. It is the LangGraph `thread_id`, never a row of its own. The workspace belongs to the turn, not to the conversation: a run records the workspace its page sent, or none from the dashboard. | `apps/web`                 |
| checkpoint       | The LangGraph state that holds the transcript, in the checkpointer's own schema. One copy, written only by the agent service.                                    | `apps/agent`               |
| lease            | The `(lease_holder, lease_expires_at)` pair that says which process may advance a run. Liveness is a database fact, so a rolling deploy needs no registry.       | `packages/db`              |
| interrupted      | The reaper's terminal status for a run whose lease expired. It is distinct from `stopped` (a person) and `aborted` (authority was lost).                        | `packages/db`              |
| run field        | The input a run fills in for a capability rather than the model: `idempotencyKey` (`(runId, tool-call id)`). One convention in the kernel, never declared per capability, and stripped from every model schema. A tool's `workspaceId` is not one: the model passes it, and the prompt names the workspace a run is in. | `packages/capabilities` |
| agent answer     | The words the agent returns instead of acting, for a capability that is not its to perform: why it cannot, the page and control that can, and the route the person opens. Held in code beside the capabilities and keyed by their name, never written by the model, and returned as an ordinary refusal from the capability's own `run`. | `packages/capabilities` |
| encrypted key    | An organization's provider API key as it is stored: `v1:<base64(iv \| tag \| ciphertext)>`, encrypted with AES-256-GCM under the master key, with the organization id as associated data. It decrypts only under that key and that organization, and it is never shown to a browser. | `packages/secrets` |
| encryption       | Turning a provider API key into an encrypted key, in code `seal`. The web app encrypts on save. | `packages/secrets` |
| decryption       | Turning an encrypted key back into the plaintext, in code `open`. Only the agent service decrypts one, and a value that does not decrypt is an error that names no key material. | `packages/secrets` |
| master key       | `MODEL_KEY_KEK`: the 32-byte key the deployment keeps in its environment and never in the database. Unset, an encryption or a decryption is refused, and the rest of the app runs. | `packages/config` |
| organization secret | One use case's provider, base URL, model name, encrypted key and masked key value that an organization brings for the agent, in one `organization_secret` row keyed by `(organization_id, use_case)` where `use_case` is `chat` or `title`. An organization without a secret for a use case uses the deployment's model for it. | `packages/db` |
| masked key value | The last four characters of an organization's provider API key, `••••1234`, stored beside the encrypted key when the key is saved. It is the only key material a browser sees, and an empty key field keeps the stored key. | `packages/db` |
| model capacity   | The context window, token rate and step count a provider allows. The agent does not reshape its schemas, prompts or history to fit one: whoever supplies the model supplies one that can carry the app, and a refusal becomes the run's own reason. | `apps/agent`               |
| page             | The rows one read returns. `workspace_list`, `doc_read` and `canvas_read` answer with a page, a `nextCursor` for the rest and a `total`; a cursor continues from the row it names, not from an offset, so a change between calls does not shift the rest. | `packages/capabilities`    |
| awaiting approval | The run's status while a declared approval waits for its person. The lease is released, so a restarted process resumes the same checkpoint, and the conversation is free for another turn. | `packages/db`              |

## Distinctions that carry rules

- **Person, organization, membership.** A person is a human. An organization is the
  tenancy and paying scope, either shared or personal. A personal organization is
  the one-person kind every person gets; a membership is a person's live row in an
  organization and carries their role.
- **Prompt, turn, message.** A prompt is one accepted request and one billed
  unit. A turn is that prompt with the messages it produced, as the person reads
  it. A message is one stored chat row.
- **Conversation, thread.** A conversation is a stored container. A thread is
  the live view of its messages; there is no thread row to write.
- **Archive, restore, delete.** Archive is reversible and frees the plan slot.
  Restore undoes it. Delete is permanent, and only possible after archiving.
- **Plan, subscription, entitlements.** The plan is catalog data, the
  subscription is mirrored Stripe state, and the entitlements are what the
  organization may do once both resolve.
- **Status, stage.** One value: coded and stored as `status`, labelled "stage"
  in the interface, where each value is a board column.
- **Stage move, workspace edit, activity.** A stage move is one kind of activity,
  which also records renames, descriptions, the archive lifecycle and surface
  saves; an activity is the history row, never a live field of the workspace.
- **Board, latest list, archive.** The board shows non-archived workspaces by
  stage and position. The latest list shows the newest workspaces and surfaces.
  The archive shows what was removed from both.
- **Intent, action, records.** An intent is what the model asked for, in
  focused shapes. An action is the records one verb writes. Records are the
  full tldraw values the board applies. The room is the only place an intent
  becomes records.
- **Board, canvas board.** The board is the stage columns on `/workspaces`. A
  canvas board is one open tldraw client connected to a canvas room.
- **Change, broadcast, refresh.** A change is the declared fact that a dataset
  differs. A broadcast is its delivery, which may be missed. A refresh is the
  page reading the data again, which is what makes the change visible.
- **Derived title, generated title.** The derived title is cut from the first
  prompt and exists immediately. The generated title replaces it once, in the
  background, and is what the conversation keeps.

## Messages

| Term | Definition | Owner |
| --- | --- | --- |
| toast | A short-lived message for a one-time event, such as a success or a background refusal. A success closes after 4 seconds; an error stays until dismissed. | `apps/web` |
| form error | An error tied to a form or one of its fields. It stays inline under the field or the form and never auto-dismisses. | `apps/web` |
| banner | A message for a condition that is still true after a reload or blocks the page until the person acts. It stays until the condition changes. | `apps/web` |

`notification` stays the name for #84 bell rows and is not a toast.
