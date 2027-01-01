---
name: delete-comment
description: "Use when a comment audit is requested: inventory every comment, classify it as tautology, excuse, stale or decision record, delete it, move decisions into an architecture record, file issues for shortcuts, and report the lines removed."
---

# Delete a comment correctly

A comment is either a fact the code can state, a shortcut someone wanted to look
decided, a fact that is no longer true, or a decision that belongs in an
architecture record. Only the fourth is worth keeping, and it does not belong
next to the code.

This repository bans comments in TypeScript
([comment-free-code](../../../docs/architecture/comment-free-code.md)). Use this
skill to clear a tree that still has them — a restored branch, an upstream
import, or a new package — and to handle each one the same way every time.

## 1. Inventory

Run the extractor from the repository root:

```bash
python3 .agents/skills/delete-comment/scripts/extract-comments.py \
  --out /tmp/comments.json apps packages scripts
```

It walks the given directories, skips `node_modules`, `.next`, `dist`, build and
coverage output, and understands strings, template literals and regex literals,
so a `//` inside a URL is not a comment. It writes one record per comment: file,
start and end line, kind (`line` or `block`) and text.

Then produce a readable inventory:

```bash
python3 .agents/skills/delete-comment/scripts/inventory.py /tmp/comments.json > /tmp/inventory.txt
```

Work through it by area, not by file, so one reviewer sees a context whole.

## 2. Classify

Every comment gets exactly one label.

| Label | Test | Examples |
| --- | --- | --- |
| **Tautology** | The name, type or signature already says it. | `/** The port it listens on */` above `port: number`; `// Opens the portal` above `openPortal()`. |
| **Excuse** | It makes a shortcut, limitation, duplication or temporary state read as a decision. | "A test cannot read mail, so it marks the address verified"; "this is process-local until a shared store exists". |
| **Stale** | It names code, a table, a route or a behaviour that no longer exists, or contradicts the code beside it. | A comment naming `agent_approval` after the record moved into the checkpoint; "v1's card" in a tree with no v1. |
| **Decision Record** | It states an important, non-obvious rule: a trade-off, invariant, ordering constraint, upstream quirk, security or refusal rule. | "An approval lends no authority: the approver is re-authorized at commit"; "the reaper needs a grace window or it retires the turn the request just brought". |

Verify stale claims before calling them stale: grep for the symbol, the route or
the file the comment names. A comment that turns out to be accurate is not stale.

Be strict about Decision Record. A paragraph describing what a module does is
tautology at length. If the code, a test name or a type can carry the fact, it is
not a decision.

## 3. Delete

Check the tree is clean first, so the diff is reviewable:

```bash
git status --short
```

Delete every classified comment:

```bash
python3 .agents/skills/delete-comment/scripts/delete-comments.py /tmp/comments.json
```

The script removes whole comment lines, unwraps `{/* … */}` JSX comments, and
keeps the directives the toolchain reads (`eslint-disable`, `@ts-expect-error`,
`prettier-ignore`, `/// <reference>`, `istanbul`, `global`, `exported`,
`tslint:`). A directive is behaviour, not prose: removing it would change what a
tool does.

Then format and verify:

```bash
npx prettier --write $(git diff --name-only)
pnpm typecheck && pnpm lint && pnpm test
```

A comment that was the only content of a block leaves an empty `catch {}` or an
empty `if` behind; lint names it. Fix the code so the emptiness is explicit
(`revision = null`), or file the fix as an issue if the emptiness is the shortcut
being removed. Never add a lint suppression to get past it.

Confirm the count reaches zero:

```bash
python3 .agents/skills/delete-comment/scripts/extract-comments.py \
  --out /tmp/after.json apps packages scripts
```

Only directive comments may remain.

## 4. Move decisions into an architecture record

Every Decision Record becomes an entry in `docs/architecture/`. Prefer the
existing topical record; use `docs/architecture/decision-log.md` for decisions
that have no topic of their own. Write the rule, not the story: one row per
decision, with the reason in the third column.

Never preserve a decision as a new comment or as a doc block above the code, and
never leave a "see ADR" pointer in the source: the lint rule would reject it, and
a pointer is not the decision.

## 5. File an issue for every excuse

An excuse is a defect that was argued into looking intentional. Delete the prose
and open a GitHub issue with:

- the behaviour, in one sentence, as a user or operator sees it;
- the file and symbol, so the issue is actionable;
- why it is a shortcut, not a decision;
- what "fixed" means, including the test that would prove it.

Use the `github` integration for this repository. Do not fix the shortcut as part
of the audit unless it is a one-line correctness fix required to keep lint green.

## 6. Report

State, with numbers:

- comments classified per label, per area;
- lines removed (use `git diff --numstat` to sum deletions, and subtract lines
  added by formatter reflow);
- decisions written to which record;
- issues opened, by number;
- the checks that ran and their result, and anything that could not run.

An estimate is not a measurement: quote the diff, not an average per file.
