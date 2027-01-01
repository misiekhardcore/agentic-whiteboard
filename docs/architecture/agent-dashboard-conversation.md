# The dashboard conversation: one catalogue, no open workspace

Status: accepted · Date: 2026-12-06 · Revised 2026-12-08

## Context

The agent conversation lived only beside a workspace. A workspace run has its
subject already — the document and the canvas the person opened — so one
reasoning step bound the catalogue and one tools node executed whatever the
model asked for.

The dashboard is different: a request there may be a project to set up, a
question about the board, or something about a document that exists in another
workspace. #88 asked for that conversation, and the run row is opened with
`workspace_id = null`.

An earlier revision of this record split the run. A tool-less model call
classified the newest message into `workspace`, `content` or `organization`; the
reasoning step bound only that slice's tools and refused a call outside it; and
`organization` requests were answered from `AGENT_ANSWERS` without a call. It also
added `workspace.createFromPlan`, which created the workspace and wrote its
outline in one call.

Review rejected all three. The product offers the same agent from the side panel
and from the dashboard, so a dashboard run may do anything a side-panel run may;
a slice left the dashboard unable to touch a document that exists. `workspaceId`
is the model's to name, so a run has no business filling it in. And a
plan-shaped create is a second write path beside the atomic ones.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Conversation identity | `user:<userId>`, one conversation per person in the active organization, on every page. A run records the workspace its page sent, or `workspace_id = null` from the dashboard. | The agent is the same agent on the board and on the dashboard, so its thread is the same thread: a person who plans on the dashboard and then opens a workspace finds the conversation they were having. The workspace is a property of the turn, not of the conversation, because it changes without the transcript changing. |
| One catalogue | Every run binds every capability in the registry. There is no classification step, no per-surface slice and no refusal for a call outside a set. | The side panel and the dashboard are the same agent. A slice is a rule that the model may not do from one page what it may do from another, which is the opposite of what the product promises. It also made the dashboard prompt carry the workspace's vocabulary without the tools to use it. |
| Workspace addressing | `workspaceId` is an ordinary tool input, drawn in every model schema. A workspace run's system prompt names the workspace it is in; a dashboard prompt says the id is one the model listed or created in this conversation. | The model says which workspace it means. The old run-supplied field only worked while every conversation had a workspace; on the dashboard it was `null`, so the tool was never bound and a create-then-write answer had nothing to address. |
| Creating a workspace | `workspace_create` admits the agent and takes the blank name. A described project is a create and then a `doc_append` for each block the person asked for. | Atomic capabilities: each call names one change, and the create that also wrote a document would be a second writer beside `doc_append` and `doc_replace`. The cost is one model call per block — accepted, because the alternative hid two writes behind one name and knew the row id the first call generated. |
| Block writes | `doc_append` and `doc_replace` take one block object: `kind` (`paragraph` or `heading`), `text`, and an optional `level` the capability derives — a paragraph has none, a heading defaults to 1. | The provider's strict tool validation cannot express a discriminated union: it validated every call against the heading branch alone, so a paragraph was refused before the capability saw it. One object per block is the rule `canvas_create` already follows for shapes. |
| Organization requests | No classifier. The capability itself answers the agent from its own `run` with its `AGENT_ANSWERS` text, and the model relays that refusal. | #125's shape, one surface for both conversations. The attempt is safe: the capability refuses before it reads a port, and the words come from the capability, never from the model. |
| Navigating in | The panel follows the `workspace_create` tool's own output, not the model's sentence, and pushes the workspace route once. Only a create the live turn produced counts: every create already in the loaded transcript is recorded as known, so a reload stays on the dashboard and a follow-up turn does not open the same workspace again. | The output is the row the capability answered. The model writes prose, not routes. A conversation is history; opening it is not an instruction to leave it. |

## Flow

1. Every page mounts the same conversation. The panel reads
   `/api/agent/thread`; a new message posts `/api/agent/turns` with its message
   id and text, and the workspace its page is on, if any.
2. The app opens the run row under `user:<userId>`, with the page's workspace
   or `workspace_id = null` from the dashboard, then proxies the agent's stream.
3. The reasoning step binds the whole catalogue. The dashboard prompt says the
   board is the organization's workspaces and that a `workspaceId` comes from a list
   or a create in this conversation.
4. A create is `workspace_create`; the row it answers carries the id the next
   call addresses a document with.
5. An organization request goes through the same catalogue: the capability refuses in
   its own `run`, and the model relays the answer it was given.
6. A workspace conversation binds the same catalogue, and its prompt names the
   workspace, so a tool that takes a `workspaceId` has the id without a read.

## Consequences

- The conversation id changed from `workspace:<workspaceId>:user:<userId>` and
  `dashboard:user:<userId>` to `user:<userId>`. A transcript recorded under an
  old id is not carried over: this is a pre-release branch and no migration is
  written for it.
- A dashboard run can reach a document in any workspace the person may read,
  because the tool is bound and the id is the model's input. That is the point;
  `authorize` still decides per call, and a workspace the person may not write
  refuses as it does on the board page.
- Nothing is answered before it is attempted. An organization capability still writes
  nothing: `authorize` returns `AGENT_CALL` and `run` returns the recorded
  answer, so the refusal is the same value the dashboard showed before.
- `workspace_create` is ungated. Creating a workspace is not destructive, and
  the ticket that owns destructive gates (#79) remains the only source of
  approval.
- Every model call carries every capability's tool schema, which is a fixed cost
  the conversation has to fit beside. The request budget trims the transcript to
  fit and asks once more with half when a provider refuses the size, and the
  reads answer in pages rather than whole documents.
- There is no card, no `data-guidance` part and no save button. An organization
  answer is markdown in the transcript, rendered by the same message component
  as every other answer, with its link.

## Deferred

- Metering and the credit ledger (#86): this run records token usage as every
  other run does; nothing enforces a quota yet.
- Saving an answer into a document was in this ticket's first draft. It was
  dropped from the scope: the ticket asks for the conversation, not for a second
  way to file an answer.
- Auditing every capability call (#85, #87): attribution is the actor the
  capability was invoked as, and no separate audit row is written here.

## Removal

`workspace.createFromPlan`, `MAX_PLAN_BLOCKS`, the classifier prompt,
`SPECIALISTS`, `SPECIALIST_TOOLS`, `ORGANIZATION_CAPABILITIES`, `parseClassification`,
the `classify` node and the `specialist` and `answer` state fields were deleted
with this revision. `AGENT_ANSWERS["workspace_create"]` went with them: the
capability now creates for the agent.

`guidance.ts`, `GUIDANCE_FAMILIES`, `AgentGuidance`, `GuidanceCard`, the
`data-guidance` stream part, its checkpoint replay and `savePlanAction` were
deleted with the #125 revision. The organization answers live in
`packages/capabilities/src/agent-answer.ts` and the words are #125's.
