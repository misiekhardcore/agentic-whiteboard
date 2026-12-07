# The agent surface: every capability is a tool, the treatment decides the answer

Status: accepted
Date: 2026-12-07

## Context

The registry is the only inventory of semantic operations, and the agent's tool
list is a consequence of it. Earlier slices decided exposure with a `callers`
list: a capability listing `agent` was projected as a tool, one listing only
`human` declared nothing at all. That made "the model cannot reach it" also mean
"the product says nothing about how the model treats it", and it put two
vocabularies around one question — who may call it, and what the agent answers.

## Decision

Every capability is a tool. `createToolCatalog().definitions()` binds the whole
registry, and `defineCapability` derives a model schema for every capability from
its own input. There is no projection flag and no `callers` list.

What differs is the **treatment**, declared on the capability:

| Treatment       | Declaration                                 | What the agent does                                                                                    |
| --------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Action          | nothing beyond `effect`                     | Calls it through the kernel, parking the call first when the capability declares an `approval`.        |
| Guidance        | `guidance: { family, route, action, steps }` | Acts not at all. Answers in one ordinary message: the family's reason, the pages, the controls, the route. |
| Human-only      | `humanOnly: { reason }`                     | Acts not at all and offers no instructions. Names the recorded reason the agent cannot stand in.        |

A person's click and the agent's call reach the same capability, the same
`authorize` and the same `run`. Handling the two actors is the programmer's
responsibility, not a declaration's: the kernel answers the agent with the
treatment, and a person's call performs the operation. `invoke` and the agent
catalog resolve the treatment **before** `authorize`, so an account-owned action
never needs a row the agent cannot load and a stubbed port cannot turn the answer
into "that item could not be found".

### A treatment is never approved

An approval is a person answering for a call the agent can make. A guidance or
human-only capability performs nothing, so it has nothing to approve;
`agent-surface.test.ts` fails if one declares `approval`, and fails if an
`approval` is declared on a capability the agent does not act through. Parking
one would promise an action that never happens.

### The guidance list is closed

Four families are guidance-only because they act on the account rather than
inside a workspace: `billing`, `organization`, `profile`, `credentials`. The
reasons live once, in `GUIDANCE_FAMILY_REASONS`, and are snapshot-tested.

They are excluded, not gated. An approval is one person answering for a change
inside a workspace; it cannot take custody of a payment method, sign a contract,
move authority between people or end every session somebody holds. A wrong
charge or an ownership transfer is not a diff a later revert can undo.

The list is closed because who owns the action decides it, not risk. A member
can remove another member, so organization actions are not "too dangerous";
destructive workspace actions stay available and gated by their declared
approvals.

### Guidance is an ordinary message

The agent says the record back as one normal reply: the reason it cannot act,
the ordered pages and controls, and the route the person opens. `guidanceText`
composes that text from the record, so the words are still held in code and
versioned with the routes rather than written by the model. There is no card and
no second surface in the conversation.

Because the record is content, `guidanceRoutes.test.ts` fails when it names a
path the app's route table no longer stores, so a moved settings page breaks a
test rather than sending somebody to a 404.

### Records, not retrieval

The eleven records are deterministic: a fixed family, a fixed route, fixed
controls and a fixed outcome. They belong in code as the tool's answer, which is
deterministic, snapshot-tested and free. Retrieval is the right tool for the
other kind of help content — unbounded editorial docs whose answers are prose
and whose set grows — which this product does not have yet; that is tracked as
its own ticket rather than folded into this declaration.

## What is not built here

- **Profile and credentials have no capability yet.** Settings reads the session
  and offers no profile or password change, and identity keeps sign-in, sign-up,
  password reset and sign-out as pre-auth server actions (there is no actor
  before sign-in). Their records are written with the capability that
  introduces one.
- **Chat threads are recorded, not declared.** `HUMAN_ONLY_REASONS` carries the
  `chat-threads` reason now so #128's first capability cannot ship as guidance
  or as a gate. No `chat.thread` capability exists yet.
- **The conversation does not yet produce a guidance answer from a live model
  call.** The catalog resolves the treatment and returns the text as the tool
  result, but the workspace conversation currently binds workspace tools only;
  the four demo phrases ("Remove Dana from the team", "cancel my plan", "change
  my password", "rename me to Dana") therefore are not exercised end to end.

## Consequences

- Adding a capability adds a tool automatically; the treatment is the only
  question an author answers, and a test fails if an account-owned capability
  ships without its record.
- Removing `callers` means the kernel no longer knows "this operation is for
  people only". That is now the treatment's job, and the test suite holds the
  families that must declare one.
- `registry.test.ts` asserts the projection as a property — every capability has
  a model schema, and `definitions()` has exactly one entry per capability — so
  adding a tool edits no test.
