# Chat message actions: edit, retry and branch

Status: accepted · Date: 2026-12-10 · Scope: chat thread (issue #131)

## Context

A v2 chat is a `chat_thread` row whose transcript is the LangGraph checkpoint
keyed by the thread id ([chat-threads](chat-threads.md)). The panel can send a
new message, but it cannot work on a message already in the thread. A person
who wants to change an instruction, recover a failed reply, or carry the
conversation somewhere else has no control for it.

v1 had all three controls. The rules are the same; the storage is not. There is
no prompt row in v2 and the allowance is credits, so "counts like any prompt"
means "opens a new run", and a copied turn is free because it opens no run at
all.

## Decision

| Area | Decision | Why |
| --- | --- | --- |
| Intent | The server derives edit or retry from the stored transcript, the newest run's status and the sent text in `chatMessageIntent`. The browser only names the message. | A `retry: true` field that opened a failed row would otherwise be a way to run prompts for free. The stored facts decide; the client can only choose a message. |
| Retry | The newest reply may be retried only when its run failed and the prompt text did not change. The failed `agent_run` row is reopened with a compare-and-swap (`failed` → `running`), and the turn resumes from the checkpoint instead of appending the prompt again. | The person paid for that run and got nothing back. Reusing the row makes the retry free and keeps one turn in the transcript. |
| Retry refusal | Retrying a successful reply, or a reply that is not the tip, is refused with `CHAT_RETRY_REFUSED`. | Re-running a finished turn is an edit, not a recovery. The chat message actions offer Retry only on the newest failed reply. |
| Edit | An edited prompt is a new run. The checkpoint is truncated before that prompt with an `Overwrite`, and the edited text arrives as the next run's message. | The model must see only the live turns. The old run rows stay in Postgres as history, but nothing reads them as transcript. |
| Edit refusal | A prompt that is no longer in the checkpoint is refused as not found; a copied prompt is refused as history; a prompt in a chat with a live run is refused as busy. | The other tab or the branch may have moved on. A refusal is clearer than silently editing the wrong history. |
| Branch | `chat.thread.branch` copies the checkpoint through the chosen message into a new thread id with `updateState` and an `Overwrite`, then creates a `chat_thread` row with `branched_from_id` and `branched_from_message_id`. | Copying keeps "a prompt belongs to one chat" true, and the parent stays untouched. The row records where the branch came from, so the history can show it as branched rather than orphaned. |
| Copied prompts | Every copied human message carries `additional_kwargs.branched = true`. | A copied turn is history: it has no run row, is not counted, and rewind refuses it with `CHAT_EDIT_COPIED`. The mark lives with the message rather than in a separate table. |
| Branch point | The copy ends at the chosen message: through the whole reply for an assistant message, and at the prompt for a user message. | "Carry on from here" means the reply the person picked is the last thing the new thread knows. Branching their own prompt gives them the words without an answer they already have. |
| Unfinished reply | Branching an assistant reply whose run is running or awaiting approval is refused with `CHAT_BRANCH_UNFINISHED`. | A half-written reply is not history, and copying a parked approval would create a checkpoint that cannot answer it. |
| Ownership | The branch is created with the source thread's membership. The capability authorizes the source with `thread.write`, and `authorize` loads the row first. | A branch belongs to the same membership as its source; a foreign thread is refused as not found. The agent is refused and names the chat message actions. |
| Title | The branch starts with the first line of the last prompt it copied. | It has history at birth, so waiting for a new first message would leave it called "New chat" forever. |
| UI | v1's per-message actions: Edit on a prompt, Retry on the newest failed reply, Branch on any message. Edit fills the composer and sends the edited text; Branch on the person's own message fills the new thread's composer unsent. The transcript shows a "Branched from this message" link that opens the parent at the fork message, and marks the fork point. | The ticket asks for v1's shape and words, not a new one. The marker is what tells the person where the copied history ends; the link is how they get back to it. |

## Flow

1. A prompt send carries `editMessageId` when the composer is editing a stored
   message. A reply retry carries `editMessageId` and `retry: true`.
2. The web route authorizes the thread, reads the transcript and the newest
   run, and refuses a missing, copied, non-prompt or busy target.
3. A retry reopens the failed run and forwards the turn with `retry: true`; the
   agent resumes the checkpoint when its newest message is that prompt.
4. An edit asks the agent to rewind the checkpoint before the prompt, then opens
   a new run with the new message id and streams the edited text.
5. A branch posts `branchFrom` to the thread collection. The capability asks
   the agent to copy the checkpoint into a new thread id, then writes the row
   that names the source and the fork message. The panel opens the branch.
6. Continuing either thread reads and writes only its own checkpoint.

## Consequences

- The monthly credit count follows the work: a retry reuses a run, a branch
  opens none, and an edit opens one new run.
- A failed turn keeps one prompt and one answer after a retry, and the failed
  attempt remains as a row for an operator.
- History is never destroyed by an edit: the old run rows remain, and only the
  checkpoint and the model look away.
- A branch is independent from its fork onward. Archiving or deleting the
  parent leaves the branch readable because the branch owns its copy. It has no
  run row, so its transcript is read from its checkpoint, not from a run.
- Copied turns cannot be edited or retried, but they can be branched again.

## Deferred

- Restoring the superseded turns a rewind discarded.
- Branching into a different organization or person.
- Re-running an older reply; editing its prompt is the way to do that.

## Revision 2026-12-21: the actions and fork marker come from the kit

The message row now renders the library `MessageActions` for copy, read aloud,
retry, edit and branch, and the branch fork point renders the library
`Checkpoint`. The rules above do not change: a prompt offers Edit, the newest
failed reply offers Retry, every message offers Branch, and the app still owns
the callbacks and the copied-history rules.
