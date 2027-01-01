# Conversations belong to an organization

Status: superseded
Date: 2026-11-21

Superseded by [chat-threads](chat-threads.md) and
[membership-history](membership-history.md): conversations are now `chat_thread`
rows owned by `member_id`, and runs are `agent_run` rows owned by `member_id`.
The `agentConversation`, `agentPrompt` and nullable-organization design below is
historical.

Supersedes the "conversation list is per person, not per organization" consequence of
[agent-conversations](agent-conversations.md); the turn, retry, rewind and branch
decisions there still hold.

## Context

A conversation was owned by a person and by nobody else. The schema said
`userId`, every read filtered by it, and the dashboard listed every thread that
person had ever opened. Meanwhile prompts were already charged to the **active
organization** (`agentPrompt.ownerId`, an organization id or the person's own), read
from the session, not from the request.

So the two halves disagreed: a member who switched from a personal organization to an
organization saw the same five recent conversations, and a thread written while
an organization paid looked like it belonged to the person. Splitting work
between "my own planning" and "this team's planning" was impossible without
inventing a naming convention.

## Decisions

| Area         | Decision                                                                                                                         | Why                                                                                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organization      | A nullable `organizationId` on `agentConversation` and on `agentPrompt`                                                          | One column names the organization the way every other row in the schema does (`workspace.organizationId`): the organization that paid, or null for the person. No second column has to agree with it, and the old `ownerId` string stops conflating a user id and an organization id. |
| Member       | `userId` stays, and every read keeps it                                                                                          | The conversation belongs to a person _inside_ an organization: an organization's threads are per member, never shared, so `organizationId` is an additional filter, not a replacement.                                                                                       |
| Read context | `ConversationOwner` is `{ userId, organizationId }`, and every query composes one `conversationOwnerConditions` predicate        | Both fields are required, so a caller cannot leave the organization behind; one predicate means a new query cannot spell the scope differently from the others. A null organization is `is null` because `= null` matches nothing, and the predicate owns that choice.       |
| Write guard  | `openDashboardPrompt` reuses that predicate and refuses a conversation filed elsewhere                                           | The row and its first prompt are created in one transaction, so the organization the prompt is paid by and the organization the thread is filed under are decided together.                                                                                                       |
| Reads        | Every read filters by the owner: switcher, thread, history dialog, live-turn lookup, parked prompt, retry, branch source, titles | An id from another organization's conversation must select nothing. Filtering in the query, not in the page, is what makes that true for every caller instead of the careful ones.                                                                                           |
| Latest       | The "latest conversation" fallback and the requested-id check both resolve inside the active organization                             | Switching organizations must change the set. A named id belonging to the organization the person just left is not theirs to open here, so it is replaced rather than answered.                                                                                                    |
| Branches     | A branch inherits the source conversation's organization                                                                              | A branch continues a thread; filing it elsewhere would silently move history into another organization.                                                                                                                                                                      |
| Allowance    | Unchanged: the paying organization still comes from the session, counted per `(organizationId, userId)`                               | The organization partition decides visibility, not who pays. Retry, approval resume and branched copies keep their existing treatment.                                                                                                                                       |
| Migration    | One migration: add `organizationId`, convert `agentPrompt.ownerId` into it, drop the old column                                  | `ownerId` held the organization's id or the person's own, so the backfill copies the first and turns the second into null; conversations predate organizations, so they were personal and keep their history. Nothing moves between organizations.                                |

The rejected alternative was to record a kind (`PERSONAL`/`ORGANIZATION`) next to
a polymorphic id. It needs two columns and an enum to say what one nullable column
says, and every new table would have to learn the same tuple.

## Consequences

- Switching the active organization switches the conversation set, and switching back
  restores the first one: the two lists are disjoint by construction.
- A teammate never sees another member's conversation, because `userId` is still
  part of every predicate; being in the same organization does not share history.
- A conversation id from another organization resolves to nothing, so the URL cannot
  be used to read a thread the active organization does not hold.
- An organization id is not a foreign key, so a deleted organization leaves its
  rows behind rather than cascading. Nothing reads them: no session can select a
  deleted organization as its organization.
- Prompt ownership, the per-member allowance and the branch replay rule are
  untouched: this slice changes where a conversation lives, not what a prompt
  costs.

## Deferred

- Sharing a conversation with the organization's other members.
- Moving a conversation between organizations.
- An organization-wide conversation list for owners and admins.
- Member-scoped profiles (a title per organization). When they arrive they belong
  on `member` and are read by joining `(organizationId, userId)`; a conversation
  keeps referencing the person, not the membership row.
