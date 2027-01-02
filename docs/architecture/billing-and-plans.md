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
per person, a default plan for every organization, and exactly one writer for a paid
period. A checkout return is a redirect, not proof of payment, so it must not
grant anything.

## Decisions

| Area            | Decision                                                                                                                                                                                | Why                                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog         | `packages/capabilities/src/billing/plans.ts` holds every plan's price, credits, seats, features and the environment variable naming its provider price.                                    | The page, checkout and entitlement rules read one module. A price written into a page cannot disagree with the one charged. A price id identifies a price; it does not define one.  |
| Entitlement key | One `entitlement` row per `(owner_type, owner_id)`, where `owner_type` is `person` or `organization`.                                                                                    | A person's own plan and each organization's plan are independent facts, and a nullable organization column would still need a second column to say which kind of owner a row is.     |
| Default plan    | A Postgres trigger on `user` and `organization` calls `grant_default_plan`, inserting the free entitlement; the same migration backfills every existing row with `ON CONFLICT DO NOTHING`. | Every creation path — better-auth, the seed, a future import — lands on the free plan, and neither identity nor billing imports the other. The backfill is idempotent.              |
| One writer      | Only `applyBillingEvent`, fed by a verified provider event, writes an entitlement, a period or a paid invoice.                                                                           | A checkout return, a portal visit and a page load prove nothing. The provider's signed event is the only fact that can be trusted about payment.                                    |
| Idempotency     | The provider's event id is claimed with `ON CONFLICT DO NOTHING` before any write. A replay stops at the claim. A failed apply releases the claim before the error leaves.                    | A duplicated or replayed delivery must not extend a period or grant credits twice. A failed write must not turn Stripe's retry into a duplicate, so the retry can apply the event. The claim happens after the owner resolves, so an unattributable event can still be delivered again. |
| Effective plan  | A paid entitlement applies while its `period_end` is in the future; afterwards the read answers the free plan without anyone writing a row.                                               | A cancellation keeps the access already paid for until the date the provider stated, then ends it. The view and the rules cannot disagree because both read the same effective plan. |
| Seats           | A checkout uses the organization's active member count by default; a smaller requested quantity is refused and the refusal names the number.                                                  | A plan can never be bought for fewer people than the organization has, and "too few" is not actionable without the number.                                                              |
| Roles           | One table adds `billing_read` and `billing_manage`: every member reads, an owner or admin changes the plan, and a personal organization is managed by its person. The agent does neither.        | A member sees the plan and the invoices without the controls; a direct request is refused by the capability, not by hidden markup.                                                  |
| Webhook check   | `parseWebhook` verifies with the same client checkout uses, so a deployment without `STRIPE_SECRET_KEY` refuses every delivery as `unconfigured` before it reads the signature. No placeholder key stands in for a real one. | Verification is a local HMAC check, but a deployment that cannot open checkout must not apply the plan changes it receives either: it fails at its first request and names the missing variable. |
| Provider port   | Stripe sits behind `BillingGateway` for the kernel and a normalized-event adapter in the app. The adapter verifies the signature and maps a price id to a plan.                            | The entitlement, seat and period rules are testable without Stripe or a network, and no provider type reaches the kernel.                                                          |
| Checkout surface | Checkout is embedded in a sheet beside the plans page: the port answers a session client secret, never a redirect address, and the page opens a paid plan without leaving the app.        | A person who opened checkout to change one setting keeps the page they were reading, and the app never sends them to a second tab of somebody else's design.                    |
| Checkout return | A completed embedded checkout writes no row. The sheet closes, the page refreshes for the provider's event, and the local stack forwards events with the Stripe CLI. `checkout.session.completed` and its async success read the subscription from Stripe and apply it through the same event path. | The redirect is gone but the rule is not: only a verified event grants a period, so a page that never sees the event shows the old plan instead of a plan nobody paid for. |
| Invoices        | `billing_invoice` mirrors each paid period; each row carries the provider's hosted URL.                                                                                                  | The list is ours to filter and render, while the document a person opens stays the provider's copy.                                                                                |
| Failed payment  | The subscription mirror carries the failed amount, currency and date; the shell reads billing once per request and states the notice above the page. A paid invoice clears it.            | A dunning notice follows the organization rather than one route, names what failed, and does not block work already paid for.                                                            |
| Migration       | `0007_billing` adds all four tables, the trigger and the backfill in one migration.                                                                                                       | The existing organizations, the new trigger and the code that reads them land together; no deployment window has an organization without a plan.                                                  |

## Consequences

- A new personal or shared organization has a plan before its first request; nothing in
  the sign-up path knows that billing exists.
- A personal organization holds one person, but its plan is still the
  person's own: `owner_type` stays `person`, and a shared organization's plan is
  a different row.
- Choosing a plan opens an embedded checkout in a sheet with the catalog's price
  and the organization's seat count. Nothing changes until the provider's webhook
  arrives, so closing the sheet changes no row.
- The local stack needs `pnpm stripe:listen`, which runs `stripe listen
  --forward-to` the web origin's `/api/billing/webhook` for checkout,
  subscription and invoice events, writes the `whsec_` it prints into
  `STRIPE_WEBHOOK_SECRET` and tells you to restart `pnpm dev`. Without a
  listener a payment succeeds and the plan stays as it was; the web app warns at
  startup when `STRIPE_SECRET_KEY` is set without `STRIPE_WEBHOOK_SECRET`, and a
  delivery with the wrong secret is refused and logged.
- A replayed event is one row of history and no second period. An event with an
  invalid signature is refused with a 400 and logged; it is never applied.
- The webhook route has a test that stubs an unconfigured provider and asserts
  a delivery is answered 503, so a missing key cannot come back as a 400 the
  provider treats as final.
- A scheduled cancellation keeps the plan and shows its end date. When the date
  passes the effective plan falls back to free, and a later event can grant the
  next period without a migration.
- The billing page cannot restate a catalog number: a drift test scans its files
  and fails on a price, credit count or seat count the module already defines.
- A deployment without Stripe still boots. The page reads the free plan; upgrade
  and manage answer that billing is not configured instead of pretending.
- The page states one person's used, reserved and included credits with the
  reset date, beside the organization's plan, seats and period end; a reservation
  moves while a run is live, a teammate's spend never moves it, and an upgrade
  raises the included figure without resetting the usage already counted.

## Deferred

- Plan-gated capabilities beyond credits, seats and workspaces (share links).
  The entitlement shape allows another field; this slice does not add one. PDF
  export joined the catalog in [pdf-export](pdf-export.md).
- Repricing an existing subscription in place. A live subscription is changed
  through the provider's portal rather than a second checkout, which is the safe
  subset of the glossary's "plan change".
- Metering, reservation and settlement live in
  [credits-and-reservation](credits-and-reservation.md).
- Tax, dunning schedules, proration display and annual plans.

## Revision 2026-12-12: the plan's workspace limit

Free allows three workspaces and every paid plan allows any number. The limit is
a field of the catalog and a count of rows; it is still not an entitlement, and
only a verified provider event writes one.

| Area | Decision | Why |
| --- | --- | --- |
| Catalog | `Plan.maxWorkspaces` is `3` on Free and `null` on Pro, Team and Enterprise; `null` means no limit, not zero. Free's features name the figure, so a page quotes the catalog. | One module states every plan limit a page shows or a request enforces. |
| The count | `WorkspaceReader.countActive` counts an organization's rows with `archived_at is null`. Archived workspaces are out of the count in both directions: archiving frees a slot and restoring takes one back. | v1 described archive as the safe answer to a full organization, and a downgrade must take no existing work away. |
| Under a lock | `createWithinLimit` and `restoreWithinLimit` take `pg_advisory_xact_lock(hashtext(organization_id))`, count and write in one transaction, and return `{ state: "created" }`, `{ state: "restored" }` or `{ state: "limit-reached", count }`. With `limit: null` the count is skipped and the row is written directly. | Two creates at the same moment cannot take the last slot, and the store answers a value instead of throwing. |
| The check's home | `workspace_create` and `workspace_restore` read the limit from `planInEffect(records.entitlement)` and refuse with `limit-reached`, naming the count, the limit and archiving, deleting or an upgrade. A page, a click and the agent hit the same code. | A refusal is a value the caller can show, and the capability, not the page, decides. |
| Which plan | The organization that holds the workspace decides: a personal organization uses the person's plan, a shared organization uses its own. | Contrast credits, which belong to the person while the organization pays. |
| Delete | `workspace_delete` declares `approval: "always"`, removes the row with its document room and ends both rooms in one store call, and keeps activity rows and chat threads. It needs no archive first, and it frees a slot the moment the row is gone. | A full organization needs a way to a free slot that keeps nothing, and the approval list is `workspace_archive` and `workspace_delete`. |
| One figure | `billing_read` answers `workspaces: { used, limit }` from the capability, and the Billing page prints it. | A page that recounts the rows would disagree with the refusal it shows. |
| The agent | The catalog carries the organization's billing read, so `workspace_create` sees the organization's own plan, and the refusal reaches the model as a tool result. | An agent on a Pro organization must not be told it is on Free. |

## Revision 2026-12-13: the limits a plan still gates

v1 sold six limits: credits, seats, workspace count, share links, PDF export and
voice input. The first three are in the catalog above. The other three are
surfaces with their own tickets — share links in #127, PDF export in #129, and
read-aloud with voice input in #122 — and each reads the plan from the same
catalog rather than deciding what a plan allows.

| Area | Decision | Why |
| --- | --- | --- |
| The full list | A plan's limits are credits, seats, workspace count, share links, PDF export and voice input. A new limit joins the catalog before a page or a capability reads it. | One module states every limit, so no surface invents a gate or misses one. |
| Downgrade | A downgrade keeps every workspace usable and only blocks creating one (or restoring an archived one back into the organization). | The limit decides what may be added, never what already exists; a plan change must not take work away. |
| The refusal | A gated surface refuses with the plan by name and the route that changes it, as a value from the capability. | The page and the agent show the same answer, and neither re-implements the rule. |

## Revision 2027-01-01: PDF export

The PDF export flag is now enforced. `Plan.capabilities.pdfExport` is `false`
on Free and `true` on Pro, Team and Enterprise, and the Pro and Team feature
lists name PDF export beside Enterprise's existing entry.

| Area | Decision | Why |
| --- | --- | --- |
| The gate | `export_document` and `export_canvas` resolve the plan through `workspacePlanFor` (`planInEffect`) and refuse a plan whose `capabilities.pdfExport` is false, naming the plan and its `upgradePath`. | A plan limit is checked in the capability and answered as a value, like the workspace limit and credits. |
| One surface | Each export capability checks only its own surface: the document reads its stored snapshot and the canvas answers with its file facts for the browser renderer. | The document and the canvas have different renderers and authorization stays per surface. |

The document exports as a PDF and the canvas as an SVG, both gated by the same
paid flag. See [pdf-export](pdf-export.md) for the renderers, streaming route
and UI.
