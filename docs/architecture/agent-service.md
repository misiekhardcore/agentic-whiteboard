# The agent service: a LangGraph graph, a run row and an AI SDK edge

Status: accepted · Date: 2026-11-30 · Supersedes: *The agent service: a graph, a checkpoint and a lease*

## Context

The previous record gave the agent a conversation with a hand-written graph,
hand-written checkpoint tables, a hand-parsed OpenAI-compatible stream and a
custom UI event protocol. Each piece was justified slice by slice: the loop is
two nodes and one edge. The next slices change that arithmetic. Approvals need a
run that pauses and resumes. Memory needs a store that outlives a thread. RAG needs retrieval and background indexing. LangGraph and
LangChain core already ship the building blocks for all of these, and every one
of them would otherwise sit on top of code we would own and maintain.

The four questions of the previous record still stand and keep their answers:
where the transcript lives, which process may advance a run, how the person's
authority is rechecked while the run works, and how the browser streams and
replays a conversation without seeing a model-provider type. What changes is how
much of each answer is our code.

The agent is reached only through the web app. The browser calls
`/api/agent/turns`; the app authenticates the session, records the run row and
proxies the stream. The agent trusts the run row, never the posted message, for
who the run acts for.

## What changes

| Concern | Previous record | This record |
| --- | --- | --- |
| Loop | Hand-written reason and act functions | LangGraph.js `StateGraph` |
| Checkpoints | `agent_checkpoint` table in `packages/db` | LangGraph Postgres checkpointer in its own schema |
| Messages and model client | Internal `ChatMessage` dialect, `openai.ts` SSE parser | `@langchain/core` messages, `ChatOpenAI`, `ChatGroq` or `ChatOpenRouter` |
| Stream to the browser | `AgentUiEvent` protocol and a pure reducer | AI SDK UI message stream consumed by `useChat` |
| Run row, lease, authority recheck, tool projection | As written | Kept, with the changes below |

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Run row | `agent_run` in `packages/db`, keyed by `(conversation_id, message_id)`. It carries requester, membership (`member_id`), organization, workspace, lease, token usage and terminal status; never the transcript. | A resend is the same turn. The membership identifies the requester's organization and matches the thread and approval actors. A graph framework gives us state, not a control plane, so this row stays ours. |
| Concurrency | Partial unique index on `(conversation_id) WHERE status = 'running'`. | One conversation runs one turn. A second open answers `busy` from the schema, not from a read-then-write race. |
| Graph | A `StateGraph` over the transcript and `outcome`: `START → reason → (tools → reason)* → END`. `reason` checks authority, repairs dangling tool calls, binds the tool catalogue plus the internal `update_plan` tool and streams one model call. The model calls `update_plan` with `{ title, steps: [{ title, status }] }`, where status is `done`, `running` or `pending` and at most one step runs; its result is `{ ok: true, plan }`. `tools` checks authority, runs each call and saves the result. An internal tool such as `update_plan` runs through one generic internal-tool path beside the capability catalog; no plan fact lives in graph state. Every capability still checks authority before it runs, and tools execute through `invoke`. The tool call and its result are normal transcript and stream messages, and the panel reads the newest valid call. | Pausing, resuming and streaming modes stay the library's; approvals still interrupt inside `tools` and resume the same plan without a new plan call. The same model plans, works and answers, like Codex and Claude Code, so no separate planner or replanner call is needed. The graph still stops a runaway loop at `recursionLimit: 1000` as `failed`/`step-budget-exhausted`. |
| Transcript | LangGraph Postgres checkpointer with `thread_id = conversation_id`. The transcript is the checkpointed message state. | History is the graph's own state, so there is still no second message table. A reload, a restart and a new browser read the newest checkpoint. |
| Context | `reason` sends the system prompt and the conversation's messages as the checkpoint holds them. There is no token budget, no cut at a human message, no digest of an older tool result and no truncation. | The transcript is the record of what the person watched happen; trimming it makes the model answer a conversation the person did not have. The model that can carry the thread is the operator's choice, not something the app arranges by shortening its own record. |
| Provider refusals | A refusal that names a rate — a 429, or the provider's quota wording — waits for the window the provider itself names (`retry-after`, `x-ratelimit-reset-tokens`, or "try again in 12.42s" in the message), at most three waits of at most a minute each, then ends the run as `failed` with `model-rate-limited`. A retry happens only while no text or reasoning has reached the panel; an error after visible output ends the turn. A refusal that names the request's size — a 413, or a context-length message — ends it as `conversation-too-long` with no retry and no smaller resend. The panel reads a fixed sentence instead of the provider's own text. | Waiting is what any client of a rate-limited API does, and a turn that survives the minute finishes. Sending less cannot answer a minute that is already spent, and a shortened resend hides which of the two limits the person actually hit; the run row keeps the honest reason either way. Retrying after the panel showed part of an answer would repeat output the person already saw. |
| Model streaming | The graph streams with `streamMode: ["values", "messages"]`; `toUIMessageStream` from `@ai-sdk/langchain` maps those events to AI SDK UI chunks, and the server wraps them in `createUIMessageStream` for the run lifecycle and fixed failure copy. `sendStart` and `sendFinish` are off. A turn records the graph outcome and ends its stream normally on an interrupt, a known failure or an error, so the adapter closes open reasoning and text parts before the server writes the outcome or failure. Tools report their panel output from the tools node, so the stream normalizer reads that output instead of the model-facing content. Failed tool outputs become `tool-output-error` chunks with the human error from the artifact or content; provider error chunks are dropped and the server writes the fixed failure copy from the turn outcome. | The library owns stream mapping instead of hand-written text and reasoning state. A failed stream still closes open parts, a failed tool keeps its reason, and no provider error text reaches the panel. |
| Reads are pages | `workspace_list`, `doc_read` and `canvas_read` return one page with `nextCursor` and `total`, and `canvas_read` says `truncated`. The board walks the cursors page by page, up to twenty pages, so the page it renders is still the whole index. | A page is the capability's own interface for a listing that grows with the organization or the document, and it says what it left out. A page that hides rows without saying so is a wrong answer, not a smaller one. |
| Dangling tool calls | Before every model call, any assistant tool call without a tool result gets a cancelled tool result appended. | A stop, an abort or a crash between a model call and its tools otherwise leaves a call with no result, which providers reject on the next turn. |
| Lease | `lease_holder` and `lease_expires_at` on the row, a ten-second heartbeat, a thirty-second TTL, any process may reap an expired lease and record `interrupted`. Kept for this slice; revisit when the job queue arrives (see Direction). | Liveness is a database fact and a rolling deploy needs no in-process registry. A queue may later own retries, in which case the reaper shrinks. |
| Stop | `POST /runs/:id/stop` writes `stopped`. The run's heartbeat re-reads the row and aborts an `AbortController` whose signal is passed to the model call and the graph stream; the guard also reads the row between steps. | The terminal state is on the row, not on the socket. In-flight model calls are cancelled within one heartbeat, whichever process received the stop. |
| Authority | Before every model call and inside every capability call, the service re-reads the requester and their membership. On failure the graph routes to its end with `outcome` set to `aborted` and a reason; the wrapper around the graph writes the row. | A run outlives a membership. Either fact disappearing aborts the run where it is and nothing is written afterwards. A read aborts under the same check as a write. The run's `member_id` also gives the agent and approval actors the membership the capability policy expects. |
| Tool catalog | Every capability is a tool, and `defineCapability` derives a model schema from the capability's own input. The catalog defines each tool with `tool()` from `langchain`, over that schema minus the two fields a run fills in: the workspace and the replay key (`(runId, tool-call id)`) come from the run, so the model never invents an id or reuses a key. The capability's own name is the tool name (`workspace_list`), and capability names use underscores because a provider's function-name grammar accepts only `[A-Za-z0-9_-]`. The tool carries no implementation — the catalog authorizes the call, parks it when it declares an approval, and otherwise commits it through the kernel — and nothing is trimmed from its schema: LangChain converts the tool for the provider as it stands, so the limits the model reads are the ones `invoke` enforces. | One inventory, one schema. A capability the agent may not perform returns its answer from its own `run` as an ordinary tool result, so no capability is invisible and none needs a declaration beside it. |
| Tool execution | Every call goes through `invoke` with the run's agent actor. The tool result's model-facing output is `ToolMessage.content`; the full result, including board records the panel shows but the model need not read, is stored on the standard `ToolMessage.artifact` field and preferred by the panel stream and checkpoint converter. | The agent reaches the same kernel a person's click uses, and panel-only data stays out of the model transcript without a second event protocol. |
| Model boundary | LangChain provider packages are imported only under `apps/agent`. Provider credentials are configured once with a key and URL (`OPENAI_*`, `OPENROUTER_*`, `GROQ_*`, `GEMINI_*`). Each use case selects a provider and model: `CHAT_AI_PROVIDER` and `CHAT_AI_MODEL` for chat, `TITLE_AI_PROVIDER` and `TITLE_AI_MODEL` for titles, `RAG_AI_PROVIDER` and `RAG_AI_MODEL` for help retrieval. No provider, URL or model has a default. The OpenRouter provider uses `ChatOpenRouter`, which stamps the OpenRouter provider on chunks so standard content blocks carry its reasoning. The workspace boundary test is narrowed to: no model-provider package or client outside `apps/agent`. | No provider type or client reaches the web app, and a new provider or model is configuration rather than code. |
| Usage | Each model response's token counts — `usage_metadata`, or the streamed provider metadata LangGraph's message mode produces — are summed onto the run row. Nothing enforces a quota in this slice. | The quota ledger and reserve-and-settle need real token counts, and they are cheapest to capture from the first run. |
| Streaming edge | The agent service emits the AI SDK UI message stream; the web app proxies it and renders it with `useChat`. The `AgentUiEvent` protocol and its reducer are removed from `@v2/contracts`. | The panel gets tool-part rendering, steps and stream resumption from the library instead of reimplementing them. |
| Reasoning | The provider's thinking — standard `reasoning`/`thinking` content blocks, `additional_kwargs.reasoning_content` or `reasoning`, or nothing at all — streams as the SDK's reasoning parts ahead of the answer and is carried into the UI messages by the same checkpoint converter. A model that sends none sends no part. | The thinking is part of the turn a person may want to read, and it travels on the one wire the panel already consumes instead of a second protocol. The checkpoint stays the only copy, so a reload shows the same reasoning. |
| History | `GET /threads/:conversationId` maps the newest checkpoint to UI messages through one converter and takes the status from the run row. | One read serves reload, restart and a fresh browser. A tool call and its result are parts of one assistant message, so the panel never sees a tool role. |
| Conversation | A chat thread row; its id is the `conversation_id` and the checkpoint's `thread_id`. The run's workspace is a field on the run, not part of the key. | A teammate has their own threads, the browser names only a thread the person owns, and one chat can be about a workspace without being owned by it ([chat-threads](chat-threads.md)). |
| Web proxy | `/api/agent/turns`, `/api/agent/thread` and `/api/agent/runs/:id/stop` authenticate, verify the workspace and proxy. Only the server knows the agent's address. | The agent's URL is not a browser fact, the actor comes from the session, and stopping is checked against the run row the person owns. |

### Why the DDL rule changes

The previous record kept the checkpoint tables in `packages/db` because the
workspace boundary suite makes that package the only place allowed to contain
DDL or name a database client. That rule is about product data, and the
checkpointer is not product data. Owning its tables meant owning a clone of what
the library already provides, and the record's own justification (the loop is
small) does not survive approvals, memory and RAG.

The rule is amended, not dropped:

- `packages/db` still owns every table of the product schema, including `agent_run`.
- A third-party library that manages its own schema may do so in a dedicated
  schema. The checkpointer, and later the long-term memory store, are the only
  such libraries.
- The checkpointer's setup runs as a step of the migration pipeline, not at
  service boot, so there is still one place that changes the database.
- One module in `apps/agent` may construct the database pool the checkpointer
  needs, and the boundary suite allows that file by name and nothing else in the
  app.
- The `agent_checkpoint` table is dropped. This assumes v2 holds no production
  threads worth carrying over.

The owner-per-fact rule is unchanged: the agent service is the only writer of
checkpoints and no other module reads the transcript.

## Flow

1. The panel posts `{ workspaceId, messageId, text }` to `/api/agent/turns`.
2. The app resolves the session, authorizes `workspace_read`, and opens the run
   row with the conversation derived from the workspace and the person. A
   resend answers the existing run; a second live turn in the conversation
   answers `409`.
3. The app posts `{ runId, text }` to the agent and returns its stream.
4. The agent loads the run row, claims the lease, starts the heartbeat and
   runs the graph with `thread_id` set to the conversation and the abort signal
   attached. The user message is checkpointed before the first model call.
5. `reason` checks authority, closes any dangling tool call, binds the tool
   catalogue plus the internal `update_plan` tool, and streams one model call.
   The model may call `update_plan` with `{ title, steps: [{ title, status }] }`
   (`done`, `running` or `pending`, at most one running) to make or change the
   plan; a short request may skip the plan. `tools` checks authority, executes
   each designated product call through `invoke` and saves the result, and
   runs each internal tool such as `update_plan` through one generic dispatch.
   The tool call and its result stay in the transcript and stream like any
   tool. The edge returns to `reason` while calls remain; when the model answers
   with no tool calls, the turn ends with that streamed message.
6. A new turn, retry or edit starts or cuts the transcript, so a plan call in
   the dropped messages no longer applies; a branch copies the `update_plan`
   call only when the copied messages include it. The wrapper writes the
   terminal status (`idle`, `stopped`, `aborted` or `failed`) to the run row,
   releases the lease and the stream ends.
7. When the stream ends, `useChat`'s `onFinish` or `onError` makes the panel
   reconcile by re-reading the thread from the checkpoint. A background read
   never replaces the local messages of an active stream. A second browser, a
   reload or a restarted agent process renders the same messages.

## Failure modes

| Failure | Handling |
| --- | --- |
| Process killed mid-run | The lease expires, the reaper records `interrupted`, and the next turn continues from the last checkpoint. Dangling tool calls are closed as cancelled first. The interrupted turn is not retried automatically. |
| Stop pressed during a model call | The heartbeat sees `stopped`, aborts the signal and the call is cancelled. The wrapper records `stopped`. |
| Tool throws instead of returning a result | The `tools` node catches it, records a failed tool result and lets the model react. An error outside the nodes is caught by the wrapper, which records `failed`. |
| Crash between a tool's side effect and its checkpoint | The tool can run again on resume. Harmless for `doc_read`; every write capability must be idempotent before writes ship. |
| Membership removed mid-run | Caught at the next model call or capability call. `outcome` is `aborted` with the membership reason and nothing is written afterwards. |
| Model not configured | The run is marked `failed` with `model-not-configured` and the app answers `503`. |

## Consequences

- The transcript has one copy and one reader. Deleting a workspace cascades its
  runs; its checkpoints are history the service can prune by thread.
- The web app holds no model-provider package, no stream parser and no chat
  event protocol: it proxies bytes and hands them to `useChat`.
- A read tool aborts under the same authority check as a write would.
- The composer disables while the conversation's run is live; a request from
  anywhere else is refused with `409`.
- Two libraries now manage their own state in the database (the checkpointer,
  later the memory store). Both live in dedicated schemas and migrate through
  the one pipeline.

## Direction: memory and RAG

None of this ships in this slice, but the decisions above are made with it in
mind.

- **Short-term memory** is the checkpoint, sent to the model as it stands. If the
  visible thread ever has to differ from the transcript, UI messages are
  persisted separately in a new record.
- **Long-term memory** uses the LangGraph store with namespaces scoped by
  organization and person, in a dedicated schema. Memory writes are capabilities, so
  they go through `invoke` and the authority check. People can view and delete
  their memories.
- **Retrieval** is an agent tool, a search capability in the registry, so it is
  checked by the same kernel. Chunks carry organization and document identity and the
  query filters by what the actor can read. Returned document ids are rechecked
  with `can()` before they reach the model.
- **The chunk table** belongs to `packages/db` because it holds access metadata,
  with a vector column. LangChain's text splitters and embeddings interface are
  used; its chain abstractions are not.
- **Indexing** runs from persisted document snapshots in the background, and
  deletions, membership changes and moves between organizations must update the
  index. This needs a job queue with retries. When it lands, decide whether it
  also takes over run resumption and shrinks the reaper.
- Retrieved text and tool results are untrusted input to the model. Nothing lets
  one turn into a write.

## Deferred

- Writes: proposals, approvals and the commit path belong to the next slice.
  Approval pauses use LangGraph's `interrupt()` in `tools`, and write
  capabilities must be idempotent before then. An aborted run has nothing to
  withdraw yet, and there is no reservation to settle.
- Quota enforcement: reserve and settle against a usage ledger. This slice only
  records token usage.
- Read-aloud and voice input. They were one-shot v1 surfaces and are not
  present in the v2 tree; when they land they stay one-shot calls and do not
  become runs.
- Replaying a live stream into a second tab. Reconnect reads the checkpoint and
  the run's status; it does not resume the socket.
- Automatic retry of an interrupted turn.

## Revision 2026-12-10: a turn has no step budget

LangGraph stops a run at its default recursion limit of 25 supersteps. The
config set only `thread_id`, so a turn that used tools a dozen times ended with
"step-budget-exhausted" and told the person to ask for less. That limit is a
library default, not a product decision, and it costs a person work they already
approved.

Every run now passes `recursionLimit: 1000` (`GRAPH_RECURSION_LIMIT`), so a long
tool-using turn finishes instead of stopping short. The failure copy stays for
the runaway case the limit still guards: a thousand supersteps means a loop, not
a long request, and the run ends rather than spending forever. Cost and loop
control stay where they belong: the approval gate, the rate-limit waits and the
usage ledger.

## Revision 2026-12-11: the agent names a thread after its first turn

A thread's title has two halves. The web derives it from the first prompt when
the first turn opens. The service then names it once, after the turn settles,
from the checkpoint it just wrote: the first prompt and the first reply,
cleaned to one line and capped at `CHAT_TITLE_MAX`. It runs unawaited in
`startTurn`, so it never delays the stream, never changes `updated_at` and can
never fail the run.

The job asks only on the thread's first answered turn: the checkpoint holds one
prompt and at least one reply. A later turn reads the checkpoint, finds two
prompts and returns, so it asks no model and writes nothing. The write is a
plain `ThreadStore.rename`: a title is just a title, so nothing records who
wrote it. The model's name replaces an earlier rename, and a rename made after
it stays, because no later turn names the thread.

The title use case is its own configuration, `TITLE_AI_PROVIDER` and
`TITLE_AI_MODEL`, with its provider credentials shared with the other use cases;
without it the run's model names the thread, and with no model at all the job
does nothing. A failure, a timeout or a reply
that cleans to nothing logs `[ai] titles …` and leaves the derived title, so a
retry of the first turn names the thread then rather than a queue. This adds no
capability, tool or approval: it is a system write inside a run. The one
capability change is that `chat_thread_rename` admits an agent actor for the
thread its run answers for.


## Revision 2026-12-16: the stream mapping belongs to the adapter

The five gaps between the service and the AI SDK adapter are closed:

- OpenRouter uses its own LangChain package, whose messages carry standard
  reasoning blocks; the reasoning extractor reads content blocks first and keeps
  `additional_kwargs.reasoning_content` as a fallback for other providers.
- Tool inputs and outputs use the adapter's chunks. Tool names map back from
  tool names are the capability names, raw `ToolMessage.content` strings are parsed,
  and the full panel output comes from `ToolMessage.artifact` rather than the
  trimmed model transcript.
- Provider errors never pass through as text. The graph catches known failures
  as outcomes and unknown errors as a failed turn; the server writes the fixed
  failure copy, and the stream normalizer drops any adapter error chunk.
- Approvals keep their custom interrupt payload. It has no `actionRequests`, so
  the adapter emits no approval request chunk; the service reads the interrupt
  from graph state and reports `awaiting_approval` as before.
- `sendStart` and `sendFinish` are off. The adapter's `start-step` and
  `finish-step` chunks pass through as harmless step parts in the live message;
  the checkpoint converter does not read them, and reconciliation replaces them
  with the saved messages.

## Revision 2026-12-21: capability names use underscores

Capability names use underscores (`doc_read`, `workspace_list`, `chat_thread_branch`),
never dots. A provider's function-name grammar accepts only `[A-Za-z0-9_-]`, so
the kernel name is the name on the wire: no translation table, and a tool call,
stream chunk, audit kind or policy action all carry the same string. This
changes every capability name, its authorization actions (`workspace_read`,
`workspace_write`, `thread_read`, `thread_write`, and the rest) and the audit
kinds recorded for capability rows.

## Revision 2026-12-21: the model keeps a plan with a tool

The graph keeps the plan-and-execute shape without separate planner,
replanner or reply nodes. The same model that works the request also calls an
internal `update_plan` tool with a short title and an ordered list of
`{ title, status }` steps (`done`, `running` or `pending`, at most one
running). The tool call is the plan: its input and `{ ok: true, plan }` result
stay in the transcript and stream like any other tool, with no second copy in
graph state. A short request can skip the plan. The graph is `START → reason →
(tools → reason)* → END`, and the model's last message is the answer the person
sees.

This follows the plan tool pattern that Codex, Claude Code and the LangGraph
todo middleware use: one model, one thread, no hidden structured calls to keep
out of the stream. The tool shape matches `Plan` from `@konopskidev/ui`, so
#261 can render the state directly. A turn, retry or edit cuts the transcript,
so a dropped plan call no longer applies; a branch at the head copies the call
when the copied messages include it, and an earlier branch drops it.
Approvals keep their place in `tools`; resuming a paused approval continues
the same plan, and a runaway loop still ends at the recursion limit as
`failed`/`step-budget-exhausted`.

## Revision 2026-12-17: the graph owns retries and tool failures keep their reason

- **One retry owner.** Chat and title models are built with `maxRetries: 0` on
  every provider, and `chatModelFromEnvironment` forwards the option to Groq
  and Gemini as it already did to OpenRouter and OpenAI. LangChain's
  `AsyncCaller` default of six retries used to stack under the graph's
  rate-limit loop and could issue another request after text was visible. The
  graph's loop is now the only retry path, and its visible-output guard is
  effective. The title job has no loop, so a failed title call is just a failed
  title.
- **Failed tool results carry their human error.** `toUiMessages` and the live
  stream normalizer read `errorText` from the `ToolMessage` artifact, or from
  the JSON content when an artifact is absent, for `status === "error"`. A
  failed part has `errorText` and no `output`, which is the shape the AI SDK
  `ToolUIPart` and the UI `Tool` component render. Previously the error text
  was lost on reload and the raw JSON content leaked into the part.
- **History is not seeded into the normalizer.** `@ai-sdk/langchain` skips
  historical tool calls and results that were already completed before the run,
  and `producedThisRun` gates historical text and reasoning. The graph reports
  each live tool result through `onToolOutput`; seeding every prior
  `ToolMessage.artifact` into `toolOutputs` only kept unused entries and is
  removed.
- **Stopping a stream stops the run.** The web turn proxy answers with
  `x-agent-run-id`; the chat client sends that id to the stop endpoint when a
  selection change or provider unmount ends a stream, and the proxy's cancel
  path stops the run and settles its credits. Before this, ending the client
  stream left the run working and its reservation held.

## Revision 2026-12-17: runs and thread tools act as one membership

`agent_run` gained a `member_id` column with a foreign key to `member.id`. The
web app writes the session actor's membership when it opens a run, the migration
maps existing runs through the requester's member row (falling back to their
personal membership), and the agent service carries that id in
`AgentRunContext`. The agent actor and the approval actor now include
`memberId`, so `chat_thread_rename` authorizes against the thread's owning
membership instead of `userId` and `organizationId`.

## Revision 2026-12-22: the HTTP surface is one Hono app

The agent service's HTTP surface is one Hono app built by `createAgentApp()`, with
one small Hono app per area (`health`, `turns`, `threads`, `runs`, `approvals`)
joined in one chain with `app.route(...)`. Service authentication, the JSON
error shape and the 404 answer live once at the root, and malformed input is
validated with Zod schemas. Chat turns return a `Response` whose body is the AI
SDK UI message stream.

`apps/agent/src/app-type.ts` exports `AgentAppType = typeof app` with a type-only
import through the `@v2/agent/app-type` package subpath, so the web app can read
the route types without loading agent code. Both packages pin the same Hono
version and enable TypeScript `strict`, as Hono's typed client requires.

The root now uses the shared `createApp()`, `serviceAuth` middleware and
`zValidator` wrapper from `@v2/http/app` ([http-surface](http-surface.md)).
The route apps, schemas and `AgentAppType` stay the same.

## Revision 2026-12-14: the thread is read in the shape the contract declares

`GET /threads/:conversationId` answers an `AgentThread`, and `readAgentThread`
in `@v2/contracts` reads a payload only when it has that shape. The web app no
longer fills in a missing `approvals` list: a body without it, or without a run
status, is refused with "The conversation could not be read." instead of being
repaired field by field.

A version field was considered and dropped. Every service ships from one
repository and one deploy, so an older reader meeting a newer body would come
only from a partial restart, a rollback of one service or a stale dev process.
The shape check already refuses a body the reader cannot understand, and it
does so without a second number to keep in step with the payload.
