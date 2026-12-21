# The agent surface: every capability is a tool, and a few answer instead of acting

Status: accepted
Date: 2026-12-07

## Context

The registry is the only inventory of semantic operations, and the agent's tool
list is a consequence of it. An earlier slice decided exposure with a `callers`
list: a capability listing `agent` was projected as a tool, one listing only
`human` declared nothing at all. That made "the model cannot reach it" also mean
"the product says nothing about how the model treats it", and it put two
vocabularies around one question — who may call it, and what the agent answers.

The first attempt at a v2 answer kept the kernel out of it and declared the
answer instead: `guidance` records with a closed family list, `humanOnly` reason
keys, a resolver consulted before `authorize`, and a snapshot of the wording.
Review rejected that shape, and rightly. It was a second vocabulary beside the
first, it moved the decision out of the handler that knows what the operation
does, and everything it carried became one string.

## Decision

**Every capability is a tool.** `createToolCatalog().definitions()` binds the
whole registry, and `defineCapability` derives a model schema for every
capability from its own input. There is no projection flag, no `callers` list and
no declaration of what the agent "treats" a capability as.

**What the agent does with a call is the capability's own `authorize` and
`run`.** A person's click and an agent's call reach the same two functions, so
handling the two actors is the programmer's job, in the place where the
operation's behaviour already lives:

| Case | `authorize` | `run` |
| --- | --- | --- |
| The agent may perform it | Returns a prepared call whose row is the loaded row, or `undefined` when there is none | Performs the operation |
| The agent answers instead | Returns a prepared call whose row is `AGENT_CALL` | Returns `refusal("forbidden", AGENT_ANSWERS[name])` |

`call.authorize` returns `{ args, row }` as a prepared call. The agent's `prepare` keeps it and `execute` hands it to `invoke`, so one agent call authorizes once. `commit` authorizes again as the approver and runs the handler with the row the approver saw, not the row `prepare` kept.

`AGENT_CALL` is a sentinel that carries no row. Authorization admitting the call
is the point: an organization-owned operation has nothing for the agent to load, and an absent port must not turn the answer into "that item could not
be found". The answer is then an ordinary tool result — the refusal's `error` —
which the model relays to the person. There is no card, no second surface and no
hint field to keep in sync.

Eleven capabilities answer this way today: the eight organization-owned operations
(`billing_read`, `billing_checkout`, `billing_portal`, `organization_read`,
`organization_create`, member invite/remove/changeRole) and three the agent
cannot stand in for (`workspace_create`, `doc_connection`, `doc_save`).

### The words live beside the capabilities

`packages/capabilities/src/agent-answer.ts` holds one markdown answer per
capability that answers, keyed by its name, with the whole message written inline:
the reason, what the person can do, and the link to the page. There is no builder
and no structured answer type — a capability returns the string as the refusal's
`error`, like any other tool result. It is content: versioned with the routes,
never written by the model, and deterministic, so no retrieval is involved.
`agentAnswerRoutes.test.ts` fails when an answer names a page the app's route table
no longer stores, so a moved settings page breaks a test rather than sending
somebody to a 404.

The organization-owned answers say why the agent cannot act: it acts for one person and
cannot take custody of a payment method or sign a contract, and these actions move
who holds authority over the organization rather than what is in a workspace. Neither
is something an approval can lend, because the approver is not necessarily the
person the action is about and a wrong charge or an ownership transfer is not a
diff a later revert can undo.

### A write is the capability that names its changes

`effect` is gone. A capability that declares `changes(output)` is a write: the
kernel publishes the datasets a successful call named, and an `approval` parks an
agent's call before it runs. A capability that declares none is a read. The last
exception — a capability that wrote but published nothing, so it needed an
`effect` to say so — is `doc_save`, which now answers the agent instead of
performing, so the declaration has no remaining job.

`registry.test.ts` holds the consequence: a capability that declares an
`approval` must name at least one change, so a gate can never park a call that
changes nothing.

### The run's fields are a convention, not a projection

`workspaceId` and `idempotencyKey` are the fields a run fills in. `define.ts`
strips those two names from every model schema, and the agent's catalog fills
them from the turn — the workspace the run was opened for, and
`(runId, tool-call id)`. One list, no per-capability declaration, and the model
is never asked for an id it must not invent.

## What is not built here

- **Profile and credentials have no capability yet.** Settings reads the session
  and offers no profile or password change, and identity keeps sign-in, sign-up,
  password reset and sign-out as pre-auth server actions (there is no actor
  before sign-in). An answer is written with the capability that introduces one.
- **Chat threads (#128) add their own answer with their capability.** There is no
  `chat.thread` capability yet, so there is no placeholder text for one.
- **The conversation does not yet produce an answer from a live model call.** The
  workspace conversation binds workspace tools only, so the four demo phrases
  ("Remove Dana from the team", "cancel my plan", "change my password", "rename
  me to Dana") are not exercised end to end.

## Consequences

- Adding a capability adds a tool automatically. Whether the agent may perform it
  is a line in its own `authorize` and `run`, not a declaration to keep in sync.
- Everything the previous shape carried — families, records, reason keys,
  snapshot, the pre-`authorize` resolver, the `humanOnly` narrowing — is deleted.
  The kernel has one path again: validate, authorize, run, publish.
- `agent-surface.test.ts` drives every answering capability through `invoke` with
  an agent actor against ports that fail if they are touched, so "the agent is
  answered without loading a row" is a behaviour the suite proves rather than a
  property a type declares.
- The organization-owned families are still closed by test: a new `billing.*`,
  `organization.*` or `member.*` capability without an answer fails the suite.
- `can()` is table-driven by `Actor["type"]` directly; the local translation from
  `user`/`agent` to `human`/`agent` was a rename of the type that already existed.
