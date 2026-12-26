# The chat panel: one component, one history, a context per surface

Status: accepted · Date: 2026-12-09 · Scope: chat panel (issue #130)

## Context

A chat thread belongs to a person, not to a workspace (#128). The conversation
therefore has one list on every surface that shows it: the dashboard, the board
and a workspace's split view. Three panels that each fetch the history would
drift, and a panel that filters its list by workspace would contradict the
thread's ownership.

The surfaces also place the panel differently. The dashboard puts it in the hero
under the person's name, the board puts it in a column beside the columns, and a
workspace puts it in the right column of the split view. The panel must keep its
draft, stream and selected chat while a person moves between them.

## Decision

| Area | Decision | Why |
| --- | --- | --- |
| One component | `ChatPanel` is the only component that mounts the composer, and `chat-panel-conformance.test.ts` fails when a second file imports `PromptInput` or calls `useChat`. | The ticket's rule is a test, not a review habit. |
| One history | The panel renders the person's whole active and archived list on every surface. A `context` prop only names the workspace the next run acts on; it is never a filter. | A thread has no workspace owner. Filtering would make a chat disappear from its own history. |
| State above the routes | `ChatSessionProvider` sits in the `(app)` layout, inside `ChangesProvider` and outside `ChangesSurface`, and holds the thread list, transcript, run state, approvals, draft and selection. Each surface renders one `ChatPanel` with its own context. | The provider outlives every navigation, so opening a card keeps the draft, the stream and the selected chat. The visual layout still belongs to the page. |
| Context prop | The dashboard and the board pass `null`; a workspace passes `{ workspaceId, workspaceName }`. The composer states what the next run will act on, and the turn body names the workspace only when the surface has one. | The run's workspace is a fact of the surface that started it, not of the thread. |
| Selection across reloads | The selected thread id is kept in `sessionStorage`, so a reload reopens the chat a person was reading instead of the newest one. | The checkpoint holds the transcript; the selection is a client preference. |
| Created workspaces | A run from the dashboard or the board still enters the workspace it created (#88). A thread opened on a workspace surface does not navigate. | Creation is an outcome the person asked for; a loaded transcript is history. |
| Live list | The provider re-reads the thread list when the `threads` change key arrives. | A second tab renames or creates a chat without a second socket. |
| Landing | A signed-in visit to `/` and a successful sign-in open `/dashboard`; `/workspaces` remains the board. | The landing page answers "what changed and what do I do next" with chat, recent work and a create action. |

## Flow

1. The `(app)` layout mounts `ChatSessionProvider` once for the signed-in shell.
2. A surface renders `ChatPanel` with its context: none on `/dashboard` and
   `/workspaces`, the workspace on `/workspaces/:id`.
3. The provider loads the person's threads, reopens the remembered one, and
   shows it in the panel.
4. A new chat is created with the surface's workspace as its context hint. The
   turn body carries the same workspace, so only a workspace surface gives the
   run a workspace.
5. A thread created or renamed anywhere in the app updates the provider's list,
   and every surface shows it without a reload.

## Revision 2026-12-10: the panel is a collapsible side panel on the workspaces pages

The first cut showed the chat inside the page flow: a right column of the split
view on a workspace, and a column beside the board. It did not reach the archive
and it could not be folded away, so a wide board or a long document lost room to
a panel nobody was reading.

| Area | Decision | Why |
| --- | --- | --- |
| Placement | `AgentSidePanel` wraps the page on `/workspaces`, `/workspaces/archive` and `/workspaces/[id]`; `/dashboard` keeps the panel on the page | It is v1's layout: the dashboard talks to the agent, every other signed-in page works beside it. |
| Collapse | A control in the panel header folds it to a 3rem rail and back. The folded panel is hidden, not unmounted | Hiding keeps the transcript and the draft, and an arriving reply does not restart. |
| Action | `workspace_create` takes an optional description | The create dialog asks for the name and the description in one step, so a person never lands in a workspace called "Untitled workspace" and renames it. |
| State | The panel stays inside `ChatSessionProvider` in the `(app)` layout | The provider outlives routes, so folding, navigating and reopening keeps the same conversation. |

## What this does not add

- **Branching** is recorded in [chat-message-actions](chat-message-actions.md);
  it adds a per-message action and does not change the panel's layout.
- **A second socket** is not introduced. The panel consumes the `threads` change
  key through the existing changes channel.
- **A floating panel** is not introduced. The page owns the panel's geometry; the
  provider owns its state.

## Consequences

- The dashboard, the board and a workspace show the same conversation history.
- The composer names the workspace its run will act on, or says there is none.
- A second chat panel cannot land unnoticed: the conformance suite names the one
  file the composer may live in.
- A reload reopens the chat a person was reading, and navigation never loses a
  draft or a running stream.

## Revision 2026-12-10: the panel keeps v1's shape, and its state is a reducer

The first cut wrapped the whole conversation in a card with its own header bar,
a bordered History row and the example prompts above the field. v1 puts the
conversation on the surface itself: a title row, a pill for a new conversation,
the thread, and the field in a card with the examples under it. The panel now
does the same: no outer card, a "New conversation" pill, a History pill, and the
examples below the composer.

The session state moved out of `chat-session.tsx` into
`chat-run-state.ts`, a reducer in the pattern `chat-threads-state.ts` already
uses. The hook keeps the effects and the calls; the reducer owns the run, the
decision state, the draft and the notices, and `chat-run-state.test.ts` fixes what
survives a thread load and a clear.

## Revision 2026-12-15: the session reconciles when the stream ends

| Area | Decision | Why |
| --- | --- | --- |
| Reconcile | `useChat`'s `onFinish` and `onError` reload the thread, the credit meter and the thread list after a sent turn | The stream callbacks fire once when the response ends. Watching `status` transitions raced with `load()` and could reconcile before the turn started or miss the end. |
| Snapshot | A background `load()` never replaces local messages while a stream is active. Opening a thread stops the active stream first, then replaces the messages. | A snapshot taken during a stream has no reply yet, so replacing the messages erased the prompt the person just sent. |

## Revision 2026-12-10: destructive chat actions ask first

| Area | Decision | Why |
| --- | --- | --- |
| Order | `threadActions` returns history and rename first, then archive and delete | The two actions that lose a chat sit at the end of the menu, away from the ones a person reads |
| Look | Archive and delete render with the dropdown's `destructive` variant | A person sees the risk before they pick the action, not after |
| Confirmation | Archive and delete open one `AlertDialog` that names the chat and states the outcome; history and rename never do | Archiving hides a chat and deleting drops its transcript, so each needs a deliberate second step |
| Component | `src/ui/ConfirmAction.tsx` holds the dialog, as v1's `ConfirmAction` did: the question, the Cancel and destructive buttons, and the pending label while the work runs | One place owns the second step, so the panel and the next destructive action cannot drift apart |
| State | `chat-threads-state` holds `confirmAction` and forgets it when a chat opens, a rename starts or the list opens | One dialog follows the selected chat and cannot outlive it |

## Revision 2026-12-17: an organization switch resets the panel

The provider sits in the signed-in `(app)` layout, so its state survived a
change of active organization and kept showing the previous organization's messages and
selection. The layout now mounts `ChatSessionProvider` itself, keyed by
`session.actor.organizationId`; `Providers` stays a generic theme and changes
wrapper with no chat lifecycle, and public pages mount no chat provider. A
switch remounts the session, the initial load fetches only the new organization's
threads, and the remembered thread id in `sessionStorage` is stored under a key
scoped by organization.

| Area | Decision | Why |
| --- | --- | --- |
| Organization scope | `ChatSessionProvider` is mounted and keyed by `session.actor.organizationId` in `(app)/layout.tsx` and `useChatThreads` receives it; `chat-selection` keys `sessionStorage` by organization id | The provider must outlive navigation but not a change of organization. Server-side list scoping and client-side reset are both required: one stops foreign rows, the other stops local state. |
| Stream stops | `createThread`, archiving the selected thread and deleting the selected thread call `endStream()` before they change the selection or send the request; `openThread` already did. `endStream` stops the client stream and the server run from the run id the turn response carries, and provider unmount stops any remaining run | A live stream belongs to the chat that started it. Starting, archiving or deleting a chat must stop it before messages are swapped, and switching organizations must not leave the old run working or its credits reserved. |

## Revision 2026-12-18: a chat keeps a persistent prompt queue

Sending a prompt while the agent is busy used to drop it: `PromptInput`
replaced Send with Stop, and `ChatSession.send` returned early while streaming.
The queue is now a per-chat list stored in Postgres, not the AI SDK's
memory-only `experimental_queue`, so it survives a reload, a closed tab and a
second device.

| Area | Decision | Why |
| --- | --- | --- |
| Storage | `chat_queue_item` holds `(id, thread_id, position, text, created_at)` with a foreign key to `chat_thread` that cascades on delete; `chat_thread.queue_paused` holds whether the queue runs. Deleting the last item clears the flag. | One owner per fact: the queue is metadata that must be queryable and survive reloads, and a chat owns its queue. |
| Capabilities | `chat_queue_list|add|edit|remove|reorder|sendNow|resume|pause` authorize through `can(actor, "thread_read"|"thread_write", thread)` after loading the thread; agents are answered with `AGENT_CALL` and a markdown answer. Writes publish the person-scoped `queue` change key. | One invocation path and one authorization function; a second tab refreshes through the existing change channel. |
| Limits | At most 10 items per chat and 1–32,000 characters after trim, the same limit as a turn. The store enforces the count under a row lock. | The queue holds prompts, not documents; a bounded queue keeps the composer honest and the contract explicit. |
| Opening and draining | Only the open chat drains its queue. A queue loaded from the server opens paused; a new chat's queue starts running. When a turn ends normally and the queue is running, the session removes the first item and sends it through the ordinary turn path. A normal prompt sent while the queue is paused runs first and does not resume it. | A chat that is not open must not run turns in the background, and a saved queue must not surprise a person on reload. |
| Pause | Stop, an error or an interrupted turn pauses a non-empty queue; only Resume starts it again. Resume sends the first item at once when the chat is idle. | Every stop leaves the queue in a state the person chose, and only an explicit Resume restarts it. |
| Send now | Moving an item to the front and sending it stops a running turn first; the rest of the queue keeps its paused state. | The chosen prompt goes next without inheriting a stop's pause. |
| Lifecycle | Archive, delete and branch drop the queue; edit and retry keep it and do not resume a paused queue. | A queue belongs to the chat it was built in, and editing a message is not a resume. |
| UI | `PromptQueue` sits above the composer: count and expand/collapse in the header, Resume when paused, the next two items collapsed and five with scrolling expanded, a drag handle, a `...` menu with Edit, Remove and Send now, and inline Save/Cancel. `PromptInput` in queue mode keeps Stop beside Send while busy, with Send labelled "Queue prompt" and enabled only for non-space text. The hint reads "Shift + Enter for a new line · Enter queues this prompt for the next turn"; dictation and read-aloud errors render in `ChatError`. | It matches v1's look and makes the queue visible before it runs. |
| UI library | `@konopskidev/ui` 0.17.0 ships `PromptQueue` and `PromptInput` queue mode, so `ChatPanel` uses both instead of the earlier local list and stop overlay. In the same release `SidebarProvider` no longer owns open state; each `Sidebar` does, so `DashboardSidebar` names its sidebar `dashboard` and sets `shortcut="b"` to keep the former provider shortcut. | The ticket requires the release that ships both features; the local stand-ins existed only until that release. |

## Revision 2026-12-21: the chat uses the library's AI Elements components

The app moves from `@konopskidev/ui` 0.17.0 to 0.20.0 and uses its AI
Elements components for the transcript, approvals, sources, fork marker and
example suggestions. The chat shell stays in `ChatPanel`, because the library's
`Chat` is a small shell with no slots for history, rename, queue, speech, errors
or message actions.

| Area | Decision | Why |
| --- | --- | --- |
| Package | `apps/web` depends on `@konopskidev/ui` `^0.20.0` and `streamdown` 2.8.3; `globals.css` imports `@konopskidev/ui/streamdown.css` and adds `@source "../node_modules/streamdown/dist/*.js";` itself, because Streamdown's stylesheet carries only its keyframes. | 0.20.0 supplies the AI Elements family, and `Response` and `Chat` need Streamdown's opt-in stylesheet. |
| Message | `ChatMessage` composes `Message` and `MessageContent` from `ai/message`, with `Reasoning`, `Response`, `Tool`, `MessageActions`, `Sources` and `Checkpoint`; the user prompt sits in the message bubble, and the fork marker is a `Checkpoint`. | The transcript follows the AI Elements composition, so the library owns the parts' look and the app owns message actions and branch markers. |
| Sources | `sourceItemsOf(message)` collects the `source-url` parts and the message renders `Sources` under its parts. | The library owns the source parsing and the collapsible list, so the app does not carry a second copy. |
| Approvals | Approvals follow the AI SDK shape: the approval lives on the parked tool part, `state: "approval-requested"` with `approval: { id, descriptor, unavailableReason? }`, and `AgentThread` has no separate approvals list. The `Tool` row renders it; `ChatMessage` reads the unavailable reason from the part and keeps the Reject and revision-note labels; `onDecide` takes the tool call id and the session sends the current run id. `ApprovalCard` is removed. | One source for a pending decision: the message part the person sees. The app-owned `unavailableReason` rides in the approval object next to the AI SDK's `descriptor`. |
| Suggestions | `ChatPanel` renders the library `Suggestion` for example prompts, disabled while dictation listens; the local `ExampleChips` is removed. | The library already ships the suggestion control over the same draft callback. |
| Empty state | `ChatEmptyState` wraps the empty sentence in the library `Empty` primitives. | The empty surface uses the same house primitive as the other empty states. |

## Revision 2026-12-25: an assistant message carries the turn's plan

The turn's plan is the model's `update_plan` tool call in the assistant message.
The call input is a `{ title, steps }` object where each step has a title and a
`done`, `running` or `pending` status, with at most one step running. The panel
renders it at the top of the message with `Plan` from `@konopskidev/ui`, above
the reasoning, tool calls and response.

| Area | Decision | Why |
| --- | --- | --- |
| Tool call | `update_plan` is an internal tool registered beside the capabilities. Its call and result are normal tool parts in the stream and history, with no `data-plan` part and no graph state. | The plan has one carrier, the call the model made, so no layer copies or remaps it. |
| History | `toUiMessages` emits each `update_plan` call as its normal `tool-update_plan` part on the merged assistant message. | A reload, a new browser and a paused approval read the same call; a later turn without `update_plan` has none. |
| Rendering | `planOfMessage` finds the newest tool part named `update_plan` whose input passes `isPlan`, in either the `tool-update_plan` or `dynamic-tool` form. `ChatMessage` passes it to the library `Plan` with `streaming` true only while the newest assistant message is still streaming, and skips plan tool parts in the generic tool row loop. | One plan is visible, the raw `update_plan` row does not duplicate it, and the running step shimmers only while the turn runs. |
| Absent plans | A message with no valid `update_plan` call renders no `Plan`. | Turns without a plan render as before. |


