# Agent approvals: a declared gate, a parked interrupt and a decision record

Status: accepted · Date: 2026-12-05 · Issue #79 · Builds on
[agent-service](agent-service.md)

## Context

The agent now calls the same capabilities a person does. Most of those calls are
ordinary: an added block, a renamed field, a moved card. Two kinds are not. A
write that removes something the product cannot restore — a workspace, a
document, a comment thread, a task, a media row — must not happen because a
model misheard. A write that can be undone but must not happen silently —
archiving a workspace, which closes every open editor, and `revertChange`, which
takes back somebody's change — must not happen without its person seeing it.

v1 answered this with "every write is a proposal" and a signed approval token
carried by the browser. Both are wrong for v2. Gating every write makes an
ordinary edit wait for a modal, and a token signed for one conversation could resume another. v2 already has a durable graph, a checkpoint and a run row, so
the gate can be a property of the capability and a policy the agent's own loop
consults.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Declaration | `approval: "destructive" \| "always"` on the capability, beside `callers`. `defineCapability` refuses an approval on a read, on a capability the agent cannot call, or without an `approvalCard`. | The capability is the only source of approval. A prompt, a model message or a tool argument cannot promote an ordinary write into a gate or demote a gated one. |
| Card | `approvalCard(context, input, resource)` returns the title, the exact target name and the consequence, built from the row `authorize` loaded. | The card is generated server-side from the same authorization as the write, so it names the real workspace rather than an id, and the model contributes none of it. |
| Ordinary writes | A write that declares neither value runs in the `tools` node and is verified if it declares `verify`. | "Add a risks section" should appear in the document, not behind a card. |
| Parking | `humanInTheLoopMiddleware({ interruptMode: "per_call" })` pauses each gated call as it starts, with `interruptOn` generated from the registry: one entry per capability that declares an approval. | The policy cannot drift from the capabilities, and a capability added with an approval cannot ship ungated. |
| What parks | The checkpoint alone. The suspended graph step holds the call's id, its name, the model's arguments and the description the middleware built from `prepare`; nothing is projected into a second table. | The checkpoint is already the record of a suspended step, and a projection is a second copy that can disagree with it. |
| Several calls | Each gated call is its own interrupt and its own card. Nothing batches two calls into one question, and answering one applies that call alone. | A person approves one change, not a shopping list, and a call that was declined must not take its sibling down with it. |
| The record | `agent_approval` holds only the decision: `(run_id, tool_call_id)`, the capability, `approved` or `rejected`, the person, an optional note and the time. A parked call has no row; one appears when it is answered. | Who answered what is the one fact a checkpoint cannot hold. Everything else would be a copy of what the interrupt already says. |
| Answer | `POST /approvals/decision` with `{ runId, toolCallId, decision, decidedByUserId }` and `approve`, `reject` or `revise`. The body names the parked call because the checkpoint does. | The card is a position in the thread, not a row id; the answer points at the same call the resume will run. |
| One answer | The record's primary key is the claim: the insert succeeds once, and a second answer reads `already-recorded` and answers `409`. The checkpoint is checked first, so an answer to a call that is no longer parked is refused too. | Two people answering the same card produce exactly one decision, and the second one changes nothing. |
| Authority | The approver is re-read as a member of the run's account at answer time and again at commit; the commit re-runs the capability's `authorize` as that person. | An approval lends no authority the approver did not already hold, and a change that revoked their access refuses the commit instead of applying it. |
| Commit | Behind the approval, the executor prepares the call from the checkpoint and runs the catalogue's `commit`, which re-authorizes as the approver and invokes the prepared arguments. | The call that runs is the call that was parked: its capability and input come from the interrupt, not from a second model attempt or a row. |
| Verification | `verify(context, input, output)` re-reads what the write changed and returns a conflict when it is not there. | A commit that reports success without the content is a conflict the caller has to see, and each capability owns what its own change looks like. |
| Decision order | The answer is recorded before the run is resumed. | The row is an honest record of what the person answered, not of what the resume then managed to apply; a resume that dies still leaves the answer on record. |
| Revise | A revision is a rejection carrying the person's note, which the middleware hands the model as the call's result; the service composes that text from the interrupt's description. There is no replan budget. | The person's answer is the answer. Counting declines to stop the third one is a product guess the requester did not ask for. |
| Expiry | None. A card is answerable for as long as its run is `awaiting_approval`. | A parked run can be stopped, and a stop is the person's own act; a timer would silently retire work nobody was told about. |
| People | A person's own archive or restore invokes the capability directly, with no decision record. | The gate is a property of the agent's call, not of the capability's callers. |

## Flow

```text
model ──► tool call ──► budget ──► authority ──► approval policy
                                                    │
                          declared approval ──► interrupt (per call)
                                                    │
                             checkpoint holds the card
                                                    │
                          person answers ──► decision record ──┐
                                                    │          │
                    approve ──► executor ──► commit ──► authorize as approver ──► invoke
                    reject  ──► readable result with the note, no change
                    revise  ──► the same, worded as a re-plan
              ordinary write ──► executor ──► invoke ──► verify
```

## Failure modes

| Failure | Handling |
| --- | --- |
| The process dies while parked | The run is already `awaiting_approval`, its lease released. Any process answers the card and resumes from the checkpoint. |
| The person answers twice | The second insert hits the record's primary key, and the answer is `409`: nothing is decided twice. |
| A card is answered twice | The record refuses the second answer; the reload does not offer an answered call again, even while a sibling interrupt still holds the superstep. |
| Another person answers | The run's requester is the only person the card was shown to; anyone else is refused before the record is written. |
| The run was stopped meanwhile | `reopenRun` only matches `awaiting_approval`, so a stopped run stays stopped and the answer is `409`. |
| The approver lost their authority | The commit refuses before the handler runs and names the operation; nothing is applied. |
| The write lands but the re-read does not see it | The tool result is a conflict naming what was expected. |
| The resume fails after an approval | The run is closed `failed` and the answer stays on record; the failure is logged, and the thread says the run failed. |

## Alternatives considered

- **A hand-built `interrupt` node.** The gate, the `approve`, `reject` and
  `revise` nodes and the row write are graph steps. It keeps the row as the
  door, but the policy is a second list beside the registry and every answer is
  a node to route between.
- **Chosen: LangChain's `humanInTheLoopMiddleware`.** One `interruptOn` map
  generated from the registry, one interrupt per gated call keyed by its id, and
  the checkpoint as the whole record of what is parked. The decision table is
  the only thing the graph cannot hold.
- **The row as a projection of the interrupt.** Written after the run suspends,
  with the expiry, the requester and a copy of the card. It made the row a second
  source of truth, and every read had to reconcile it with the checkpoint.

## Deferred

- Attribution of an agent's write in the content and its gutter (#80); the room
  owner already records the agent's run as the writer.
- The audit trail of a decision and its commit (#85): the record says who
  answered and how, not what the write then did.
- `revertChange` and workspace delete (#87). Both are gated the day they declare
  their approval; `registry.test.ts` enumerates the declared gates so neither can
  ship ungated.
- A card answered by someone other than the person who asked. v2 threads are per
  person, so the card is only shown to the requester; a shared approval inbox is
  a later decision.
