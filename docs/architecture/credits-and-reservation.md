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
the ledger because it already owns the entitlement; the agent service reports
tokens and never charges.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Unit | `creditsForTokens` rounds tokens up to the next thousand in `packages/capabilities/src/billing/credits.ts`. | One definition of a credit, read by the reservation, the settlement and the page. |
| Grant | A run reserves `RUN_CREDIT_GRANT` credits before it starts, in one conditional `UPDATE` that adds the grant only while `used + reserved + grant <= limit` and the period has not ended. | The database decides the race, not a read followed by a write: two runs cannot both take the last grant. |
| Reservation key | `credit_reservation` is keyed by run id and carries the owner, the grant and the entitlement period it was taken in. Its `(owner_type, owner_id)` cascades from `entitlement`, so a deleted entitlement takes its reservations with it; `run_id` is not a foreign key, because a reservation whose run row is missing must still be reconciled rather than deleted. | A resend is the same reservation, a rolled-over period cannot charge last period's work to this one, and a killed run's grant is not leaked. |
| Begin | `run.reserve` authorizes the account, reads the run budget and refuses with the figures, the reset date and the upgrade path before it reserves anything. The web app opens the run row, then reserves; a refusal closes the run as `out-of-credits`. | "Why can't I start a run" is answered server-side, and a refused run holds no grant. |
| Exit | `run.settle` charges `creditsForTokens(input + output)` and releases the grant. It runs when the stream ends, when the stop route answers, and when a retry reopens a run. Settlement is idempotent because it deletes the reservation row first. | Finished, failed, stopped, aborted and interrupted runs all settle through one path. |
| Reconciliation | Before a reservation, the owner's reservations whose run row is missing or no longer `running`/`awaiting_approval` are settled from the tokens the run reported. | A killed process cannot settle itself; the next start does it, charging what was used instead of leaking the grant. |
| Read | `run.budget` returns the limit, used, reserved, remaining, the grant, the period end and the upgrade path. The billing read returns the same `CreditBudget`. | The composer, the shell and the billing page read one shape and cannot disagree. |
| UI | The billing page states used, reserved, limit and period end; the chat panel polls the budget while a run is live and replaces the composer with the reset date and the upgrade link when nothing is left. | A person answers "why can't I start a run" without support. |
| Between steps | The graph asks the budget for a verdict beside the authority verdict in `reason` and `tools`: when the run's reported tokens reach its reservation, it ends as `stopped` with reason `out-of-credits`, keeping the checkpoint already written. The agent service reads the reservation and the run row; it never writes either. | Stopping is a property of the loop, so a spent run cannot make one more paid call, and the person keeps the work already done. |
| Upgrade | Raising the limit changes the plan; usage is kept because only `grant_entitlement` resets usage, and only when the period start changes. A downgrade is refused at the next run by the same budget check. | Paying more must not hand back credits already spent. |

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

- Per-seat pooling of one organization's credits beyond the single entitlement
  row the plan already grants.
- Projecting spend inside one model call; the graph stops at the next step
  boundary, after the call in flight reports its tokens.
- Refunds and credit grants outside a paid period.
