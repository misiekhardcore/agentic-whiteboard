# Agent approvals: a declared gate, a parked interrupt and an approved row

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
| What parks | `when` reads only the capability, because the middleware runs it again on resume: a conditional gate has to answer from the same call. | A resume that changes the answer would skip a review the person already gave. |
| The row | The interrupt is the source of truth; `agent_approval` is its projection, written once per parked call by the agent service after the run suspends, unique on `(run_id, tool_call_id)`. | The checkpoint cannot hold the expiry, the requester or the twenty-four hours a card lives; a write per call keeps a reload, a second process and the commit reading one row. |
| Answer | `POST /approvals/:id/decision` with `approve`, `reject` or `revise`. One conditional update decides: the row must be pending, belong to this run and conversation, and not have expired. | Two concurrent answers produce exactly one winner, and another thread's approval is not this caller's to answer. |
| Authority | The approver is re-read as a member of the run's account at answer time and again at commit; the commit re-runs the capability's `authorize` as that person. | An approval lends no authority the approver did not already hold, and a change that revoked their access refuses the commit instead of applying it. |
| Commit | Behind the approval, an executor middleware runs the catalogue's `commit`, which reads the row — never the checkpoint — and refuses unless it is `approved`, still unexpired, and for this run and tool call. | The only door to a gated write is an approved row; a resume that claims approval with no row opens nothing. |
| Verification | `verify(context, input, output)` re-reads what the write changed and returns a conflict when it is not there. | A commit that reports success without the content is a conflict the caller has to see, and each capability owns what its own change looks like. |
| Revise | A revision is a rejection carrying the person's note, which the middleware hands the model as the call's result; the service composes that text and counts the declines with a note in the conversation. The third is the disagreement and says so. | Two replans is enough to land a different phrasing; more is the model guessing at an answer the person already gave. |
| Expiry | A card expires after a day; a late answer is refused and the row reads `expired`. | A decision that arrives later would apply to work whose context moved on. |
| People | A person's own archive or restore invokes the capability directly, with no approval row. | The gate is a property of the agent's call, not of the capability's callers. |
| Temporary controls | The insert-from-template control, its route and its e2e spec are deleted; the agent's `doc.append` and `doc.replace` are the write path. | The control existed only until the agent could write, and it is the ticket that replaces it. |

## Flow

```text
model ──► tool call ──► budget ──► authority ──► approval policy
                                                    │
                          declared approval ──► interrupt (per call)
                                                    │
                          person answers ──► decision ─┘
                                                    │
                    approve ──► executor ──► commit ──► authorize as approver ──► invoke
                    reject  ──► readable result with the note, no change
                    revise  ──► the same, worded as a re-plan (at most twice)
              ordinary write ──► executor ──► invoke ──► verify
```

## Failure modes

| Failure | Handling |
| --- | --- |
| The process dies while parked | The run is already `awaiting_approval`, its lease released. Any process answers the card and resumes from the checkpoint. |
| The person answers twice | The second conditional update matches nothing and answers `409`. |
| The approval is for another thread | The decision's `(run, conversation)` must match the row; otherwise it is not found. |
| The card expired | The row reads `expired`, nothing is applied, and the tool result says so. |
| The approver lost their authority | The commit refuses before the handler runs and names the operation; nothing is applied. |
| A resume claims approval with no row | The executor reads the row and refuses; the call is answered, nothing is applied. |
| A card is answered twice | The second decision matches no pending row (`409`), and the second resume finds no interrupt for that call. |
| The write lands but the re-read does not see it | The tool result is a conflict naming what was expected. |

## Alternatives considered

- **A hand-built `interrupt` node.** The gate, the `approve`, `reject` and
  `revise` nodes and the row write are graph steps. It keeps the row as the
  door, but the policy is a second list beside the registry and every answer is
  a node to route between.
- **Chosen: LangChain's `humanInTheLoopMiddleware`.** One `interruptOn` map
  generated from the registry, one interrupt per gated call keyed by its id, and
  the row kept as the commit's door. The graph loses its gate nodes and decision
  state, and a gated capability cannot be forgotten because the map is built
  from the same declarations the tools are.

## Deferred

- Attribution of an agent's write in the content and its gutter (#80); the room
  owner already records the agent's run as the writer.
- The audit row for an approval and its commit (#85).
- `revertChange` and `revertChange`'s card (#80), and workspace delete (#87).
  Both are gated the day they declare their approval; `registry.test.ts`
  enumerates the declared gates so neither can ship ungated.
- A card answered by someone other than the person who asked. v2 threads are per
  person, so the card is only shown to the requester; a shared approval inbox is
  a later decision.
