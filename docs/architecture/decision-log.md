# Decision log: rules recovered from code comments

Status: accepted · Date: 2026-12-08 · Companion to
[comment-free-code](comment-free-code.md)

## Context

On 2026-12-08 every comment in the v2 tree was classified and deleted. Most
restated the code. A few hundred recorded a rule that the code cannot show: a
trade-off, an invariant, an ordering constraint, an upstream quirk, or a refusal
that protects an organization. Those are collected here so they survive the deletion.

This is a log, not a redesign: nothing below changes behaviour. Each row states
the rule as it is implemented today. Where a record already exists, the topical
architecture record remains the place to change the decision; this log points at
it rather than repeating its argument.

## Identity and sessions

| Decision | Why |
| --- | --- |
| The actor is resolved only from the session cookie; no body, query or header names the tenant, and `null` is refusal at the caller. | One authorization seam. A value a request can choose is a value an attacker can choose. |
| `requireActor()` is the only way a request learns the actor, and its signature takes nothing. | "The actor comes from the session" is enforced by the type, not by review. The cached read makes the layout and the page share one session lookup. |
| An unknown role in the schema is read as the least-privileged role. | Role text in a stale row must never fail open. |
| Wrong password and unknown address share one message. | A sign-in form must not become an account-existence oracle. |
| Only the last `x-forwarded-for` entry is trusted, and an unparseable address shares one budget. | The nearest proxy writes the entry the app can trust; inventing a key per malformed value would make the limiter free to bypass. |
| A redirect target must be a same-origin absolute path, and control characters are rejected. | Browsers strip control characters into protocol-relative URLs. |
| An invitation belongs to the verified address it names, not to whoever holds the link; acceptance re-checks verification at the page and the API. | A forwarded link must not claim someone else's seat. |
| The identity JWT names person and organization but never a role. | A token that outlives a role change must not carry the old role. |
| The edge proxy reads cookie presence only and is never the authority; the `(app)` layout resolves the real actor. | Redirecting cookie-bearing visitors produces loops after sign-out and reset. |
| A session is a row, so signing out deletes it and a copied cookie authenticates nothing. | Revocation has to be immediate. |
| Removing a member sets `member.revoked_at`; the row is never deleted, and only a live row grants authority or holds a seat. | The period's spend and the bill must outlive the membership. [membership-history](membership-history.md) |

## Authorization and capabilities

| Decision | Why |
| --- | --- |
| One table (`can`) answers for a person's click and an agent's proposal; roles are read fresh from the membership row. | Two policy engines eventually disagree. An unknown operation fails to typecheck. |
| A content room's writability follows the workspace lifecycle, not the caller's role. | Archiving is reversible, keeps content readable, and produces a read-only claim the room enforces. |
| An approval gate is declared on the capability and nowhere else. | Neither a prompt nor a tool argument can promote or demote a gate. |
| `null` from `authorize` means not found, never forbidden. | Answers must not confirm that another tenant's id exists. |
| A capability is agent-callable exactly when it declares a tool projection. | The presence of a schema is the whole test; a second allow-list is a second source of truth. |
| The agent's tool catalog is the registry, not a second list; schema and execution are the capability's own. | The agent reaches the same kernel a person's click does. |
| A gated capability has no ordinary execute path: it is prepared, parked, and committed only after a person answers. | A policy that a caller can route around is decoration. |
| An approval lends no authority: the approver must be able to make the change themselves, re-read and re-authorized at commit time. | Approval is consent, not a privilege grant. |
| A resumed approval applies the parked call from the checkpoint, never the model's second attempt. | What was approved is what runs. |
| Answering one parked call applies that call alone. | A person approves one change, not a shopping list. |
| Only a broken handler throws; refusals are values. | A refusal is a normal answer the UI and the model both read. |
| Publication happens only for a committed write and is never awaited. | A slow gateway must not fail a write that already succeeded. |

## Billing and plans

| Decision | Why |
| --- | --- |
| The plan catalog is the single definition of price, credits, features and seats; UI reads it and never restates a number. | A price change must not require a copy edit, and a hard-coded price fails the drift test. |
| Only the signed webhook writes an entitlement. Returning from checkout or the portal grants nothing. | A replayed or forged return URL must not buy a plan. |
| `canceled` still grants the plan until the paid period ends. | Cancellation ends renewal, not the time already paid for. |
| A billing owner key is a person or one organization, never an organization id alone. | Personal and shared organizations are distinct payers. |
| Checkout and portal are hand-offs; a free plan cannot be bought and an existing subscription is sent to Manage. | No client-side state decides what was purchased. |
| Any member may read billing; only owner and admin are offered controls; an ended period reads as the free plan. | The view and the entitlement rules must not disagree. |
| A plan's `providerPriceEnv` is a deployment identifier, not a second price definition. | One source for money. |
| A run reserves a fixed grant in one conditional update before it starts, and settles on every exit. | Two runs beginning together cannot both pass a limit only one fits in, and no exit leaks a grant. |
| An interrupted run is reconciled from the run row's reported tokens when the owner next asks for a run. | The app charges; a dead process cannot. |
| A reservation belongs to the period it was taken in. | A rolled-over period must not charge last period's work to this one. |
| The agent service reports usage and never reserves or charges. | A run cannot grant itself money. |

## Agent runs and approvals

| Decision | Why |
| --- | --- |
| The agent service is the only module allowed to construct a Postgres pool; a boundary test permits exactly that file. | A second pool per request exhausted Postgres. |
| The run row is the control plane (actor, scope, lease, usage, terminal state); the checkpointer owns the transcript. | Two owners for one fact is the bug this split prevents. |
| A run opened by the web app carries no lease until the agent service claims it, so the reaper waits at least one lease TTL. | Otherwise the reaper retires the turn the request just created. |
| Any process may retire a run whose lease expired. | A rolling deploy leaves rows an in-process registry would never notice. |
| The run row, not the request body, says who the run acts for. | The browser never names the actor. |
| A run's answers are private to it: every response is `no-store`. | A cached stream would leak one person's thread to the next reader. |
| A new turn and a resumed approval differ only in the graph step they run, so the lease, heartbeat, stop signal and terminal write live once. | The two paths must not drift in their lifecycle. |
| A stop is written by whichever process receives it, and the heartbeat is what cancels the in-flight model call. | The process holding the model call is not the one that took the click. |
| Before every model call, an assistant tool call left without a result is closed as cancelled. | Providers reject a dangling tool call on the next turn. |
| The replay key is the run's and the call's, never the model's, so a retry applies the action once. | The room must be idempotent across a model retry. |
| A card is the checkpoint's interrupt, not a second row; an answered call is not offered again, even while a sibling is parked. | A projection would be a second copy that can disagree. |
| A decline note is a revise: the agent re-plans with the person's words. | The label and the behaviour have to agree. |
| The model is configuration, not code: an OpenAI-compatible endpoint or Groq, resolved inside the agent service. | No module outside the service names a provider. |
| Provider thinking arrives through three different channels and is read into one accessor; an absent channel is an empty string. | Provider-specific shapes must not reach the app. |
| Capability and tool names use underscores (`doc_read`), never dots. | A provider's function-name grammar accepts only `[A-Za-z0-9_-]`, so one name works in the kernel, on the wire, in audit kinds and in policy actions with no translation table. |

## Documents and canvas

| Decision | Why |
| --- | --- |
| One owner per fact: content lives in a room owner behind `RoomOwnerPort`; metadata lives in Postgres. | No page holds a second copy of content and nothing writes a body in SQL. |
| Every block carries an explicit, stable id; ranges name ids, never offsets. | Concurrent edits above a range must not shift its meaning. |
| A request key is recorded inside the document, in the same transaction as the operations. | A replay is not merely detected: it changes nothing and returns the current revision. |
| Revocation is durable: a room that refused writes keeps refusing them after unload and reload. | A browser that reconnects must not regain write access by forgetting. |
| Read-only comes from the signed room claim, never from the browser. | The client is not the authority on what it may write. |
| Each connection mints a fresh, short-lived room token. | An expired token never travels, and archiving re-answers read-only after live sessions close. |
| A revision counts a quiet burst of content changes; the number lives inside the document. | A keystroke is not a revision, and the bump must travel with the state it describes. |
| The editing surface mounts only after the first sync. | An editor created against an empty shared document writes its own starting paragraph, so two loads become two blocks. |
| The sync provider is created and destroyed with the effect, but the `Y.Doc` outlives it. | StrictMode double-mounts effects; destroying the shared document leaves the editor typing into an unlistened doc. |
| One canvas room has one owner at a time; the lease row lives in the room's own SQLite file. | The claim is visible to every process and survives a restart. |
| The lease renews at half its TTL. | A person who keeps drawing must never let a second instance take the room. |
| Applies to one room are serialized. | Two applies must not read the same revision and overwrite each other. |
| An agent's canvas action is applied to the open board's own store; otherwise the server applies it. | The edit is immediate, propagates through tldraw sync, and stays undoable by the person. |
| An archived or read-only board drops an agent action rather than writing it. | The room reports that the board never applied it. |
| Canvas tools are named like every capability (`canvas_create`), so a handover matches the tool name, never a `tool-canvas-` prefix. | The registry names tools; a prefix is a coincidence of one provider's wire shape. |
| Content is tldraw's own store and bookkeeping lives in the room file; one verb is one `updateStore` transaction. | A board receives the whole diff or nothing. |
| A shape colour must be a tldraw palette name. | A live run sent hex and lost the whole action. |

## Realtime and persistence

| Decision | Why |
| --- | --- |
| Broadcast is best-effort: at most once, short abort, never thrown. | A committed write must not fail because the gateway was slow. A missed event costs freshness, not correctness, because a surface re-reads on focus. |
| Realtime topics are private and derived server-side from the actor. | A browser that chooses its own topic can choose someone else's. |
| Realtime tokens are ES256 with the stack's EC key, not HS256. | Nothing outside the app can mint one. |
| A personal organization's change goes to the person; an organization's goes to the organization when it is active. | A personal organization's id is the person's. |
| LangGraph's checkpoint tables are created by the migration pipeline, not at service boot. | `db:migrate` is the only writer of schema. |
| A partial unique index makes "one live turn per conversation" a schema fact. | Opening a turn cannot race a read-then-write. |
| Entitlements are keyed by `(owner_type, owner_id)` and a trigger grants the free plan on creation. | Every owner has a plan without a background job. |
| Identity tables keep Better Auth's model and field names. | Its Drizzle adapter resolves by name; renaming breaks the adapter. |
| A personal organization holds one person and its id is the person's. | Every organization-scoped row already stores that id, so nothing moves, and membership-based code has a row for both kinds of organization. |
| A personal organization is never shared: no invitations, no removals, no role changes. | A per-seat price with an invitable one-person organization is a different product. |

## Configuration, tooling and environments

| Decision | Why |
| --- | --- |
| Env loading mirrors Next's file layering and per-variable precedence; an already-exported variable wins, and `.env.local` is skipped under test. | A machine copy must not shadow test values. |
| The app's Stack key bypasses RLS, so the leak gate runs over source before the build and over `.next/static` afterwards with real values. | A key that can read everything must be proven not to ship. |
| One EC P-256 key pair signs every stack token; opaque `sb_` keys are what clients hold; the app DSN is derived. | There is deliberately no `JWT_SECRET`, `ANON_KEY` or `SERVICE_ROLE_KEY` to rotate separately. |
| A minted token's `iat` sits a minute behind its creation. | PostgREST rejects future-issued tokens (`PGRST303`) while verifiers accept at-or-before now. |
| Value JSON is written single-quoted into the stack env file, which is rewritten idempotently. | `parseEnv` reads single quotes literally, and rewriting must not produce diff churn. |
| The document and canvas services refuse to start without their secret and database. | Without them they cannot tell a browser token from a forgery or persist content; there is no safe default. |
| Each service reads the repository's environment files itself and imports nothing from the Next app. | A service must not depend on the app's configuration loader. |
| Every process reads its environment through `@v2/config/env/read`, and a required list is the type of the values it returns. | One rule for a blank, whitespace-only or missing value; a required name cannot be skipped by a later read. |
| Model providers and their dialects stay inside the agent service; the AI SDK's UI types are UI types. | A provider change must not touch the web app. |
| Database suites run one file at a time. | Each boots PGlite and applies every migration; in parallel they starve each other and time out. |
| Every task starts at the repository root; packages define what the root aggregates. | No one should need to `cd` into a package. |
| One ESLint preset, which each package calls with its own `tsconfigRootDir`. | Type-aware rules resolve the package's tsconfig and no package restates a rule list. |
| One Vitest preset, extended by every package. | One runner configuration; a package cannot drift from the shared options. |
| The web app keeps Next's parser layer but not its plugin layer; the shared preset owns `typescript-eslint`. | Next's core-web-vitals preset registers the same plugin from its own resolved instance, which flat config rejects as a redefinition. |
| The sandbox database loads `embedded-postgres` from its state directory, as CommonJS or ESM. | The package lives beside the state it serves rather than next to the script, and either entry point must work. |
| Seed and migration are idempotent, so an existing database is the normal case. | `db:setup` runs on every `db:up` without wiping the developer's data. |
| The canvas lease's DDL and SQL stay in `@v2/db`. | One package owns schema and SQL. |
| Claim, renew and release live once in `apps/collab`'s `RoomLeases` over a `RoomLeaseStore`; a Postgres adapter serves document rooms and a SQLite adapter serves canvas rooms. A failed renewal stops the owner from serving the room: canvas closes the room and document closes its connections. | The canvas renewal used to re-take the row after another instance took the room, so a lost lease was never reported. |

## Open questions

- Whether a shared approval inbox is needed: v2 threads are per person, so a
  card is shown only to its requester.
- Whether the twelve shortcuts filed on 2026-12-08 (#142–#153) are worth fixing
  in this milestone or deferred; each issue states its own evidence.
