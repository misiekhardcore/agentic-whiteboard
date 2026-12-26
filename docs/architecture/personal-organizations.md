# Personal organizations: a one-person tenant

Status: accepted
Date: 2026-12-12
Updated: 2026-12-17

## Context

A person signed up into an organization that had no row anywhere. Adapters
special-cased it by comparing `organizationId` with `userId`, including
the billing context lookup, `organization-store.view` and
`agent-store.actorStillValid`. The `member` table described only shared
organizations, so a membership could not describe a personal organization, and a
membership-keyed fact had no row to point at.

Every organization-scoped row carries `organization_id`, and for a personal
organization that value is the person's id. The change keeps that id and gives it
a row, so the same id keeps working for every workspace, run state and usage row
already written. Chat threads and agent runs later moved their ownership to
`member_id`; see [membership-history](membership-history.md) and
[chat-threads](chat-threads.md). The naming change from account to organization
is recorded in [organization-naming](organization-naming.md).

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Identity of the personal organization | Its `organization.id` is the person's `user.id`. | Every `organization_id` stores that value, so nothing moves and the `('person', userId)` plan key stays valid. |
| The row | `organization` has `personal boolean not null default false`, and a personal organization carries one `member` row with role `owner`. | Membership-based code works for both kinds of organization, and a query can tell them apart without comparing ids. |
| Creation | A trigger on `user` insert creates the organization (`id = NEW.id`, `slug = NEW.id`, `personal = true`) and its owner membership. A migration backfills the same rows for people who predate it. | Better Auth creates the person; the row follows in the same transaction, with no second write path to forget. |
| The plan | The existing `user` trigger keeps granting `('person', userId)`. `grant_default_plan` returns early for a `personal` organization. | One organization holds one plan. Two triggers must not grant two. |
| What a personal organization is | Still `ownerType: 'person'`, `role: null`, `personal: true`, `organizationId = userId`, one seat. | The plan audiences, the Pro plan and the billing rules do not change. The organization row is the tenancy row, not a second owner kind. |
| Sharing | The personal organization cannot be invited to, have members removed, or have roles changed. `member_invite`, `member_remove` and `member_changeRole` refuse when the membership's organization is `personal`. | A per-seat price with an invitable one-person organization is a different product. |
| The cap | `ownedOrganizations` counts `owner` memberships in shared organizations only, and the settings lists omit the personal organization. | One person owns one shared organization, plus their own organization. |
| The session | `sessionMembership` resolves the membership once and returns `memberId`, `organizationId`, `role`, `organizationName` and `personal`. An active personal organization resolves with no role and that membership's id on the actor. | Better Auth can set it active; the app must not treat it as a shared organization with `role: owner`, and a personal thread still needs a real membership owner. |

## Consequences

- A new person has an organization, a membership and a plan before their first
  request. A person who predates the migration gets the same rows from the
  backfill.
- The Organization section shows the personal organization without a member list and
  lists only shared organizations under Owned and Member of.
- A personal organization's change goes to the organization topic, the same as
  any other organization, because its organization id is the person's.
- A personal organization's membership id is a real member row, so a chat thread,
  agent run or credit row can point at `member_id` without special-casing the
  personal organization.
- Credit rows moved to `member_id`; a leaving member keeps their spend through
  the membership row. [membership-history](membership-history.md) decides how the
  bill follows it.
- Deleting a person would leave the personal organization behind. There is no
  delete-organization path today; the cleanup belongs to that path.

## Deferred

- Deleting the personal organization with its person. A revoked membership
  keeps its spend; see [membership-history](membership-history.md).
- Filtering the personal organization out of any future
  `auth.api.listOrganizations` call. The app reads its own store today.
