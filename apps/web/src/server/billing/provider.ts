import {
  planById,
  type BillingEvent,
  type BillingOwner,
  type Plan,
  type PlanId,
  type SubscriptionStatus,
} from "@v2/capabilities";
import Stripe from "stripe";

import { routes } from "@/src/routes";

/**
 * A provider fact the caller cannot fix by retrying: a signature that does not
 * match, a deployment without the provider configured, or a provider call that
 * failed. Mapped to a refused capability or an HTTP status by the caller.
 */
export class BillingProviderError extends Error {
  readonly code: "invalid-signature" | "unconfigured" | "unavailable";

  constructor(code: "invalid-signature" | "unconfigured" | "unavailable", message: string) {
    super(message);
    this.name = "BillingProviderError";
    this.code = code;
  }
}

export type BillingProvider = {
  checkout(input: {
    owner: BillingOwner;
    plan: Plan;
    seats: number;
    customerId: string | null;
  }): Promise<{ url: string }>;
  portal(input: { owner: BillingOwner; customerId: string }): Promise<{ url: string }>;
  /** Verifies the provider's signature and translates the event. Throws `invalid-signature`. */
  parseWebhook(input: { payload: string; signature: string }): BillingEvent;
};

/** The slice of the Stripe client this adapter uses; tests inject a double. */
export type StripeClient = {
  webhooks: {
    constructEvent(payload: string, signature: string, secret: string): Stripe.Event;
  };
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string | null }>;
    };
  };
  billingPortal: {
    sessions: {
      create(params: Stripe.BillingPortal.SessionCreateParams): Promise<{ url: string }>;
    };
  };
};

export type StripeProviderOptions = {
  secretKey: string | undefined;
  webhookSecret: string | undefined;
  priceIds: Partial<Record<PlanId, string>>;
  appOrigin: string;
  client?: StripeClient;
};

const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "incomplete",
  "unpaid",
];

function statusOf(value: string): SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(value)
    ? (value as SubscriptionStatus)
    : "incomplete";
}

function iso(seconds: number): string {
  return new Date(seconds * 1_000).toISOString();
}

function ownerOf(metadata: Stripe.Metadata | null | undefined): BillingOwner | null {
  const ownerType = metadata?.ownerType;
  const ownerId = metadata?.ownerId;

  if (
    (ownerType !== "person" && ownerType !== "organization") ||
    typeof ownerId !== "string" ||
    ownerId.length === 0
  ) {
    return null;
  }

  return { ownerType, ownerId };
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (typeof value === "string") return value;
  if (value !== null && value !== undefined && typeof value === "object") return value.id;
  return null;
}

function planIdForPrice(
  priceIds: Partial<Record<PlanId, string>>,
  priceId: string | null,
): PlanId | null {
  if (priceId === null) return null;

  for (const [planId, configured] of Object.entries(priceIds)) {
    if (configured === priceId) return planId as PlanId;
  }

  return null;
}

/**
 * The Stripe adapter behind the billing port. The kernel never imports it: it
 * verifies the webhook signature, maps a price id to a catalog plan, and hands
 * the kernel a normalized event. The plan catalog stays the one definition of
 * what a price buys; this module only names the deployment's price ids.
 */
export function createStripeProvider(options: StripeProviderOptions): BillingProvider {
  let client: StripeClient | null = options.client ?? null;

  function stripe(): StripeClient {
    if (client !== null) return client;

    if (options.secretKey === undefined || options.secretKey.length === 0) {
      throw new BillingProviderError(
        "unconfigured",
        "Billing is not configured: set STRIPE_SECRET_KEY.",
      );
    }

    client = new Stripe(options.secretKey);
    return client;
  }

  function webhookClient(): StripeClient {
    if (options.client !== undefined) return options.client;
    if (options.secretKey !== undefined && options.secretKey.length > 0) return stripe();

    // Signature verification is local; a placeholder key lets a deployment
    // report an invalid webhook instead of a missing checkout key.
    client = new Stripe("sk_webhook_verification_only");
    return client;
  }

  function normalizedSubscription(event: Stripe.Event): BillingEvent {
    const subscription = event.data.object as Stripe.Subscription;
    const item = subscription.items.data.at(0);
    const planId = planIdForPrice(options.priceIds, item?.price.id ?? null);
    const owner = ownerOf(subscription.metadata);

    if (planId === null || item === undefined) {
      return { id: event.id, type: "ignored", providerType: event.type };
    }

    if (event.type === "customer.subscription.deleted") {
      return {
        id: event.id,
        type: "subscription.ended",
        providerType: event.type,
        owner,
        providerSubscriptionId: subscription.id,
        providerCustomerId: idOf(subscription.customer),
        endedAt: iso(
          subscription.ended_at ?? subscription.canceled_at ?? Math.floor(Date.now() / 1_000),
        ),
      };
    }

    return {
      id: event.id,
      type: "subscription.changed",
      providerType: event.type,
      owner,
      providerSubscriptionId: subscription.id,
      providerCustomerId: idOf(subscription.customer),
      planId,
      status: statusOf(subscription.status),
      seats: item.quantity ?? 1,
      currentPeriodStart: iso(item.current_period_start),
      currentPeriodEnd: iso(item.current_period_end),
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
    };
  }

  function normalizedInvoice(event: Stripe.Event): BillingEvent {
    const invoice = event.data.object as Stripe.Invoice;
    const details = invoice.parent?.subscription_details ?? null;
    const owner = ownerOf(details?.metadata);
    const providerSubscriptionId = idOf(details?.subscription);
    const providerCustomerId = idOf(invoice.customer);

    if (event.type === "invoice.payment_failed") {
      return {
        id: event.id,
        type: "invoice.failed",
        providerType: event.type,
        owner,
        providerSubscriptionId,
        providerCustomerId,
        amountCents: invoice.amount_due,
        currency: invoice.currency,
        failedAt: iso(invoice.created),
      };
    }

    return {
      id: event.id,
      type: "invoice.paid",
      providerType: event.type,
      owner,
      providerSubscriptionId,
      providerCustomerId,
      invoice: {
        id: invoice.id,
        periodStart: iso(invoice.period_start),
        periodEnd: iso(invoice.period_end),
        amountCents: invoice.amount_paid > 0 ? invoice.amount_paid : invoice.amount_due,
        currency: invoice.currency,
        status: invoice.status ?? "paid",
        hostedUrl: invoice.hosted_invoice_url ?? invoice.invoice_pdf ?? "",
      },
    };
  }

  return {
    async checkout({ owner, plan, seats, customerId }) {
      const priceId = options.priceIds[plan.id];
      if (priceId === undefined || priceId.length === 0) {
        throw new BillingProviderError(
          "unconfigured",
          `Billing is not configured for ${plan.name}: set ${plan.providerPriceEnv ?? "a price id"}.`,
        );
      }

      const metadata = { ownerType: owner.ownerType, ownerId: owner.ownerId };

      try {
        const session = await stripe().checkout.sessions.create({
          mode: "subscription",
          ...(customerId === null ? {} : { customer: customerId }),
          client_reference_id: `${owner.ownerType}:${owner.ownerId}`,
          line_items: [{ price: priceId, quantity: seats }],
          metadata,
          subscription_data: { metadata },
          allow_promotion_codes: true,
          success_url: `${options.appOrigin}${routes.dashboardBilling}?checkout=complete`,
          cancel_url: `${options.appOrigin}${routes.dashboardBilling}?checkout=cancelled`,
        });

        if (session.url === null) {
          throw new BillingProviderError(
            "unavailable",
            "The provider did not return a checkout page.",
          );
        }

        return { url: session.url };
      } catch (error) {
        if (error instanceof BillingProviderError) throw error;
        throw new BillingProviderError("unavailable", "Checkout could not be opened. Try again.");
      }
    },

    async portal({ customerId }) {
      try {
        const session = await stripe().billingPortal.sessions.create({
          customer: customerId,
          return_url: `${options.appOrigin}${routes.dashboardBilling}`,
        });

        return { url: session.url };
      } catch (error) {
        if (error instanceof BillingProviderError) throw error;
        throw new BillingProviderError("unavailable", "The billing portal could not be opened.");
      }
    },

    parseWebhook({ payload, signature }) {
      if (options.webhookSecret === undefined || options.webhookSecret.length === 0) {
        throw new BillingProviderError(
          "unconfigured",
          "Billing webhooks are not configured: set STRIPE_WEBHOOK_SECRET.",
        );
      }

      let event: Stripe.Event;

      try {
        event = webhookClient().webhooks.constructEvent(payload, signature, options.webhookSecret);
      } catch {
        throw new BillingProviderError("invalid-signature", "The webhook signature is invalid.");
      }

      switch (event.type) {
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
          return normalizedSubscription(event);
        case "invoice.paid":
        case "invoice.payment_succeeded":
        case "invoice.payment_failed":
          return normalizedInvoice(event);
        default:
          return { id: event.id, type: "ignored", providerType: event.type };
      }
    },
  };
}

/** The deployment's price ids, read from the variables the catalog names. */
export function priceIdsFromEnvironment(
  env: Record<string, string | undefined> = process.env,
): Partial<Record<PlanId, string>> {
  const priceIds: Partial<Record<PlanId, string>> = {};

  for (const plan of ["pro", "team", "enterprise"] as const) {
    const planDefinition = planById(plan);
    const name = planDefinition?.providerPriceEnv;
    if (name === null || name === undefined) continue;

    const value = env[name]?.trim();
    if (value !== undefined && value.length > 0) priceIds[plan] = value;
  }

  return priceIds;
}
