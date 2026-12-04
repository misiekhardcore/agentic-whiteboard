# Agent approvals: a declared gate, a parked row and a commit that re-reads

Status: accepted · Date: 2026-12-04 · Issue #79 · Builds on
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
ordinary edit wait for a modal, and a token signed for one conversation could
resume another. v2 already has a durable graph, a checkpoint and a run row, so
the gate can be a property of the capability and a step of the graph.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Declaration | `approval: "destructive" \| "always"` on the capability, beside `callers`. `defineCapability` refuses an approval on a read, on a capability the agent cannot call, or without an `approvalCard`. | The capability is the only source of approval. A prompt, a model message or a tool argument cannot promote an ordinary write into a gate or demote a gated one. |
| Card | `approvalCard(context, input, resource)` returns the title, the exact target name and the consequence, built from the row `authorize` loaded. | The card is generated server-side from the same authorization as the write, so it names the real workspace rather than an id, and the model contributes none of it. |
| Ordinary writes | A write that declares neither value runs in the `tools` node and is verified if it declares `verify`. | "Add a risks section" should appear in the document, not behind a card. |
| Parking | The `tools` node authorizes the call, writes the `agent_approval` row and suspends the graph with `interrupt({ approvalId, card })`. The wrapper records the run as `awaiting_approval` and releases the lease. | A reload shows the same card and a restarted process resumes the same step. |
| One copy of the question | The checkpoint's gate holds only the row id, the tool call id and the tool name; the `approve`, `reject` and `revise` nodes read the card from the row when they render it. | The question has one owner. A copy in the checkpoint could disagree with the row the commit re-reads, and the person would answer one card while another ran. |
| Row identity | `agent_approval` is unique on `(run_id, tool_call_id)`; the gate idempotently writes it, so re-running the node after the interrupt keeps one row. | A node re-executes on resume; the card must not multiply. |
| Answer | `POST /approvals/:id/decision` with `approve`, `reject` or `revise`. One conditional update decides: the row must be pending, belong to this run and conversation, and not have expired. | Two concurrent answers produce exactly one winner, and another thread's approval is not this caller's to answer. |
| Authority | The approver is re-read as a member of the run's account at answer time and again at commit; the commit re-runs the capability's `authorize` as that person. | An approval lends no authority the approver did not already hold, and a change that revoked their access refuses the commit instead of applying it. |
| Commit | The commit node reads the row — never the message — and refuses unless it is `approved`, still unexpired, and for this run and tool call. | The only door to a gated write is an approved row; a forged resume has nothing to open. |
| Verification | `verify(context, input, output)` re-reads what the write changed and returns a conflict when it is not there. | A commit that reports success without the content is a conflict the caller has to see, and each capability owns what its own change looks like. |
| Revise | A revision returns a readable tool result with the person's note, and the graph re-plans; the third revision is the disagreement and is reported, not retried. | Two replans is enough to land a different phrasing; more is the model guessing at an answer the person already gave. |
| Expiry | A card expires after a day; a late answer is refused and the row reads `expired`. | A decision that arrives later would apply to work whose context moved on. |
| People | A person's own archive or restore invokes the capability directly, with no approval row. | The gate is a property of the agent's call, not of the capability's callers. |
| Temporary controls | The insert-from-template control, its route and its e2e spec are deleted; the agent's `doc.append` and `doc.replace` are the write path. | The control existed only until the agent could write, and it is the ticket that replaces it. |

## Flow

```text
reason ──► tools ──ordinary write──► invoke ──► verify ──► reason
              │
              └─ declared approval ──► gate (row) ──► approve (interrupt)
                                                          │
                         person answers ──► approve ──────┘
                                              │
                    approve ──► commit ──► authorize as approver ──► invoke ──► verify
                    reject  ──► readable tool result, no change
                    revise  ──► readable note, re-plan (at most twice)
```

## Failure modes

| Failure | Handling |
| --- | --- |
| The process dies while parked | The run is already `awaiting_approval`, its lease released. Any process answers the card and resumes from the checkpoint. |
| The person answers twice | The second conditional update matches nothing and answers `409`. |
| The approval is for another thread | The decision's `(run, conversation)` must match the row; otherwise it is not found. |
| The card expired | The row reads `expired`, nothing is applied, and the tool result says so. |
| The approver lost their authority | The commit refuses before the handler runs and names the operation; nothing is applied. |
| A resume claims approval with no row | The commit reads the row and refuses. |
| The write lands but the re-read does not see it | The tool result is a conflict naming what was expected. |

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
