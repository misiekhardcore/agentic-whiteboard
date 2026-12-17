# Credits: reserve before a run, settle after it

Status: accepted
Date: 2026-12-11

## Context

A plan states an agent credit limit, but nothing spent it. Runs started without a
check, usage was never charged, and a person could not answer "why can't I start
a run" without asking support. A credit is a thousand tokens.

The hard parts are small: two runs starting at the same moment must not both
pass a limit only one of them fits in, every exit must release what it held and
charge what it used, and a run that dies must not leak its grant. The app owns
the counter because it already owns the entitlement; the agent service reports
tokens and never charges.

A person spends and the organization pays. Each person holds the plan's whole
per-seat allowance, so one member's spend never moves another member's figure,
and the organization's bill stays one row. An entitlement states the allowance; a
counter records the use.

## Decisions

The usage row is keyed on the membership, so a person who leaves keeps their
spend and the bill; [membership-history](membership-history.md) decides how.

| Area | Decision | Why |
| --- | --- | --- |
| Unit | `creditsForTokens` rounds tokens up to the next thousand in `packages/capabilities/src/billing/credits.ts`. | One definition of a credit, read by the reservation, the settlement and the page. |
| Grant | A run reserves `RUN_CREDIT_GRANT` credits before it starts, in one `INSERT … ON CONFLICT … DO UPDATE … WHERE used + reserved + grant <= limit` that also checks the period end. Zero rows updated means the limit is hit. | The database decides the race, not a read followed by a write: two runs cannot both take the last grant, and two members of one organization never share a limit. |
| Usage row | `credit_usage` holds one row per membership and `period_start`, with `used` and `reserved`. `credit_reservation` carries the `member_id` that took the grant and the payer's plan key, so a settle credits the seat the reserve charged. A new period is a new row, so nothing resets a counter and a rolled-over period cannot charge the old one. The membership row is revoked, never deleted, and its foreign key restricts deletion, so a person who leaves keeps the spend. | One row states who spent and who paid: the seat spent, the organization paid, and no member can spend a teammate's allowance. |
| Begin | `run.reserve` authorizes the organization, reads the run budget and refuses with the figures, the reset date and the upgrade path before it reserves anything. The web app opens the run row, then reserves; a refusal closes the run as `out-of-credits`. | "Why can't I start a run" is answered server-side, and a refused run holds no grant. |
| Exit | `run.settle` charges `creditsForTokens(input + output)` and releases the grant. It runs when the stream ends, when the stop route answers, and when a retry reopens a run. Settlement is idempotent because it deletes the reservation row first. | Finished, failed, stopped, aborted and interrupted runs all settle through one path. |
| Reconciliation | Before a reservation, the owner's reservations whose run row is missing or no longer `running`/`awaiting_approval` are settled from the tokens the run reported. | A killed process cannot settle itself; the next start does it, charging what was used instead of leaking the grant. |
| Read | `used` and `reserved` are read from the person's `credit_usage` row for the current `period_start`; `included` is the plan's `creditsPerMonth` for one person, never multiplied or divided by seats. `run.budget` and `billing.read` both answer from that sum, and the shell and the billing page read the billing read rather than deriving a figure of their own. | The composer, the shell and the billing page read one shape and cannot disagree. |
| UI | The billing page states used, reserved, limit and period end; the chat panel polls the budget while a run is live and replaces the composer with the reset date and the upgrade link when nothing is left. | A person answers "why can't I start a run" without support. |
| Between steps | The agent does not stop a run on credits. The reservation gates the start, and `run.settle` charges what the run used, even when that is more than its grant. A run ends on its own answer, on a person's stop, on a lost authority or on a failed model call. | Revision 2026-12-13: a prompt with the tool list costs about 8 credits, more than the 5-credit grant, so the check stopped every turn before its first tool ran. A prompt is not free, and a run must be able to do one step. |
| Upgrade | Raising the limit changes the plan; a plan change before the current period ends keeps that period, so `included` rises while `used` stays and the usage row it selected stays the one read. A change at or after the period end starts the new period at zero. A downgrade is refused at the next run by the same budget check. | Paying more must not hand back credits already spent. |
| Entitlement | The row keeps the plan, the seats and the period. `credits_used` and `credits_reserved` are dropped by `0014_credit_usage`; only the webhook writes the entitlement, and usage belongs to people. | One owner per fact: the usage row owns the spend, the entitlement owns the allowance. |

## Consequences

- Starting a run with no allowance returns 402 with the figures, the period end
  and the upgrade path; no reservation and no charged credit.
- A run that dies is reconciled on the owner's next start: its grant is released
  and its reported tokens are charged.
- Stop ends the run at the next step; the partial transcript stays and the spend
  is recorded.
- There is no prompt count, prompt quota or per-member allowance anywhere in the
  plan, the entitlement or the copy.

## Deferred

- Sharing one person's allowance with a teammate. There is no pool: a per-seat
  price with a shared pool is a different product.
- Projecting spend inside one model call; the graph stops at the next step
  boundary, after the call in flight reports its tokens.
- Refunds and credit grants outside a paid period.
