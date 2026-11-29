import { and, count, desc, eq, sql } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import {
  billingEvent,
  billingInvoice,
  billingSubscription,
  entitlement,
  member,
  organization,
  user,
} from "./schema";

export type BillingOwnerType = "person" | "organization";

/** The active account as a billing owner, with the facts authorization needs. */
export type BillingOwnerRecord = {
  ownerType: BillingOwnerType;
  ownerId: string;
  name: string;
  personal: boolean;
  role: string | null;
  activeMembers: number;
};

export type EntitlementRecord = {
  planId: string;
  seats: number;
  creditsUsed: number;
  periodStart: Date;
  periodEnd: Date;
};

export type BillingSubscriptionRecord = {
  ownerType: BillingOwnerType;
  ownerId: string;
  provider: string;
  providerCustomerId: string;
  providerSubscriptionId: string;
  planId: string;
  status: string;
  seats: number;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  paymentFailedAmountCents: number | null;
  paymentFailedCurrency: string | null;
  paymentFailedAt: Date | null;
};

export type BillingInvoiceRecord = {
  id: string;
  periodStart: Date;
  periodEnd: Date;
  amountCents: number;
  currency: string;
  status: string;
  hostedUrl: string;
};

export type BillingRecordsRow = {
  entitlement: EntitlementRecord | null;
  subscription: BillingSubscriptionRecord | null;
  invoices: BillingInvoiceRecord[];
};

export type BillingOwnerRef = { ownerType: BillingOwnerType; ownerId: string };

export type NewEntitlement = {
  owner: BillingOwnerRef;
  planId: string;
  seats: number;
  periodStart: string;
  periodEnd: string;
};

export type BillingStore = {
  account(input: { userId: string; accountId: string }): Promise<BillingOwnerRecord | null>;
  records(owner: BillingOwnerRef): Promise<BillingRecordsRow>;
  /** `true` when this provider event id is new; `false` when it was already applied. */
  claimEvent(input: { id: string; type: string }): Promise<boolean>;
  resolveOwner(input: {
    providerSubscriptionId: string | null;
    providerCustomerId: string | null;
  }): Promise<BillingOwnerRef | null>;
  saveSubscription(input: {
    owner: BillingOwnerRef;
    subscription: {
      providerCustomerId: string;
      providerSubscriptionId: string;
      planId: string;
      status: string;
      seats: number;
      currentPeriodStart: string | Date;
      currentPeriodEnd: string | Date;
      cancelAtPeriodEnd: boolean;
    };
  }): Promise<void>;
  endSubscription(input: {
    owner: BillingOwnerRef;
    providerSubscriptionId: string;
    endedAt: string;
  }): Promise<void>;
  grantEntitlement(input: NewEntitlement): Promise<void>;
  recordInvoice(input: {
    owner: BillingOwnerRef;
    invoice: {
      id: string;
      periodStart: string | Date;
      periodEnd: string | Date;
      amountCents: number;
      currency: string;
      status: string;
      hostedUrl: string;
    };
  }): Promise<void>;
  recordPaymentFailure(input: {
    owner: BillingOwnerRef;
    paymentFailure: { amountCents: number; currency: string; failedAt: string };
  }): Promise<void>;
  clearPaymentFailure(owner: BillingOwnerRef): Promise<void>;
  close(): Promise<void>;
};

function ownerTypeOf(value: string): BillingOwnerType {
  return value === "organization" ? "organization" : "person";
}

function entitlementOf(row: typeof entitlement.$inferSelect | undefined): EntitlementRecord | null {
  if (row === undefined) return null;

  return {
    planId: row.planId,
    seats: row.seats,
    creditsUsed: row.creditsUsed,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
  };
}

function subscriptionOf(
  row: typeof billingSubscription.$inferSelect | undefined,
): BillingSubscriptionRecord | null {
  if (row === undefined) return null;

  return {
    ownerType: ownerTypeOf(row.ownerType),
    ownerId: row.ownerId,
    provider: row.provider,
    providerCustomerId: row.providerCustomerId,
    providerSubscriptionId: row.providerSubscriptionId,
    planId: row.planId,
    status: row.status,
    seats: row.seats,
    currentPeriodStart: row.currentPeriodStart,
    currentPeriodEnd: row.currentPeriodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    paymentFailedAmountCents: row.paymentFailedAmountCents,
    paymentFailedCurrency: row.paymentFailedCurrency,
    paymentFailedAt: row.paymentFailedAt,
  };
}

/**
 * The billing rows and the writes a verified provider event needs. The rules
 * live in `@v2/capabilities`; this store answers what the rows say, so a rule
 * can change without a query moving.
 */
export function createBillingStore(source: DatabaseSource): BillingStore {
  const { database, pool } = resolveDatabase(source);

  return {
    async account({ userId, accountId }) {
      if (accountId === userId) {
        const people = await database
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(eq(user.id, userId))
          .limit(1);
        const person = people.at(0);
        if (person === undefined) return null;

        return {
          ownerType: "person",
          ownerId: person.id,
          name: person.name,
          personal: true,
          role: null,
          activeMembers: 1,
        };
      }

      const memberships = await database
        .select({ organizationName: organization.name, role: member.role })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(and(eq(member.organizationId, accountId), eq(member.userId, userId)))
        .limit(1);
      const membership = memberships.at(0);
      if (membership === undefined) return null;

      const totals = await database
        .select({ value: count() })
        .from(member)
        .where(eq(member.organizationId, accountId));

      return {
        ownerType: "organization",
        ownerId: accountId,
        name: membership.organizationName,
        personal: false,
        role: membership.role,
        activeMembers: Math.max(1, Number(totals.at(0)?.value ?? 1)),
      };
    },

    async records(owner) {
      const entitlements = await database
        .select()
        .from(entitlement)
        .where(
          and(eq(entitlement.ownerType, owner.ownerType), eq(entitlement.ownerId, owner.ownerId)),
        )
        .limit(1);

      const subscriptions = await database
        .select()
        .from(billingSubscription)
        .where(
          and(
            eq(billingSubscription.ownerType, owner.ownerType),
            eq(billingSubscription.ownerId, owner.ownerId),
          ),
        )
        .limit(1);

      const invoices = await database
        .select()
        .from(billingInvoice)
        .where(
          and(
            eq(billingInvoice.ownerType, owner.ownerType),
            eq(billingInvoice.ownerId, owner.ownerId),
          ),
        )
        .orderBy(desc(billingInvoice.periodStart));

      return {
        entitlement: entitlementOf(entitlements.at(0)),
        subscription: subscriptionOf(subscriptions.at(0)),
        invoices: invoices.map((invoice) => ({
          id: invoice.id,
          periodStart: invoice.periodStart,
          periodEnd: invoice.periodEnd,
          amountCents: invoice.amountCents,
          currency: invoice.currency,
          status: invoice.status,
          hostedUrl: invoice.hostedUrl,
        })),
      };
    },

    async claimEvent({ id, type }) {
      const claimed = await database
        .insert(billingEvent)
        .values({ eventId: id, type })
        .onConflictDoNothing({ target: billingEvent.eventId })
        .returning({ eventId: billingEvent.eventId });

      return claimed.length > 0;
    },

    async resolveOwner({ providerSubscriptionId, providerCustomerId }) {
      const condition =
        providerSubscriptionId !== null
          ? eq(billingSubscription.providerSubscriptionId, providerSubscriptionId)
          : providerCustomerId !== null
            ? eq(billingSubscription.providerCustomerId, providerCustomerId)
            : null;

      if (condition === null) return null;

      const rows = await database
        .select({
          ownerType: billingSubscription.ownerType,
          ownerId: billingSubscription.ownerId,
        })
        .from(billingSubscription)
        .where(condition)
        .limit(1);
      const row = rows.at(0);

      return row === undefined
        ? null
        : { ownerType: ownerTypeOf(row.ownerType), ownerId: row.ownerId };
    },

    async saveSubscription({ owner, subscription }) {
      const values = {
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        provider: "stripe",
        providerCustomerId: subscription.providerCustomerId,
        providerSubscriptionId: subscription.providerSubscriptionId,
        planId: subscription.planId,
        status: subscription.status,
        seats: subscription.seats,
        currentPeriodStart: new Date(subscription.currentPeriodStart),
        currentPeriodEnd: new Date(subscription.currentPeriodEnd),
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        updatedAt: new Date(),
      };

      await database
        .insert(billingSubscription)
        .values(values)
        .onConflictDoUpdate({
          target: [billingSubscription.ownerType, billingSubscription.ownerId],
          set: values,
        });
    },

    async endSubscription({ owner, providerSubscriptionId, endedAt }) {
      await database
        .update(billingSubscription)
        .set({
          status: "canceled",
          cancelAtPeriodEnd: false,
          updatedAt: new Date(endedAt),
        })
        .where(
          and(
            eq(billingSubscription.ownerType, owner.ownerType),
            eq(billingSubscription.ownerId, owner.ownerId),
            eq(billingSubscription.providerSubscriptionId, providerSubscriptionId),
          ),
        );
    },

    async grantEntitlement({ owner, planId, seats, periodStart, periodEnd }) {
      await database
        .insert(entitlement)
        .values({
          ownerType: owner.ownerType,
          ownerId: owner.ownerId,
          planId,
          seats,
          creditsUsed: 0,
          periodStart: new Date(periodStart),
          periodEnd: new Date(periodEnd),
        })
        .onConflictDoUpdate({
          target: [entitlement.ownerType, entitlement.ownerId],
          set: {
            planId: sql`excluded.plan_id`,
            seats: sql`excluded.seats`,
            periodStart: sql`excluded.period_start`,
            periodEnd: sql`excluded.period_end`,
            // A new period starts its own usage; an update of the same period
            // keeps the credits already spent.
            creditsUsed: sql`case when ${entitlement.periodStart} = excluded.period_start then ${entitlement.creditsUsed} else 0 end`,
            updatedAt: new Date(),
          },
        });
    },

    async recordInvoice({ owner, invoice }) {
      const values = {
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        periodStart: new Date(invoice.periodStart),
        periodEnd: new Date(invoice.periodEnd),
        amountCents: invoice.amountCents,
        currency: invoice.currency,
        status: invoice.status,
        hostedUrl: invoice.hostedUrl,
      };

      await database
        .insert(billingInvoice)
        .values({ id: invoice.id, ...values })
        .onConflictDoUpdate({ target: billingInvoice.id, set: values });
    },

    async recordPaymentFailure({ owner, paymentFailure }) {
      await database
        .update(billingSubscription)
        .set({
          paymentFailedAmountCents: paymentFailure.amountCents,
          paymentFailedCurrency: paymentFailure.currency,
          paymentFailedAt: new Date(paymentFailure.failedAt),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(billingSubscription.ownerType, owner.ownerType),
            eq(billingSubscription.ownerId, owner.ownerId),
          ),
        );
    },

    async clearPaymentFailure(owner) {
      await database
        .update(billingSubscription)
        .set({
          paymentFailedAmountCents: null,
          paymentFailedCurrency: null,
          paymentFailedAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(billingSubscription.ownerType, owner.ownerType),
            eq(billingSubscription.ownerId, owner.ownerId),
          ),
        );
    },

    close: () => pool.end(),
  };
}
