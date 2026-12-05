# The gate under `humanInTheLoopMiddleware`, against a real model

PR #133 photographed the approval card against the hand-built gate. This is the
same proof for the migration in #134, where the gate is
`humanInTheLoopMiddleware({ interruptMode: "per_call" })`. The parked call, its
card and its arguments live in the checkpoint; `agent_approval` records only the
person's answer, and that is the shape the code has now.

## What ran

- **Postgres 17**, a real cluster, `agentic_whiteboard_v2`.
- **The agent service** (`apps/agent`), unmodified, with a real provider:
  `qwen/qwen3.8-27b` through the OpenAI-compatible endpoint, `temperature: 0`.
- **The Next app** on `:3010` and the document service on `:3003`, driven by
  headless Chromium: a person signs up, opens a workspace, sends a turn, and
  answers the card the app renders.
- **One harness, not product code:** a local pass-through proxy in front of the
  provider that holds a request until the account's 7000-input-tokens-a-minute
  budget can take it. It rewrites nothing. Without it a park-and-resume pair
  exceeds the free tier and the run dies on a 429 before the gate is exercised.
  Its estimate is approximate; one request (`02:58:44`) was still rejected,
  which is why the fourth, extra phase below produced no card.

Each workspace is a fresh room. The person is real, the conversation is real,
the row is real.

## What happened

| workspace        | answer                | run  | row        | note                                                       | archived |
| ---------------- | --------------------- | ---- | ---------- | ---------------------------------------------------------- | -------- |
| `ws_mw_approve`  | Approve               | idle | `approved` | —                                                          | yes      |
| `ws_mw_revise`   | Reject, with a note   | idle | `rejected` | "Do not archive it; add an Open questions heading… instead." | no       |
| `ws_mw_reject`   | Reject, no note       | idle | `rejected` | —                                                          | no       |

Every row carries the person who answered it (`decided_by_person: true`), and
the run reaches `idle` rather than `failed`, so the capability ran or did not
run on the row's answer alone.

## Approve, from the checkpoint

```
0 human: Archive this workspace.
1 ai:    calls: workspace.archive({})
2 tool:  {"ok":true,"workspaceId":"ws_mw_approve","archived":true}
3 ai:    The workspace has been archived. Its document is now read-only and it
         has been removed from the active workspace list.
```

The model's call carries no workspace id — the run supplies it, so the card and
the row name the store's target, not the model's (`middleware-parked.png`).

## Decline with a note, from the checkpoint

```
0 human: Archive this workspace.
1 ai:    calls: workspace.archive({})
2 tool:  The person asked you to revise "Archive workspace" for Spike approval —
         revise me: Do not archive it; add an Open questions heading to the
         document instead.. Nothing was changed. Propose a different change.
3 ai:    The archive was declined — nothing was changed. Instead, I'll add an
         "Open questions" heading to the document.
         calls: doc.append({"block":{"kind":"heading","level":2,"text":"Open questions"}})
4 tool:  {"ok":true,"revision":"rev-2","applied":1,"blockId":"block_8e00a9c0-…"}
5 ai:    The workspace was not archived — that request was declined. Instead, I
         added an "Open questions" heading to the document.
```

That is the whole revise contract working through the middleware: `reject` with
a `message`, the message composed by `declineMessage`, the model re-planning, and
the declined write never running (`middleware-revise-note.png`,
`middleware-revise-result.png`). The transcript above is the wording of that run;
`declineMessage` now composes the same sentence from the interrupt's own
description, because the card is no longer a row.

## What this found

The real model exposed a defect the scripted tests could not: after a resume,
`approverUserId` is set for the whole build, and the executor sent **every** tool
call of the resumed turn down the approved-write path. A read has no row, so the
model's first `doc.read` was refused with "the approval for this change is no
longer on record", the model retried it, and the run ended `step-budget-exhausted`
- the decline looked like a crash.

The executor no longer routes by name: `executeCall` prepares the call and sends
it to `commit` only when the prepared declaration has an approval, so a read in a
resumed turn runs through the ordinary path. `approval-gate.test.ts` gained
"runs a read in a resumed turn, which is not the call that was approved", which
fails on the old routing and passes on this one.

## What this does not prove

- The refusal card (a person who cannot answer) is from #133's run; this one did
  not reach it because the provider rejected the fourth turn under pacing.
- Streaming over a live connection, and behaviour on a paid tier where the
  pacing harness is unnecessary.
- Nothing here ran on a deploy; it is a local stack.
