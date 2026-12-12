# Billing: one catalog, one webhook writer

Status: accepted
Date: 2026-11-29

## Context

Credits existed as a shape with nothing that granted them: no plan to choose, no
way to pay for one, no invoice and no card to update. The credits ticket can show
a limit, but nothing could raise it. Parity with v1 (#96) needs a purchasable
subscription that stays honest about who granted it.

The rules that make it honest are small and easy to get wrong in a page: one
definition of what a plan costs and grants, an entitlement per payer rather than
per person, a default plan for every account, and exactly one writer for a paid
period. A checkout return is a redirect, not proof of payment, so it must not
grant anything.

## Decisions

| Area            | Decision                                                                                                                                                                                | Why                                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog         | `packages/capabilities/src/billing/plans.ts` holds every plan's price, credits, seats, features and the environment variable naming its provider price.                                    | The page, checkout and entitlement rules read one module. A price written into a page cannot disagree with the one charged. A price id identifies a price; it does not define one.  |
| Entitlement key | One `entitlement` row per `(owner_type, owner_id)`, where `owner_type` is `person` or `organization`.                                                                                    | A person's own plan and each organization's plan are independent facts, and a nullable organization column would still need a second column to say which kind of owner a row is.     |
| Default plan    | A Postgres trigger on `user` and `organization` calls `grant_default_plan`, inserting the free entitlement; the same migration backfills every existing row with `ON CONFLICT DO NOTHING`. | Every creation path — better-auth, the seed, a future import — lands on the free plan, and neither identity nor billing imports the other. The backfill is idempotent.              |
| One writer      | Only `applyBillingEvent`, fed by a verified provider event, writes an entitlement, a period or a paid invoice.                                                                           | A checkout return, a portal visit and a page load prove nothing. The provider's signed event is the only fact that can be trusted about payment.                                    |
| Idempotency     | The provider's event id is claimed with `ON CONFLICT DO NOTHING` before any write. A replay stops at the claim.                                                                          | A duplicated or replayed delivery must not extend a period or grant credits twice. The claim happens after the owner resolves, so an unattributable event can still be delivered again. |
| Effective plan  | A paid entitlement applies while its `period_end` is in the future; afterwards the read answers the free plan without anyone writing a row.                                               | A cancellation keeps the access already paid for until the date the provider stated, then ends it. The view and the rules cannot disagree because both read the same effective plan. |
| Seats           | A checkout uses the account's active member count by default; a smaller requested quantity is refused and the refusal names the number.                                                  | A plan can never be bought for fewer people than the account has, and "too few" is not actionable without the number.                                                              |
| Roles           | One table adds `billing.read` and `billing.manage`: every member reads, an owner or admin changes the plan, and a personal account is managed by its person. The agent does neither.        | A member sees the plan and the invoices without the controls; a direct request is refused by the capability, not by hidden markup.                                                  |
| Provider port   | Stripe sits behind `BillingGateway` for the kernel and a normalized-event adapter in the app. The adapter verifies the signature and maps a price id to a plan.                            | The entitlement, seat and period rules are testable without Stripe or a network, and no provider type reaches the kernel.                                                          |
| Invoices        | `billing_invoice` mirrors each paid period; each row carries the provider's hosted URL.                                                                                                  | The list is ours to filter and render, while the document a person opens stays the provider's copy.                                                                                |
| Failed payment  | The subscription mirror carries the failed amount, currency and date; the shell reads billing once per request and states the notice above the page. A paid invoice clears it.            | A dunning notice follows the account rather than one route, names what failed, and does not block work already paid for.                                                            |
| Migration       | `0007_billing` adds all four tables, the trigger and the backfill in one migration.                                                                                                       | The old accounts, the new trigger and the code that reads them land together; no deployment window has an account without a plan.                                                  |

## Consequences

- A new account or organization has a plan before its first request; nothing in
  the sign-up path knows that billing exists.
- A personal account is a one-person organization, but its plan is still the
  person's own: `owner_type` stays `person`, and a shared organization's plan is
  a different row.
- Choosing a plan opens checkout with the catalog's price and the account's seat
  count. Nothing changes until the provider's webhook arrives, so returning early
  or spoofing the redirect changes no row.
- A replayed event is one row of history and no second period. An event with an
  invalid signature is refused with a 400 and logged; it is never applied.
- A scheduled cancellation keeps the plan and shows its end date. When the date
  passes the effective plan falls back to free, and a later event can grant the
  next period without a migration.
- The billing page cannot restate a catalog number: a drift test scans its files
  and fails on a price, credit count or seat count the module already defines.
- A deployment without Stripe still boots. The page reads the free plan; upgrade
  and manage answer that billing is not configured instead of pretending.
- The page states one person's used, reserved and included credits with the
  reset date, beside the account's plan, seats and period end; a reservation
  moves while a run is live, a teammate's spend never moves it, and an upgrade
  raises the included figure without resetting the usage already counted.

## Deferred

- Plan-gated capabilities beyond credits and seats (workspaces, exports, share
  links). The entitlement shape allows another field; this slice does not add one.
- Repricing an existing subscription in place. A live subscription is changed
  through the provider's portal rather than a second checkout, which is the safe
  subset of the glossary's "plan change".
- Metering, reservation and settlement live in
  [credits-and-reservation](credits-and-reservation.md).
- Tax, dunning schedules, proration display and annual plans.
