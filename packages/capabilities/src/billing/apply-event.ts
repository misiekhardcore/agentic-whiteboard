import type { ChangesPublisher } from "../context";

import { creditsChangeBatches } from "./changes";
import type { BillingEvent, BillingEventResult, BillingLedger } from "./events";
import type { SubscriptionStatus } from "./types";

const GRANTS_PLAN: readonly SubscriptionStatus[] = ["active", "trialing", "past_due", "canceled"];

export async function applyBillingEvent(
  ledger: BillingLedger,
  event: BillingEvent,
  publishChanges?: ChangesPublisher,
): Promise<BillingEventResult> {
  if (event.type === "ignored") {
    return { applied: false, reason: "ignored" };
  }

  const owner =
    event.owner ??
    (await ledger.resolveOwner({
      providerSubscriptionId: event.providerSubscriptionId,
      providerCustomerId: event.providerCustomerId,
    }));

  if (owner === null) {
    return { applied: false, reason: "unknown-owner" };
  }

  const claimed = await ledger.claimEvent({ id: event.id, type: event.providerType });
  if (!claimed) {
    return { applied: false, reason: "duplicate" };
  }

  let granted = false;

  try {
    switch (event.type) {
      case "subscription.changed": {
        await ledger.saveSubscription({
          owner,
          subscription: {
            provider: "stripe",
            providerCustomerId: event.providerCustomerId ?? "",
            providerSubscriptionId: event.providerSubscriptionId ?? "",
            planId: event.planId,
            status: event.status,
            seats: event.seats,
            currentPeriodStart: event.currentPeriodStart,
            currentPeriodEnd: event.currentPeriodEnd,
            cancelAtPeriodEnd: event.cancelAtPeriodEnd,
          },
        });

        if (GRANTS_PLAN.includes(event.status)) {
          await ledger.grantEntitlement({
            owner,
            planId: event.planId,
            seats: event.seats,
            periodStart: event.currentPeriodStart,
            periodEnd: event.currentPeriodEnd,
          });
          granted = true;
        }
        break;
      }

      case "subscription.ended": {
        if (event.providerSubscriptionId !== null) {
          await ledger.endSubscription({
            owner,
            providerSubscriptionId: event.providerSubscriptionId,
            endedAt: event.endedAt,
          });
        }
        break;
      }

      case "invoice.paid": {
        await ledger.recordInvoice({ owner, invoice: event.invoice });
        await ledger.clearPaymentFailure(owner);
        break;
      }

      case "invoice.failed": {
        await ledger.recordPaymentFailure({
          owner,
          paymentFailure: {
            amountCents: event.amountCents,
            currency: event.currency,
            failedAt: event.failedAt,
          },
        });
        break;
      }
    }
  } catch (error) {
    await ledger.releaseEvent({ id: event.id });
    throw error;
  }

  if (granted && publishChanges !== undefined) {
    try {
      publishChanges(creditsChangeBatches(owner));
    } catch (error) {
      console.error("[changes] a billing change could not be published", error);
    }
  }

  return { applied: true, reason: "applied" };
}
