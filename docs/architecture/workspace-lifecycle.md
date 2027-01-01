# Workspace lifecycle: archive, delete, and the agent's authority

Status: accepted
Date: 2026-11-13
Revised: 2026-12-08 — v2 restores `workspace_update` as a capability: it stays
ungated for the agent, every field is optional, and each changed field writes
its own activity row.

> The paths in this record are the ones that existed when it was written. The
> modules have since moved into per-context folders; see
> [module-boundaries](module-boundaries.md) for where they live now.

## Context

A workspace could be created, edited (name, description, stage), archived and
restored — archive is a soft delete that hides it from the dashboard, frees its
plan slot and keeps its documents, canvas and agent history. Nothing could remove
a workspace for good, and the agent could only create one.

The dashboard was the only place to manage workspaces, so every operation the
agent lacked forced the person out of the conversation. Deleting was the one
operation that should stay there: it is irreversible, and a model that
mishears a workspace name should not be able to erase one.

## Decisions

| Area               | Decision                                                                                | Why                                                                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Removal            | Two stages: archive, then delete                                                        | Archiving is reversible and is the confirmation that the workspace should leave the list; deleting is permanent and only allowed afterwards.                                                                    |
| Delete guard       | `archivedAt` must be set, checked in the catalog and repeated in the `DELETE`'s `WHERE` | A restore that lands between the check and the write makes the statement match nothing, so an active workspace cannot be deleted by a stale request.                                                            |
| Delete scope       | Edit permission on the workspace's own organization                                          | Same authorization as every other mutation; the organization comes from the workspace row, never from a request body or the model.                                                                                   |
| Delete effect      | The workspace row and, by cascade, its document, canvas and agent prompt history        | The schema already declares `onDelete: "cascade"`; a hard delete is meant to leave nothing behind.                                                                                                              |
| Agent writes       | Create, list, read, update, restore                                                     | These are the operations a conversation can carry out without asking.                                                                                                                                           |
| Agent removals     | Archive and delete are proposed, never executed unconfirmed                             | Both remove something the person can see, so the tool call parks and the person answers an Approve/Deny card before anything changes. The capability is `approval: "always"` ([capabilities](capabilities.md)). |
| Approval integrity | Approval requests are signed with `AI_TOOL_APPROVAL_SECRET`                             | The answer travels through the browser; without a signature a client could approve a request it was never shown. When the secret is unset the two tools are not offered.                                        |
| Restore            | Allowed to the agent                                                                    | It is the undo of the person's own archive action, not a removal.                                                                                                                                               |
| Partial update     | Every field optional; the current row supplies the rest                                 | A model that sends only a new name must not blank the description or reset the stage. The merged draft is validated once.                                                                                       |
| Links              | Every tool result that names a workspace includes its `link`                            | The agent answers with a markdown link to `/workspaces/:id` instead of describing where it might be.                                                                                                            |
| Stop               | Every mutating tool forwards the run's abort signal                                     | A prompt the person stopped must not keep changing workspaces; the catalog checks the signal before it writes.                                                                                                  |

## Consequences

- Deleting is reachable from the archive list, and from the agent only after a
  person approves it. The server rule — not the UI — enforces the archived
  precondition, so an approval for an active workspace still fails.
- The agent can act on a workspace it found through `listWorkspaces`, but it
  never reaches one by guessing an id: a workspace in another organization resolves to
  "could not be found".
- Workspace operations have one catalog (`lib/workspace-service.ts`) behind one
  capability registry ([capabilities](capabilities.md)), shared by the server
  actions and the tools, so quota, validation, permission and abort behaviour
  cannot drift between the human UI and the agent.
- An archived workspace still counts as "archived" while it is deleted; a
  request that deletes the same workspace twice reports "not found" rather than
  failing oddly.

## Deferred

- A retention window or trash for deleted workspaces.
- Bulk archive or delete.
- Audit trail for who deleted a workspace.
- Share links as a narrower capability than membership. Resolved below.

## Revision 2026-12-13: sharing is a permission level

Sharing was deferred here as "a narrower capability than membership". It is a
permission level instead, and this is the rule #127 quotes.

| Area | Decision | Why |
| --- | --- | --- |
| The levels | `WorkspacePermission` is one of `view`, `share` or `edit`, and a person holds one level per resource. | One scale a reader can compare, instead of a flag per surface. |
| Ordering | `edit` satisfies `share`, and `share` satisfies `view`. | A stronger level must not need a second request for the weaker one. |
| Who gets it | `share` is granted to the roles that can edit. | A person who may change a workspace may also let someone else in at the weaker level. |
| No surface verb | There is no surface-scoped `canvas:write`. A permission names the workspace, not one of its surfaces. | A content surface follows the workspace's lifecycle and permission, never a second rule of its own. |
| The link | Minting and revoking a share link are human-only: `authorize` returns `AGENT_CALL` for an agent actor and `run` returns the markdown answer ([agent-surface](agent-surface.md)). | A link is an authority grant. An approval cannot stand in for the person who hands it out. |

## Revision 2026-12-30: share links

A share link is the only way to read a workspace without a session. It is a
workspace-level authority, not a membership, and it never grants a write.

| Area | Decision | Why |
| --- | --- | --- |
| Storage | One `workspace_share_link` row per workspace, keyed by `workspace_id` with a unique opaque server-minted token, `created_by_user_id` and `created_at`. | One active link per workspace keeps the control simple, and the creator names who handed it out. |
| Lifetime | Revoking deletes the row, archiving deletes it in the same transaction as `setArchived`, and deleting removes it with the workspace. Restoring does not bring a link back, and renaming keeps it. | A dead link must fail closed on the next request or reload, and an archived workspace must not keep a public door open. |
| Plan limit | Minting reads the plan like `workspace_create` (`planInEffect`, `upgradePath`): Free plans refuse with a message that names the plan and the upgrade route, while Pro, Team and Enterprise include `shareLinks`. Revoking stays allowed after a downgrade. | Paying for links is an upgrade decision; taking a link down is always allowed. |
| Public route | `/share/<token>` sits outside the app shell. It shows the workspace title, the document and the canvas read-only, and one line that this is a shared view. It has no sign-in prompt, chat or agent panel and records no audit or activity rows for reads. | A client can open the link without an account and cannot mistake it for an editable workspace. |
| Share endpoints | `/api/share/:token/doc/token`, `/api/share/:token/canvas/token` and `/api/share/:token/media/:id` resolve the live token on every request through the Hono `shareApp` mounted at `/api/share`; the existing `/api/[[...route]]` catch-all serves them, so no per-share Next route files are added. A missing, revoked or archived workspace answers 404. The token endpoints mint short-lived read-only room tokens only for that workspace's rooms; they never mint a write token. | The page is only a shell: every byte of content needs a live token check on the server. |
| Media | The share media endpoint serves only media referenced by the workspace's current document projection; other media in the account is refused even with the share token. | A share link grants the workspace's document and canvas, not the organization's files. |
| Permissions | `WorkspacePermission` is ordered `view < share < edit`. Persistence returns a bare `WorkspaceRecord`; `workspace-access` resolves an organization member to `edit` and a share link to `view`, then `can()` decides each action. Share capabilities authorize at `share`; `workspaceReadOnly` combines archived with non-edit permission for reads and connections, while write capabilities enforce archive state separately after `can()`. Room tokens derive `read` from `view` or `share` and `write` from `edit`. A non-member gets not-found. | One permission scale decides minting, revoking and read-only connections; no storage adapter invents a permission or duplicates the history check. |
| Agent | `workspace_share_create` and `workspace_share_revoke` are human-only: `authorize` returns `AGENT_CALL` and `run` returns the markdown answer naming the Share button on the workspace page, with a link to `/workspaces`. A prompt such as "share this with the client" performs no write and shows no approval card. | Handing out a public link is the person's act, not the agent's, and the answer never exposes a token. |

## Revision 2026-12-31: content access and media identity

| Area | Decision | Why |
| --- | --- | --- |
| Permission and policy | `WorkspacePermission` is data: the level a principal holds on one resource. `can()` is the policy: it maps an action to the minimum level and checks the principal's organization. Principals are `user`, `agent` and `share`; a share principal holds only `view` and is refused every share and write action. Workspace capabilities use the workspace actions, doc and canvas capabilities use `doc_read`/`doc_write` and `canvas_read`/`canvas_write`, and the share endpoints authorize the same content actions through the same `can()`. Adding an area adds its action table at the same place. | A held level answers "what do I have", a policy answers "may this action run"; keeping them separate leaves one place for the action table, and sharing the doc and canvas actions means a member and a share link are decided by one policy. |
| Read-only | `workspaceReadOnly({ permission, archived })` in `packages/contracts` is the single rule: archived or non-edit permission makes content read-only. Capability results, room tokens and `ContentAccess` derive it from the permission and archive state instead of carrying a second stored flag. | A derived flag on every view can drift from its inputs; one rule keeps the workspace page, token minting and the content surfaces aligned. |
| Content access | Doc and canvas surfaces read one `ContentAccess` value from `ContentAccessProvider`: a member workspace with its permission and archive state, or a share token that holds the `view` level. The value derives read-only state with `workspaceReadOnly`, and owns the token endpoints and media addresses, so no surface carries separate `readOnly` and `shareToken` flags. | A share is a different access mode, not a member workspace with an extra flag; `readOnly` follows from the held permission, not a second stored flag. |
| Share tokens | One public share token per workspace. Doc and canvas room tokens stay separate short-lived tokens minted from it on demand after `can()` allows `doc_read` or `canvas_read` for the share principal, because each room service has its own secret and audience check. | One public credential the person shares; each room service verifies only tokens minted for it. |
| Media identity | Every projected `DocBlock` has `mediaId: string | null`; only the media block sets an id. The document stores a media id, not an API address: rendering derives `/api/media/:id` or `/api/share/:token/media/:id` from the content access. Share media authorization checks the projected media id directly. | The stored content names what it references; where it is served is a presentation and access decision, not part of the document. |
