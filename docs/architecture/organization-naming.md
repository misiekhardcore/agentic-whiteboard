# Organization naming: one word for the tenant

Status: accepted
Date: 2026-12-17

## Context

The tenant scope had two names. Users and capabilities called it an
`account`, while the Better Auth tables also use `account` for a provider
sign-in row. Some tables carried `organization_id` while others carried
`account_id`, `model_config` used `org_id`, and `agent_run` carried both
`account_id` and `member_id`. Membership-owned facts duplicated the scope, and
billing looked up its context by `(userId, organizationId)` even though the
session already resolves a live membership.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Canonical name | The tenant is `organization`: `organizationId` in types, `organization_id` in the schema, and "organization" in copy. No new `orgId` or `org_id` names. | One word, one meaning, across the interface, capabilities, stores and docs. |
| Better Auth exception | Better Auth's `account` table and `accountId` field stay unchanged and describe provider sign-in rows only. | Changing another library's model names breaks its adapter and confuses sign-in with tenancy. |
| Migration | `0023_organization_naming` renames `model_config.org_id`, and the workspace, workspace activity and media columns, indexes and constraints to `organization_id`; it renames member and invitation `org` indexes; it drops `agent_run.account_id`. | Existing tenants keep their ids, and the redundant run scope cannot drift from its membership. |
| Ownership | Membership-owned rows (`chat_thread`, `agent_run`, `credit_usage`) carry `member_id` only. Organization-owned rows (`workspace`, `workspace_activity`, `media`) carry `organization_id` only. Billing owners keep `owner_type` and `owner_id`, where the owner is a person or an organization. | Each row names the narrowest stable owner; reads derive `organizationId` through the member row where needed. |
| Session identity | `sessionMembership({ userId, activeOrganizationId })` resolves the live membership once and returns `memberId`, `organizationId`, `role`, `organizationName` and `personal`. A missing membership for a signed-in person is an invariant error; only no session returns `null`. | Resolution cannot invent an actor or silently pick a tenant the person left. |
| Billing context | `BillingGateway.context({ memberId })` resolves the organization and payer, and capabilities authorize with the actor's `memberId`. | Billing needs a live membership and one context shape for personal and shared organizations. |
| Agent runs | `agent_run` stores only `member_id`; reads join `member` to derive `organizationId`; `latestRunForConversation` scopes by `memberId`; `actorStillValid(memberId)` checks a live member row. | Run authority and ownership follow the same membership as threads and capabilities. |
| Changes | `Change.scope` is `"person" | "organization"`. Organization changes publish to `app:org:<organizationId>`, except a personal organization whose topic is `app:user:<personId>`. | The publisher never learns a tenant name from a request body or the model. |

## Consequences

- The schema, tests, UI copy, help pages and architecture records use
  organization naming. The migration test asserts the old tenant columns and
  `agent_run.account_id` are gone.
- Capability results expose `organizations` lists and `organization` view
  objects; `OrganizationView.organization` replaces the old wrapper. Each
  organization summary and choice nests the person's role under `member.role`.
- The agent service streams a turn through `writer.merge(turn.stream)` and
  parses provider usage metadata as unknown input before accepting token counts.
- A personal organization keeps `ownerType: "person"`; its plan owner is still
  the person, while its tenancy row is the organization. See
  [personal-organizations](personal-organizations.md).
