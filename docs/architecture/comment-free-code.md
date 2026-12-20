# Comment-free code: the code states the fact, the record states the decision

Status: accepted · Date: 2026-12-08 · Supersedes the "comments explain why"
convention in the earlier agent guide

## Context

The v2 branch carried 1,446 comments across 315 TypeScript and JavaScript files,
3,378 lines of prose living beside the code. Sorting them by what they actually did left
four kinds:

| Kind | What it looked like | What it cost |
| --- | --- | --- |
| Tautology | "The port the room owner listens on" above `port: number` | The comment and the declaration can drift; the reader pays twice for the same fact. |
| Excuse | "A test cannot read mail, so it marks the address verified" | The prose made a shortcut read as a decision, so the shortcut survived review and spread. |
| Stale | "`agent_approval` records the answer" after the table was folded into the checkpoint | A reader trusts a sentence the compiler never checks. |
| Decision record | "A decline note is a revise: the agent re-plans with it" | Real reasoning, hidden in a place no architecture review reads, and invisible in the PR that needs it. |

The first three are how comments fail. The fourth is why they were written at
all: the codebase has genuinely non-obvious rules — approval gates, one owner
per fact, room revocation, a webhook as the only entitlement writer — and those
rules deserve to outlive the line they were written next to. A comment is the
worst home for them: unversioned, unlinked, and read by nobody who reviews the
architecture.

The third kind is also how a codebase ends up with two descriptions of itself.
Once a comment is stale, the code and the prose disagree, and the comment wins
because it is the one written in sentences.

## Decision

**Source contains no comments.** The shared ESLint preset
([packages/config/eslint/base.mjs](../../packages/config/eslint/base.mjs))
reports every comment as an error through the local `v2/no-comments` rule
([packages/config/eslint/rules/no-comments.mjs](../../packages/config/eslint/rules/no-comments.mjs)).
The only exceptions are directives the toolchain itself reads:

- `eslint-disable`, `eslint-enable`, `eslint-env`
- `@ts-expect-error`, `@ts-ignore`
- `prettier-ignore`, `turbopackIgnore`
- `/// <reference … />`
- `istanbul`, `global`, `exported`, `tslint:`

A directive is not a comment: it changes what a tool does, and removing it would
change behaviour. Everything else must leave the source.

## What replaces a comment

| The comment said | Its replacement |
| --- | --- |
| what a value or function is | the name, the type, and the smallest useful signature |
| which rule the next line encodes | one exported, named rule in the owning package, with a test named for the rule |
| why an ordering or a refusal exists | an entry in `docs/architecture/`, linked from the pull request |
| why a test exists | the test's own name and the assertion it makes |
| that a shortcut is temporary | an issue, with the shortcut named in it; the prose must not make it look decided |

The rule is not "explain less": it is "put the explanation where it can be
checked". A decision goes in an architecture record because the record is
reviewed, dated and linked. A behaviour goes in a test because the test fails
when the behaviour changes. Everything else was narration.

## Consequences

- Every recovered decision from the 2026-12-08 audit is in
  [decision-log](decision-log.md), grouped by context.
- The audit found twelve shortcuts that had been justified in prose. Each one
  is now a GitHub issue (#142–#153), and its comment is gone, so the code reads
  as unfinished where it is unfinished instead of as decided.
- New code cannot reintroduce the problem: `pnpm lint` fails on the first
  comment a contributor adds.
- `pnpm verify` counts one fewer gate than before? No — the rule rides the
  existing lint configuration every package already runs.
- Documentation is now a requirement of the change, not a courtesy: a decision
  that only exists in a pull-request conversation has nowhere else to live.
- Tool configuration follows the same rule as application code: a preset that
  needs to explain itself gets a sentence in this record instead.

## Alternatives considered

- **Keep "why" comments and ban only tautologies.** The line between a why and a
  what is a judgement call made per reviewer; the audit found 342 comments in
  one app that their author called decision records, most of which restated the
  module. A rule that needs a judgement call to enforce is not enforceable.
- **Ban only inline comments, keep doc blocks.** The failure mode is not the
  comment's geography. A doc block above a field restates the field just as
  reliably as a trailing one.
- **A separate `docs/` file per module.** It keeps the prose close but creates a
  second tree to keep in sync, and the audit showed the prose rots exactly where
  nothing forces it to be read.
- **Chosen: no comments, a lint rule, and the decision log.** One place for
  decisions, one gate, and no third description of the code.
