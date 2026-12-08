# The model's capacity belongs to whoever supplies it

Status: accepted
Date: 2026-12-08

Supersedes the deleted `tool-schema-budget` record and the context-trimming,
half-budget-retry and recursion-limit rows it added to
[agent-service](agent-service.md).

## Context

Issue 88 started from a real failure: a three-tool turn on a free Groq key ended
as `model-rate-limited`, because eight thousand tokens a minute cannot carry four
model calls that each re-send a prompt and a tool catalogue.

The first answer made the app smaller than the provider: drop the
validator-only keywords from every tool schema, compress each description to one
line, cap the catalogue at ten thousand characters, trim the history to a
five-thousand-token budget, digest older tool results, truncate one oversized
result, and retry an oversized request at half the budget.

Each of those is the app deciding what the person may say, what the model may
read, and which constraints it may enforce. A capability's schema states what
`invoke` accepts; the transcript states what happened. Shrinking either is the
app second-guessing its own record to fit a model too small for the job, and the
shrinkage leaks: a truncated result is a wrong answer, a dropped constraint is
one the model cannot see, and a trimmed history is a turn the person watched
happen and the model never received.

## Decision

The agent sends the model what the app actually has: each capability's own model
schema, unchanged, and the conversation's messages, unchanged, with the system
prompt for the surface. No character cap, no token budget, no trimming, no
digesting, no truncation, no half-budget retry and no hand-set step limit.

A provider that cannot carry that is a deployment problem, not an app problem:
the operator supplies a model with the context window and rate the app needs. A
refusal is reported as the run's reason — `conversation-too-long` for a request
the provider says is too large, `model-rate-limited` for a rate that outlasts
the turn — and the panel tells the person, instead of the app quietly answering
from a shortened transcript.

Two behaviours stay, because neither shapes the app's own record:

- A rate-limited call waits for the window the provider names in the refusal
  (`retry-after`, `x-ratelimit-reset-tokens`, or "try again in 12.42s" in its
  message), at most three waits of at most a minute each, then ends the run
  honestly. Waiting is what a client of a rate-limited API does; the turn keeps
  its own messages and its own tools.
- Reads stay paged. A page with `nextCursor` is the capability's interface, not
  the agent's view of it: `doc.read` and `canvas.read` return a bounded answer
  and say what they left out.

## Consequences

- A free tier with an eight-thousand-token minute cannot finish a multi-tool
  turn; the run records that reason. A provider with a larger minute finishes it
  with no app-side change, and pointing at one is configuration:
  `OPENROUTER_API_KEY` with `OPENROUTER_MODEL_NAME`, or `AGENT_MODEL_BASE_URL`,
  `AGENT_MODEL_NAME`, `AGENT_MODEL_API_KEY`, including Gemini's
  OpenAI-compatible endpoint.
- The catalogue is larger and carries constraints the model previously never
  saw. A provider whose schema validator refuses a construct the app
  legitimately authors now refuses it visibly; that is a provider choice to
  change, not a constraint to delete from the model's copy.
- Validation is unchanged: `authorize` and `invoke` parse the full schema, and
  the model reads exactly that schema.
