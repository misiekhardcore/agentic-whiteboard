# The dashboard conversation: classify, dispatch, and convert

Status: accepted · Date: 2026-12-06 · Revised 2026-12-07 for #125

## Context

The agent conversation so far lived only beside a workspace. A workspace run has
its subject already — the document and the canvas the person opened — so one
reasoning step bound the whole catalogue and one tools node executed whatever
the model asked for.

The dashboard is different. A request there may be a project to set up, a
question about the board, something about a document that does not exist yet, or
an account action the agent must not take. Binding every tool to one reasoning
step puts the conversion, the content writes and the lifecycle operations in the
same prompt, and there is no workspace to supply `workspaceId` for most of them.

An earlier revision of this record answered account requests with a `guidance`
record rendered as a steps card. #125 rejected that shape and landed its own:
every capability is a tool, an account-owned capability answers the agent from
its own `run`, and the answer is an ordinary refusal the model relays
([agent-surface.md](agent-surface.md)). This record follows it; the record table,
the card and the save affordance are gone.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Conversation identity | `dashboard:user:<userId>` and `workspace_id = null` on the run row. | A conversation is per person in the active account. The dashboard has no workspace to name, and the run row still says who asked and which account pays. |
| Classification | One tool-less model call at the start of a dashboard run, answering JSON with one intent: `workspace`, `content` or `account`. | Dispatch needs a decision before a tool set exists. No tools are bound for that call, so it cannot write. An unreadable answer falls back to the workspace target, whose tools are safe for any request. |
| Workspace runs | The same classification, with its own slices: `content` is the document and the canvas the person opened, `workspace` is the workspace's metadata and lifecycle. The reads (`workspace.list`, `workspace.read`, `doc.read`, `canvas.read`) are in both. | Binding the catalogue re-sent twenty-eight schemas on every call — 13.6k characters, a fixed cost the conversation then had to fit beside, and the review of a 413 showed the history paying for it. The reads stay in both slices: a target that cannot look at the document it was opened for is worse than a larger prompt, and the writes are what grow. |
| Dispatch | The reasoning step binds only its target's tools, and the tools node refuses a call outside that set with a refusal the model can read. | Narrowing the prompt is the point; refusing the call is the belt. The write path is untouched — the same catalog prepares, authorizes and executes. |
| Specialists | On the dashboard, `workspace` → `workspace.list` and the conversion, and `content` → `workspace.list`. On a workspace run the two names mean the workspace's own tools, and the document and canvas verbs. | A dashboard run has no open document or canvas, so a content request there is a request about content that is not open; the honest answer names the workspaces that hold one. A workspace run has the opposite problem, and its slices say so. |
| Account requests | The classifier names one capability from the closed account list (`billing.*`, `organization.*`, `member.*`), and the run answers with `AGENT_ANSWERS[name]` as text. No tool is bound and no call is attempted. | #125 decides the words (one markdown answer per capability, held in code) and the surface (text in the transcript). #88 asks for "no attempt to invoke the excluded capability", so the run does not rely on the capability refusing after a call — a phrase like "Invite Dana" carries no address and would never reach the answer. |
| Conversion | A new capability, `workspace.createFromPlan`, takes the name, the stage and the outline, creates the row through `workspaces.create`, then appends each block through the document room owner. | `workspace.create` stays the person's blank create and answers an agent call (#125). Two capabilities would need the second to know the id the first generated. This is a dispatch over the same two writers, not a second write path. |
| Navigating in | The panel follows the `workspace.createFromPlan` tool's own output, not the model's sentence, and pushes the workspace route once. Only a create the live turn produced counts: every create already in the loaded transcript is recorded as known, so a reload stays on the dashboard and a follow-up turn does not open the same workspace again. | The output is the row the capability answered. The model writes prose, not routes. A conversation is history; opening it is not an instruction to leave it. |

## Flow

1. The dashboard mounts the conversation with no workspace. The panel reads
   `/api/agent/dashboard/thread`; a new message posts
   `/api/agent/dashboard/turns` with its message id and text.
2. The app opens the run row under `dashboard:user:<userId>` with
   `workspace_id = null`, then proxies the agent's stream.
3. The graph classifies the newest human message into one dispatch target.
4. The target's tools are bound for the reasoning step. Anything outside them is
   a refusal result, not a write.
5. An account request ends without a model answer: the classifier names the
   capability the person's words are about, and the run streams that
   capability's own text. No tool is bound, no row is loaded, no write is
   attempted and no second surface exists.
6. `workspace.createFromPlan` creates the workspace and writes the outline
   through the document room owner. The stream carries the tool's output; the
   panel walks into the workspace the row says exists.

## Consequences

- A dashboard run with no workspace cannot content-write by accident: the tools
  that need a `workspaceId` are not bound, and a call to one is refused.
- The conversion is not gated. Creating a workspace is not destructive, and the
  ticket that owns destructive gates (#79) remains the only source of approval.
- The agent's view of the workspace port now includes `listForAccount` and
  `create`. Both were rejected by the service's guard before: a tool that the
  registry bound could not list, and the conversion had no way to write the row.
  `workspace.create` itself is unchanged and still answers an agent call.
- There is no card, no `data-guidance` part and no save button. An account answer
  is markdown in the transcript, rendered by the same message component as every
  other answer, with its link.
- Every run classifies now, so a workspace turn pays for one tool-less call. What
  it stops paying for is the rest of the catalogue on every model call, each
  definition re-sent with the whole schema the model reads.

## Deferred

- Metering and the credit ledger (#86): this run records token usage as every
  other run does; nothing enforces a quota yet.
- Saving an answer into a document was in this ticket's first draft. It was
  dropped from the scope: the ticket asks for the conversation, not for a second
  way to file an answer.
- Auditing every capability call (#85, #87): attribution is the actor the
  capability was invoked as, and no separate audit row is written here.

## Removal

`guidance.ts`, `GUIDANCE_FAMILIES`, `AgentGuidance`, `GuidanceCard`, the
`data-guidance` stream part, its checkpoint replay and `savePlanAction` were
deleted with this revision. The account answers live in
`packages/capabilities/src/agent-answer.ts` and the words are #125's.
