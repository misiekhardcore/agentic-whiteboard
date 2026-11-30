# The agent service: a graph, a checkpoint and a lease

Status: accepted
Date: 2026-11-30

## Context

The v2 skeleton shipped `apps/agent` with a health endpoint and nothing else.
Everything a person says to the agent, and everything the agent remembers, still
belonged to the web app in v1: a prompt table, a message table and an in-process
registry of streams. The rebuild's rule is one owner per fact, so the slice that
gives the agent a conversation has to answer four questions at once:

1. Where does the transcript live, and what happens to it when the process dies?
2. Which process may advance a run, and how does a rolling deploy notice that
   another one died?
3. How is the person's authority rechecked while the run works?
4. How does the browser stream and replay a conversation without seeing a
   model-provider type?

The agent is reached only through the web app. The browser calls
`/api/agent/turns`; the app authenticates the session, records the run row and
proxies the stream. The agent trusts the run row, never the posted message, for
who the run acts for.

## Decisions

| Area              | Decision                                                                                                                                       | Why                                                                                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run row           | `agent_run` in `packages/db`, keyed by `(conversation_id, message_id)`                                                                          | A resend is the same turn. The row carries the requester, account, workspace, lease and terminal status; it never carries the transcript.                                                                                  |
| Concurrency       | A partial unique index on `(conversation_id) WHERE status = 'running'`                                                                          | One conversation runs one turn. A second open answers `busy` from the schema rather than a read-then-write race.                                                                                                          |
| Transcript        | `agent_checkpoint`, one row per graph node, `(conversation_id, checkpoint_id)`, parent and step                                                | History is the graph's own state, so there is no second message table to drift. A reload, a restart and a new browser all read the newest checkpoint.                                                                     |
| Graph             | `reason` makes one model call with tool schemas only; `act` executes the calls; a conditional edge returns to reason while calls remain            | The loop is the ticket, not a framework. Model, tools and persistence are ports, so the graph is testable without a provider or a database.                                                                                |
| Lease             | `lease_holder` and `lease_expires_at` on the row; a heartbeat every ten seconds, a thirty-second TTL; any process may reap an expired lease      | Liveness is a database fact. A killed process leaves `running` behind only until the lease expires; the reaper then records `interrupted`. A rolling deploy needs no in-process registry.                                  |
| Stop              | `POST /runs/:id/stop` writes `stopped`; the graph re-reads the row between nodes                                                                  | The terminal state is on the row, not on the socket. Closing the tab does not stop a run, and a lost stream does not restart one.                                                                                         |
| Authority         | Before every model call and inside every capability call, the service re-reads the requester and their membership                               | A run outlives a membership. Either fact disappearing aborts the run where it is, records `aborted` with `membership-removed`, and writes nothing afterwards. A read aborts under the same check as a write.               |
| Tool projection    | A capability only people may call declares nothing; one the agent may call declares `tool: { kind: "tool", ... }` or `{ kind: "not-a-tool", reason }`, and `defineCapability` refuses to build it without one      | A new operation cannot silently become invisible to the model or silently become a tool. The registry test checks both directions, and `doc.read` is the one tool in this slice, with its JSON schema derived from the same Zod input `invoke` validates.             |
| Tool execution    | The tool catalog is `agentCapabilities` filtered by the projection, and every call goes through `invoke` with the run's agent actor              | The agent reaches the same kernel a person's click uses. There is no second tool implementation to drift.                                                                                                                  |
| Model boundary    | `apps/agent/src/agent/openai.ts` owns the OpenAI-compatible dialect and SSE parsing; `toProviderMessages` is the one converter                   | No provider type or client reaches the web app. Groq shares the same client because it is OpenAI-compatible; the service is configured by `AGENT_MODEL_BASE_URL`, `AGENT_MODEL_NAME` and `AGENT_MODEL_API_KEY`, or by `GROQ_API_KEY` plus `GROQ_MODEL_NAME` when Groq is preferred. |
| Streaming edge    | The shared `AgentUiEvent` protocol in `@v2/contracts`; the graph emits text deltas, tool input/output and a finish status                        | The protocol is the seam both processes import. The web app folds it with a pure reducer; a malformed frame cannot break the thread.                                                                                      |
| History           | `GET /threads/:conversationId` maps the newest checkpoint to `AgentUiMessage[]` and takes the status from the run row                            | One read serves reload, restart and a fresh browser. A tool call and its result are parts of one assistant message, so the panel never sees a tool role.                                                                  |
| Conversation      | Per person per workspace, named by the app as `workspace:<id>:user:<id>`                                                                        | A teammate opening the same workspace gets their own thread, and the browser cannot choose which conversation it reads.                                                                                                  |
| Web proxy         | `/api/agent/turns`, `/api/agent/thread` and `/api/agent/runs/:id/stop` authenticate, verify the workspace and proxy; only the server knows the agent's address | The agent's URL is not a browser fact, the actor comes from the session, and stopping is checked against the run row the person owns.                                                                                     |

### Why the checkpoint tables live in `packages/db`

The platform record proposes a third-party checkpointer that creates its own
schema. The workspace boundary suite makes `packages/db` the only package
allowed to contain DDL or name a database client, so a checkpointer opening its
own migrations would be a second migration runner and the suite would fail.

The owner-per-fact rule is unchanged: `packages/db` owns the shape of the rows,
the agent service is the only writer of checkpoints, and no other module reads
the transcript. The graph is an explicit state machine rather than a LangGraph
graph for the same reason — the loop is two nodes and one edge, and the model,
tools and persistence are already ports, so adopting a framework later is an
adapter change rather than a rewrite.

## Flow

1. The panel posts `{ workspaceId, messageId, text }` to `/api/agent/turns`.
2. The app resolves the session, authorizes `workspace.read`, and opens the run
   row with the conversation derived from the workspace and the person. A
   resend answers the existing run; a second live turn in the conversation
   answers `409`.
3. The app posts `{ runId, text }` to the agent and returns its SSE body.
4. The agent loads the run row, claims the lease, starts the heartbeat, and runs
   the graph. The user message is checkpointed before the first model call.
5. `reason` streams text, records any tool calls, and saves the assistant
   message. `act` checks authority, executes each call through `invoke`, saves
   the result, and returns to `reason`.
6. The run closes as `idle`, `stopped`, `aborted` or `failed`, the lease is
   released and the last event carries the same status.
7. The panel reconciles by re-reading the thread from the checkpoint. A second
   browser, a reload or a restarted agent process renders the same messages.

## Consequences

- The transcript has one copy and one reader. Deleting a workspace cascades its
  runs; its checkpoints are history the service can prune by conversation.
- A run that is killed leaves `running` until its lease expires, then reads as
  `interrupted`. The next message resumes from the last checkpoint, because the
  user's text is already in it.
- A read tool aborts under the same authority check as a write would. The agent
  cannot keep reading a document for someone who has left the account.
- The composer disables while the conversation's run is live; a request from
  anywhere else is refused with `409`.
- A deployment without a model marks the run `failed` with
  `model-not-configured` and answers `503`; the panel says the model is not
  configured instead of spinning.
- The checkpoint's ids survive a reload, so a message the person sent is the
  same row before and after they refresh.

## Deferred

- Writes: proposals, approvals and the commit path belong to the next slice.
  An aborted run has nothing to withdraw yet, and there is no reservation to
  settle.
- Conversation titles, read-aloud and voice input. They were one-shot v1
  surfaces and are not present in the v2 tree; when they land they stay one-shot
  calls and do not become runs.
- Replaying a live stream into a second tab. Reconnect reads the checkpoint and
  the run's status; it does not resume the socket.
