---
title: Credits
summary: Understand the credit allowance, reservations, settlement and what happens when credits run out.
tags: credits, usage, budget, reservation, settlement, limits
---

## What a credit is

A credit is a thousand tokens of agent work. The plan grants a monthly allowance to each seat. Usage is counted in credits, not in prompts, so a long answer costs more than a short one.

## Reserve and settle

Before a run starts, the app reserves a grant of credits against the spender's allowance under a lock on the payer's entitlement. Two runs cannot both take the last grant. Each run has a reservation row keyed by its run id. When a run finishes, the reservation settles once with the tokens the run actually consumed, and every exit settles, including a stopped or failed run.

A failed run settles with what it used, so a provider outage does not leave credits locked forever. A killed process is reconciled by settlement too.

## Run budget

The chat composer and the Billing page show the same figures for the period: the limit, what is used, what is reserved, what remains and the date of the period end. The period follows the billing period for a subscriber and the UTC calendar month otherwise. Opening a turn checks the budget before reserving credits.

## Out of credits

When no credits remain, the composer names the reset date and links to **Billing** where you can upgrade the plan. An existing run keeps its reservation until it settles. You can still read and edit workspaces and documents without the agent while credits are spent.

## What the agent can do

The agent reports the tokens it used. It never reserves or settles credits and never charges an organization. It answers a question about its budget with an explanation and a link to Billing.

## A longer explanation of how reservation behaves under concurrency and failure

Reservation happens before the first model call, and the lock is taken on the payer's entitlement so two runs that start at the same moment cannot both spend the last grant. The reservation row records the spender, the owner that pays, the period it belongs to and the number of credits it holds. Settlement reads the run's token counts, converts them to credits and writes the final amount once. A second settlement for the same run is ignored because the row moves to settled only once.

A stopped run settles like any other run. The stop request writes the terminal state to the run row, the heartbeat aborts the model call and the wrapper settles the reservation with the tokens recorded so far. A run whose process disappears is reaped after its lease expires, marked interrupted and then settled by reconciliation. The allowance therefore never leaks a reservation when a worker crashes, and a retry of a failed prompt reuses the same run row and the same reservation instead of charging the person twice.

The figures on the Billing page are read from the same allowance row the composer checks, so the two screens cannot disagree. Used credits count every prompt that ran, including superseded prompts and prompts whose answer is still running. Reserved credits hold the grant for live runs. Remaining credits are the limit minus used and reserved, never below zero. When the period rolls over, the usage row for the new period starts at zero and the reservation carries the period it was taken in. An upgrade changes the plan in effect at the next period or immediately after the provider confirms it, and the next run reads the new limit without any other step.
