# The tool wire: one catalogue, compacted until a turn fits a minute

Status: accepted · Date: 2026-12-08

## Context

An agent run binds every capability in the registry on every model call — one
catalogue, no per-surface slice, no classifier. That decision is what makes the
model the same agent on the dashboard and in a workspace. It also puts the whole
catalogue in every request.

Measured against the Groq free tier (`openai/gpt-oss-120b`, 8,000 tokens per
minute), a dashboard turn that reads the workspace list and creates one canvas
needs three model calls: reason, reason after the list, and the answer. With the
catalogue as it was published — 15,595 characters, about 3,660 tokens per call —
three calls need roughly 11,000 tokens. The provider refused the third call:

```
Rate limit reached … on tokens per minute (TPM): Limit 8000, Used 7055, Requested 3788
```

Two successful calls spent 7,039 input and 223 output tokens; the conversation
itself was 300 tokens. The schemas were 90% of every request, so the transcript
was never the problem and trimming the inputs and outputs of tool calls would
not have helped.

## Decision

**Keep one catalogue. Compact what the model reads.**

1. **The wire drops validator-only keywords.** `@langchain/core`'s JSON-schema
   conversion emits every limit the capability validates — `pattern`,
   `minLength`, `maxLength`, `minItems`, `maxItems`, `minimum`, `maximum`,
   `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `uniqueItems` — plus
   `$schema` and `additionalProperties`. The model cannot use them to choose or
   shape a call, and each costs a field's worth of tokens. The capability still
   parses with the full schema, so a wrong value is still refused; the wire is a
   view of the input, not a second validation rule.
2. **Descriptions are one terse line.** Each capability's `description` is the
   text the model reads and the approval card shows, so it stays in one place
   and says what the tool does, not how to use it. Page size, replay keys and
   level defaults stay where the fields already say them.
3. **The catalogue has a character budget in code.** `CATALOGUE_CHARS_BUDGET` in
   `apps/agent/src/agent/wire.ts` is 10,000, and `wire.test.ts` fails when the
   catalogue grows past it or when a description stops being one line. The
   budget is characters because that is what the wire is; at the measured 4.3
   characters per token it is about 2,320 tokens per call.

## What it bought

| | Before | After |
| --- | --- | --- |
| catalogue | 15,595 chars | 9,932 chars |
| one call | ~3,660 tokens | ~2,180 tokens |
| two-tool turn (3 calls) | ~11,000 → refused | 6,546 in + 743 out = **7,289**, finished |

The verified turn is the reported failure, reproduced sentence for sentence:
"create a diagram on a canvas" on the dashboard, which calls `workspace.list`
and `canvas.create` and ends `idle` with three boxes on the canvas.

## What it does not buy

The catalogue is still about 2,200 tokens per call, so a turn that needs three
tool calls — four model calls — exceeds 8,000 tokens per minute. A free-tier
minute fits a two-tool turn, not a four-call one. That is a property of an eager
28-tool catalogue, not of the compaction: dropping the limits and the prose is
what a catalogue of this shape can give up without losing a capability.

Applications that carry a much larger catalogue do not solve this by trimming
text. They stop sending every definition eagerly:

- **Deferred tool loading.** Anthropic's tool search tool and OpenAI's
  `tool_search` mark definitions `defer_loading`, load only the few a task needs,
  and report 85%+ fewer definition tokens. The catalogue stays one catalogue; the
  model discovers it instead of receiving it.
- **Progressive discovery in MCP hosts.** The Model Context Protocol's client
  guidance recommends a `search_tools` meta-tool once definitions take a
  measurable share of the window (it suggests a 1–5% threshold), loading full
  definitions on demand.
- **A proxy interface.** Atlassian's MCP compression exposes
  `get_tool_schema`/`invoke_tool` instead of dozens of definitions, expanding one
  schema when the model asks for it.
- **A bigger budget.** A paid tier or a model with a larger per-minute limit is
  the direct fix when the catalogue is legitimately large; honouring the
  provider's `retry-after` is the fallback when a minute is merely crowded.

This record does not adopt deferred loading. At 28 tools the compacted eager
catalogue fits the turns this product's dashboard performs, the model's tool
selection is best when it sees the whole catalogue, and a discovery step would
add a call to every turn — which is the resource this budget is short of. The
next step, if the catalogue keeps growing, is measured discovery, not more
prose-trimming.

## Consequences

- A capability that adds a field now pays for it out of a fixed budget; the
  failing test names the catalogue size, and the fix is a smaller schema or a
  deliberate budget change with this record updated.
- The limits live only in the capability. A model that ignores a `maxLength` is
  refused by `authorize` rather than corrected by the provider, and the refusal
  reads as "that item could not be found", which is the existing behaviour for
  an input that does not parse.
- Descriptions are product copy on the approval card and prompt text for the
  model at once. They are kept short because both readers are served by a
  sentence, not because the wire needs saving.
- The test suite pins the shape of the wire: a strict JSON schema, limits gone,
  `required` and `enum` intact, and the two shape hints (`text`, `note`) that a
  field name cannot carry.

## Alternatives considered

- **A per-surface slice of the catalogue.** Rejected earlier: the product's whole
  premise is one agent that can act from every page, and a slice is a classifier
  by another name.
- **Dropping limits from the capability's own schema.** Rejected: the limits are
  the capability's contract, and `registry.test.ts` still asserts that an
  over-long text or a 51st shape is refused.
- **Merging canvas verbs to save wrapper tokens.** `align`, `stack`,
  `distribute`, `place` and `move` each cost about 350 characters. Merging them
  into one verb with a mode enum would save roughly 1,000 characters and change
  the approval and activity surface; it is a product decision, not a wire one,
  and it is not needed for a two-tool turn.
- **Sending only tool names and outcomes, not schemas.** Rejected: the model
  cannot fill an argument it cannot see, and the provider validates the shape it
  was given.
