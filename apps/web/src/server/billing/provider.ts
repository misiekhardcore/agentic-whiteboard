import {
  planById,
  type BillingEvent,
  type BillingOwner,
  type Plan,
  type PlanId,
  type SubscriptionStatus,
} from "@v2/capabilities";
import { type Environment, envValue } from "@v2/config/env/read";
import Stripe from "stripe";

import { routes } from "@/src/routes";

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
  }): Promise<{ clientSecret: string }>;
  portal(input: { owner: BillingOwner; customerId: string }): Promise<{ url: string }>;
  parseWebhook(input: { payload: string; signature: string }): Promise<BillingEvent>;
};

export type StripeClient = {
  webhooks: {
    constructEvent(payload: string, signature: string, secret: string): Stripe.Event;
  };
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams): Promise<{
        url: string | null;
        client_secret: string | null;
      }>;
    };
  };
  billingPortal: {
    sessions: {
      create(params: Stripe.BillingPortal.SessionCreateParams): Promise<{ url: string }>;
    };
  };
  subscriptions: {
    retrieve(subscriptionId: string): Promise<Stripe.Subscription>;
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

  function subscriptionEvent(
    subscription: Stripe.Subscription,
    id: string,
    type: string,
  ): BillingEvent {
    const item = subscription.items.data.at(0);
    const planId = planIdForPrice(options.priceIds, item?.price.id ?? null);
    const owner = ownerOf(subscription.metadata);

    if (planId === null || item === undefined) {
      return { id, type: "ignored", providerType: type };
    }

    if (type === "customer.subscription.deleted") {
      return {
        id,
        type: "subscription.ended",
        providerType: type,
        owner,
        providerSubscriptionId: subscription.id,
        providerCustomerId: idOf(subscription.customer),
        endedAt: iso(
          subscription.ended_at ?? subscription.canceled_at ?? Math.floor(Date.now() / 1_000),
        ),
      };
    }

    return {
      id,
      type: "subscription.changed",
      providerType: type,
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

  function normalizedSubscription(event: Stripe.Event): BillingEvent {
    return subscriptionEvent(event.data.object as Stripe.Subscription, event.id, event.type);
  }

  async function normalizedCheckoutSession(event: Stripe.Event): Promise<BillingEvent> {
    const checkout = event.data.object as Stripe.Checkout.Session;
    const providerSubscriptionId = idOf(checkout.subscription);

    if (checkout.mode !== "subscription" || providerSubscriptionId === null) {
      return { id: event.id, type: "ignored", providerType: event.type };
    }

    let subscription: Stripe.Subscription;

    try {
      subscription = await stripe().subscriptions.retrieve(providerSubscriptionId);
    } catch {
      throw new BillingProviderError("unavailable", "The checkout subscription could not be read.");
    }

    return subscriptionEvent(subscription, event.id, event.type);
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
          ui_mode: "embedded_page",
          redirect_on_completion: "if_required",
          ...(customerId === null ? {} : { customer: customerId }),
          client_reference_id: `${owner.ownerType}:${owner.ownerId}`,
          line_items: [{ price: priceId, quantity: seats }],
          metadata,
          subscription_data: { metadata },
          return_url: `${options.appOrigin}${routes.dashboardBilling}`,
        });

        if (session.client_secret === null) {
          throw new BillingProviderError(
            "unavailable",
            "The provider did not return a checkout session.",
          );
        }

        return { clientSecret: session.client_secret };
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

    async parseWebhook({ payload, signature }) {
      if (options.webhookSecret === undefined || options.webhookSecret.length === 0) {
        throw new BillingProviderError(
          "unconfigured",
          "Billing webhooks are not configured: set STRIPE_WEBHOOK_SECRET.",
        );
      }

      const webhooks = stripe().webhooks;
      let event: Stripe.Event;

      try {
        event = webhooks.constructEvent(payload, signature, options.webhookSecret);
      } catch {
        throw new BillingProviderError("invalid-signature", "The webhook signature is invalid.");
      }

      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          return normalizedCheckoutSession(event);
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

export function priceIdsFromEnvironment(
  env: Environment = process.env,
): Partial<Record<PlanId, string>> {
  const priceIds: Partial<Record<PlanId, string>> = {};

  for (const plan of ["pro", "team", "enterprise"] as const) {
    const planDefinition = planById(plan);
    const name = planDefinition?.providerPriceEnv;
    if (name === null || name === undefined) continue;

    const value = envValue(env, name);
    if (value !== undefined) priceIds[plan] = value;
  }

  return priceIds;
}
