# Memberships keep their history, and credits follow the seat

Status: accepted
Date: 2026-12-12

## Context

A membership is a row in better-auth's `member` table, and removing a member
deletes it. Two facts then disappear with the person: the spend they made in
the period and the bill that spend belongs to. The credit rows work around this
by storing `user_id`, so a removed person's rows survive, but the database can
no longer check that the spender was in the organization.

The personal-organization change ([personal-organizations](personal-organizations.md)) gives
every person a membership row, so a membership now exists for every spender.
The next step is to keep that row when the person leaves and to key the credit
rows on it.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Leaving | Removal sets `member.revoked_at`; the row is never deleted. `revoked_at IS NULL` means a live membership. | The spend, the seat and the bill stay attached to the row that made them. |
| One row per person and organization | The existing unique index on `(organization_id, user_id)` stays. A person who is re-invited gets the same row back: `revoked_at` is cleared and the invited role applied. | Two rows would hand out a second allowance in one period; one row keeps the period's spend continuous. |
| Re-invite | `auth.api.acceptInvitation` refuses a person it still sees as a member. The acceptance path catches that refusal, and if this organization's row is revoked it reactivates the row and applies the invited role. | better-auth reads `member` without a filter, so reactivation must happen in our adapter, not in the provider. |
| The personal membership | It is never revoked. The member capabilities already refuse a personal organization; the removal path also refuses when the row is the personal one. | A personal organization is the person. |
| Who may spend | Only a live membership may reserve, settle or read usage. `resolveSessionActor`, the organization store, the billing store and `actorStillValid` filter `revoked_at IS NULL`. | A removed person's session and live run lose their authority at the next check. A live run's reservation still settles: the work happened and the organization pays for it. |
| Seats | `activeMembers` and every seat count read live rows only. | A revoked membership does not hold a seat. |
| The credit keys | `credit_usage` becomes `(member_id, period_start, used, reserved)`, unique on `(member_id, period_start)`, with `member_id` a foreign key to `member(id)`. `credit_reservation` keeps the payer (`owner_type`, `owner_id`, the entitlement's key) and replaces `user_id` with `member_id`. | The membership owns "who is in which organization"; the reservation keeps the plan key it charges. The payer is no longer restated on the usage row. |
| Deletion | The `member_id` foreign key uses `ON DELETE RESTRICT`. A hard delete of a membership with spend fails instead of erasing it. | History is not a cascade. |
| Better-auth | Our app never calls `auth.api.removeMember`. Removal goes through the member capability and a store `revoke`. | The provider's delete would bypass `revoked_at`. |

## Migration plan

This change and [personal-organizations](personal-organizations.md) ship in one migration,
`0015_membership_history`, so no release can write the old credit shape once the
personal membership exists.

1. **The column.**
   ```sql
   alter table member add column revoked_at timestamptz;
   create index member_live_organization_idx on member (organization_id) where revoked_at is null;
   ```
   Existing rows stay live. A partial index serves the seat count and the
   member list.

2. **The credit rows, in one migration so no release can write the old shape.**
   - Add `member_id text` to `credit_usage` and `credit_reservation`.
   - Link every existing row:
     ```sql
     update credit_usage c
        set member_id = m.id
       from member m
      where m.organization_id = c.owner_id and m.user_id = c.user_id;
     ```
     The same statement for `credit_reservation`. A personal organization's
     `owner_id` is its personal organization id, so it matches the same way.
   - **Orphans.** A pair with spend but no membership row belonged to a person
     removed before this migration. Insert a revoked row, then link:
     ```sql
     insert into member (id, organization_id, user_id, role, revoked_at)
     select 'member_revoked_' || c.owner_id || '_' || c.user_id,
            c.owner_id, c.user_id, 'member', now()
       from (select distinct owner_id, user_id from credit_usage where member_id is null) c
       join organization o on o.id = c.owner_id
     on conflict (organization_id, user_id) do nothing;
     ```
     Then repeat the link. A row whose organization is gone is already gone by
     the entitlement cascade and needs no handling.
   - Set `member_id` not null, add the two foreign keys, and add
     `on delete restrict`.
   - Drop `credit_usage.user_id`, `owner_type` and `owner_id`; replace its
     unique index with `(member_id, period_start)`. Drop
     `credit_reservation.user_id`; keep `owner_type` and `owner_id`.
   - The migration asserts zero rows without a membership before it drops the
     old columns, so a broken backfill fails the migration rather than the
     read.

3. **Reads.** Add `revoked_at is null` to:
   `billing-store.organization` (membership and `activeMembers`),
   `organization-store` (`membershipOf`, `membershipsOf`, `view`),
   `identity-store.membership`, `agent-store.actorStillValid`, and every
   member lookup in the capability adapters.

4. **Removal.** `organization-gateway.remove` calls a new
   `organizationStore.revoke` (`set revoked_at = now() where organization_id =
   ? and id = ?`) instead of `auth.api.removeMember`. The capability keeps its
   authorization rule and its refusal for the personal organization, and refuses a
   row that is already revoked.

5. **Re-invite.** In `invitations.ts`, an acceptance that fails with the
   provider's "already a member" code looks up the row for the invited
   organization and the session's person. If it is revoked, the store clears
   `revoked_at`, sets the invited role and returns success. If it is live, the
   original refusal stands. A test pins the provider's error code, so a
   provider upgrade that renames it fails the suite instead of the invite.

6. **The credit kernel.** `BillingContext` gains `memberId` (the live
   membership the organization resolves to, personal included). `run.reserve`,
   `run.settle`, `run.budget` and `billing.read` pass it in place of
   `userId`; `credits-store` keys every read and write on `member_id`; the
   reservation records `member_id` and `settle` credits that row.

7. **Docs.** Update [credits-and-reservation](credits-and-reservation.md) (the
   usage row, the reservation key), the glossary (`membership`, `revoked
   membership`, `credit usage`) and [personal-organizations](personal-organizations.md)
   (its deferred item is now this record).

## Consequences

- A removed person keeps their spend and the organization keeps one bill. The row
  that made the spend is still the row the bill joins to.
- A re-invited person continues the period's allowance instead of starting a
  second one. That is deliberate: one person, one allowance per period.
- A revoked person's live run stops at its next authority check; its
  reservation settles, so the work already done is paid for. Their chat threads
  and agent runs keep their `member_id`, and reactivating the same membership on
  re-invite brings the threads back with the same owner.
- better-auth still sees the revoked row: it can list it, and
  `setActiveOrganization` would accept it. The app filters the row everywhere
  it reads, and the session resolver falls back to the personal organization, so the
  visible effect is a return to the personal organization. Any future call to
  `auth.api.listOrganizations` must filter too.
- `member.created_at` stays the first join date. The start of the current
  tenure is not recorded. Billing uses the period, not the tenure, so nothing
  reads it today.

## Deferred

- Recording the current tenure's start (`joined_at` on reactivation).
- Deleting a person and their memberships; there is no delete-organization path yet.
- Provider seat synchronisation on revoke. The next seat sync reads the live
  count; the proration is the provider's.
- A database constraint that keeps the personal membership live. It is a
  capability rule and a store rule today.
