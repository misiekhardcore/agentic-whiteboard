import type { BillingEvent, BillingEventResult, BillingLedger } from "./events";
import type { SubscriptionStatus } from "./types";

/**
 * A status that still entitles the owner. Cancelled is here on purpose: the
 * provider keeps the paid period running until its end, so the plan stays
 * usable and the read falls back to free only when the date passes.
 */
const GRANTS_PLAN: readonly SubscriptionStatus[] = ["active", "trialing", "past_due", "canceled"];

/**
 * The one writer of an entitlement. A checkout return, a portal visit and a
 * page load all prove nothing; only this function, fed by a verified webhook
 * event, moves a plan or a period.
 *
 * The event is claimed after its owner is resolved, so an event that cannot be
 * attributed is not remembered as handled: a corrected delivery can still
 * apply, while a duplicate of an applied one cannot.
 */
export async function applyBillingEvent(
  ledger: BillingLedger,
  event: BillingEvent,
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

  return { applied: true, reason: "applied" };
}
