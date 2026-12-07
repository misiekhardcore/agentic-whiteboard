# The agent surface: every capability declares its treatment

Status: accepted
Date: 2026-12-07

## Context

The agent's tool list is a consequence of the registry: `agentCapabilities`
filters by `callers`, `createToolCatalog().definitions()` binds the ones that
declare a `tool` projection, and `approvalGatedCapabilities` feeds the
middleware's `interruptOn`. That decides what the model may call, but not what
it answers when it may not.

A capability with `callers: ["human"]` used to declare nothing at all, so "the
model cannot reach it" also meant "the product says nothing about how the model
treats it". Adding a billing or team operation could therefore ship with no
decision, and a person asking the agent to cancel a plan or remove a member got
whatever the model improvised.

## Decision

Every capability declares exactly one of three treatments, beside `callers`,
`approval` and `authorize`:

| Treatment       | Declaration                                   | What the agent does                                                                  |
| --------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| Tool            | `callers` lists `agent` and `tool` is declared | Calls it through the kernel, with an approval when the capability declares one.       |
| Guidance        | `guidance: { family, route, action, steps }`   | Does not act. Answers with a steps card: the reason, the pages, the controls.         |
| Human-only      | `humanOnly: { reason }`                        | Does not act and offers no card. It names the control and stops, with a recorded why. |

Silence is not an outcome. `agent-surface.test.ts` enumerates the registry and
fails unless every capability is agent-invocable, carries a guidance record, or
declares a human-only reason.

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

### Enforcement is a refusal, not a hidden tool

`invoke` is the only call path. When an agent caller reaches a capability it may
not call, and that capability holds a guidance record, the refusal carries the
record (`code: "not-a-caller"` plus `guidance`). Hiding the tool is therefore not
the protection, and parking a call behind an approval is not a substitute: the
answer is the instructions the person can follow.

Guidance is content and is versioned with the routes. `guidanceRoutes.test.ts`
fails when a record names a path the app's route table no longer stores, so a
moved settings page breaks a test rather than sending somebody to a 404.

### What is not built here

- **Profile and credentials have no capability yet.** Settings reads the session
  and offers no profile or password change, and identity keeps sign-in, sign-up,
  password reset and sign-out as pre-auth server actions (there is no actor
  before sign-in). Their records are written with the capability that
  introduces one; nothing is hand-listed in the meantime.
- **Chat threads are recorded, not declared.** `HUMAN_ONLY_REASONS` carries the
  `chat-threads` reason now so #128's first capability cannot ship as a card or
  as a gate. No `chat.thread` capability exists yet.
- **The conversation does not yet receive a guidance record.** The steps card
  (`apps/web/src/ui/agent/StepsCard.tsx`) is the shared surface, but no agent
  path produces a guidance answer today: the workspace conversation is bound to
  workspace tools and the dashboard conversion agent is a later slice. When it
  lands, it renders the capability's record through this card rather than
  asking the model to write instructions.

## Consequences

- Adding a capability forces the decision: a missing declaration fails the
  registry test.
- Adding an exclusion forces a reason: a human-only capability must name a key
  in `HUMAN_ONLY_REASONS`, and a guidance record must name a closed family.
- `registry.test.ts` asserts the projection as a property — one tool per
  projected capability, every projected capability agent-callable with a model
  schema — so adding a tool edits no test.
