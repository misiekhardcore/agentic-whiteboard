import {
  OrganizationActionError,
  creditsForTokens,
  DEFAULT_PLAN_ID,
  PLAN_IDS,
} from "@v2/capabilities";
import type {
  BillingGateway,
  BillingRecords,
  CreditUsage,
  Entitlement,
  Invoice,
  PaymentFailure,
  PlanId,
  Subscription,
  SubscriptionStatus,
} from "@v2/capabilities";
import { isRole } from "@v2/contracts";
import type { Role } from "@v2/contracts";
import type {
  BillingOwnerRef,
  BillingRecordsRow,
  BillingSubscriptionRecord,
  EntitlementRecord,
} from "@v2/db";

import { creditStore } from "./credits";
import { BillingProviderError } from "./provider";
import { billingProvider } from "./provider-instance";
import { billingStore } from "./store";

const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "incomplete",
  "unpaid",
];

function planIdOf(value: string): PlanId {
  return (PLAN_IDS as readonly string[]).includes(value) ? (value as PlanId) : DEFAULT_PLAN_ID;
}

function statusOf(value: string): SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(value)
    ? (value as SubscriptionStatus)
    : "incomplete";
}

function roleOf(value: string | null): Role | null {
  if (value === null) return null;
  return isRole(value) ? value : "member";
}

function entitlementOf(row: EntitlementRecord | null): Entitlement | null {
  if (row === null) return null;

  return {
    planId: planIdOf(row.planId),
    seats: row.seats,
    periodStart: row.periodStart.toISOString(),
    periodEnd: row.periodEnd.toISOString(),
  };
}

function subscriptionOf(row: BillingSubscriptionRecord | null): Subscription | null {
  if (row === null) return null;

  return {
    provider: "stripe",
    providerCustomerId: row.providerCustomerId,
    providerSubscriptionId: row.providerSubscriptionId,
    planId: planIdOf(row.planId),
    status: statusOf(row.status),
    seats: row.seats,
    currentPeriodStart: row.currentPeriodStart.toISOString(),
    currentPeriodEnd: row.currentPeriodEnd.toISOString(),
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  };
}

function paymentFailureOf(row: BillingSubscriptionRecord | null): PaymentFailure | null {
  if (
    row === null ||
    row.paymentFailedAmountCents === null ||
    row.paymentFailedCurrency === null ||
    row.paymentFailedAt === null
  ) {
    return null;
  }

  return {
    amountCents: row.paymentFailedAmountCents,
    currency: row.paymentFailedCurrency,
    failedAt: row.paymentFailedAt.toISOString(),
  };
}

function recordsOf(row: BillingRecordsRow, credits: CreditUsage): BillingRecords {
  const invoices: Invoice[] = row.invoices.map((invoice) => ({
    id: invoice.id,
    periodStart: invoice.periodStart.toISOString(),
    periodEnd: invoice.periodEnd.toISOString(),
    amountCents: invoice.amountCents,
    currency: invoice.currency,
    status: invoice.status,
    hostedUrl: invoice.hostedUrl,
  }));

  return {
    entitlement: entitlementOf(row.entitlement),
    credits,
    subscription: subscriptionOf(row.subscription),
    paymentFailure: paymentFailureOf(row.subscription),
    invoices,
  };
}

function providerRefusal(error: unknown): OrganizationActionError {
  if (error instanceof BillingProviderError) {
    return new OrganizationActionError("unavailable", error.message);
  }

  console.error("[billing] provider call failed:", error instanceof Error ? error.message : error);
  return new OrganizationActionError("unavailable", "Billing is unavailable right now. Try again.");
}

export function billingGateway(): BillingGateway {
  return {
    async context({ memberId }) {
      const row = await billingStore().context({ memberId });
      if (row === null) return null;

      return {
        organization: {
          id: row.organizationId,
          name: row.organizationName,
          personal: row.personal,
        },
        owner: { ownerType: row.ownerType, ownerId: row.ownerId },
        role: roleOf(row.role),
        activeMembers: row.activeMembers,
        memberId: row.memberId,
      };
    },

    async records({ owner, memberId }: { owner: BillingOwnerRef; memberId: string }) {
      const row = await billingStore().records(owner);
      const entitlement = entitlementOf(row.entitlement);

      const credits =
        entitlement === null
          ? { used: 0, reserved: 0 }
          : await creditStore().usage({
              memberId,
              payer: owner,
              period: {
                start: new Date(entitlement.periodStart),
                end: new Date(entitlement.periodEnd),
              },
            });

      return recordsOf(row, credits);
    },

    async checkout(input) {
      try {
        return await billingProvider().checkout(input);
      } catch (error) {
        throw providerRefusal(error);
      }
    },

    async portal(input) {
      try {
        return await billingProvider().portal(input);
      } catch (error) {
        throw providerRefusal(error);
      }
    },

    async reserveCredits({ memberId, payer, period, runId, credits, limit }) {
      const store = creditStore();
      const now = new Date();

      await store.reconcile({ memberId, now, creditsFor: creditsForTokens });

      return store.reserve({
        memberId,
        payer,
        period: { start: new Date(period.start), end: new Date(period.end) },
        runId,
        credits,
        limit,
        now,
      });
    },

    async settleRun({ runId, credits }) {
      await creditStore().settle({ runId, credits, now: new Date() });
    },
  };
}
