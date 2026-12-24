import {
  PLAN_IDS,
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

export type StripeEventFacts = {
  id: string;
  type: string;
  data: { object: unknown };
};

export type StripeSubscriptionItemFacts = {
  price: { id: string };
  quantity?: number | null;
  current_period_start: number;
  current_period_end: number;
};

export type StripeSubscriptionFacts = {
  id: string;
  customer: string | { id: string } | null;
  status: string;
  cancel_at_period_end: boolean;
  ended_at: number | null;
  canceled_at: number | null;
  metadata: Record<string, string>;
  items: { data: readonly StripeSubscriptionItemFacts[] };
};

export type StripeClient = {
  webhooks: {
    constructEvent(payload: string, signature: string, secret: string): StripeEventFacts;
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
    retrieve(subscriptionId: string): Promise<StripeSubscriptionFacts>;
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
  return SUBSCRIPTION_STATUSES.find((status) => status === value) ?? "incomplete";
}

function iso(seconds: number): string {
  return new Date(seconds * 1_000).toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function numberOf(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" ? value : null;
}

function idOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.id === "string") return value.id;
  return null;
}

function customerOf(value: unknown): string | { id: string } | null {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.id === "string") return { id: value.id };
  return null;
}

function ownerOf(metadata: unknown): BillingOwner | null {
  if (!isRecord(metadata)) return null;
  const ownerType = metadata.ownerType;
  const ownerId = metadata.ownerId;

  if (
    (ownerType !== "person" && ownerType !== "organization") ||
    typeof ownerId !== "string" ||
    ownerId.length === 0
  ) {
    return null;
  }

  return { ownerType, ownerId };
}

function metadataOf(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const metadata: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") return null;
    metadata[key] = entry;
  }

  return metadata;
}

function subscriptionItemOf(value: unknown): StripeSubscriptionItemFacts | null {
  if (!isRecord(value)) return null;
  const price = isRecord(value.price) ? textOf(value.price, "id") : null;
  const start = numberOf(value, "current_period_start");
  const end = numberOf(value, "current_period_end");

  if (price === null || start === null || end === null) return null;

  const quantity = value.quantity;

  return {
    price: { id: price },
    quantity: typeof quantity === "number" ? quantity : null,
    current_period_start: start,
    current_period_end: end,
  };
}

function subscriptionOf(value: unknown): StripeSubscriptionFacts | null {
  if (!isRecord(value)) return null;
  const id = textOf(value, "id");
  const status = textOf(value, "status");
  const metadata = metadataOf(value.metadata);

  if (id === null || status === null || metadata === null) return null;
  if (!isRecord(value.items) || !Array.isArray(value.items.data)) return null;

  const data: StripeSubscriptionItemFacts[] = [];

  for (const entry of value.items.data) {
    const item = subscriptionItemOf(entry);
    if (item === null) return null;
    data.push(item);
  }

  return {
    id,
    status,
    metadata,
    items: { data },
    customer: customerOf(value.customer),
    cancel_at_period_end: value.cancel_at_period_end === true,
    ended_at: numberOf(value, "ended_at"),
    canceled_at: numberOf(value, "canceled_at"),
  };
}

function planIdForPrice(
  priceIds: Partial<Record<PlanId, string>>,
  priceId: string | null,
): PlanId | null {
  if (priceId === null) return null;

  return PLAN_IDS.find((planId) => priceIds[planId] === priceId) ?? null;
}

function ignored(event: StripeEventFacts): BillingEvent {
  return { id: event.id, type: "ignored", providerType: event.type };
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
    subscription: StripeSubscriptionFacts,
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

  function normalizedSubscription(event: StripeEventFacts): BillingEvent {
    const subscription = subscriptionOf(event.data.object);
    if (subscription === null) return ignored(event);

    return subscriptionEvent(subscription, event.id, event.type);
  }

  async function normalizedCheckoutSession(event: StripeEventFacts): Promise<BillingEvent> {
    if (!isRecord(event.data.object)) return ignored(event);

    const mode = textOf(event.data.object, "mode");
    const providerSubscriptionId = idOf(event.data.object.subscription);

    if (mode !== "subscription" || providerSubscriptionId === null) return ignored(event);

    let subscription: StripeSubscriptionFacts;

    try {
      subscription = await stripe().subscriptions.retrieve(providerSubscriptionId);
    } catch {
      throw new BillingProviderError("unavailable", "The checkout subscription could not be read.");
    }

    return subscriptionEvent(subscription, event.id, event.type);
  }

  function normalizedInvoice(event: StripeEventFacts): BillingEvent {
    if (!isRecord(event.data.object)) return ignored(event);

    const invoice = event.data.object;
    const parent = isRecord(invoice.parent) ? invoice.parent : null;
    const details =
      parent !== null && isRecord(parent.subscription_details) ? parent.subscription_details : null;
    const invoiceId = textOf(invoice, "id");
    const currency = textOf(invoice, "currency");
    const periodStart = numberOf(invoice, "period_start");
    const periodEnd = numberOf(invoice, "period_end");

    if (invoiceId === null || currency === null || periodStart === null || periodEnd === null) {
      return ignored(event);
    }

    const owner = details === null ? null : ownerOf(details.metadata);
    const providerSubscriptionId = details === null ? null : idOf(details.subscription);
    const providerCustomerId = idOf(invoice.customer);
    const amountPaid = numberOf(invoice, "amount_paid") ?? 0;
    const amountDue = numberOf(invoice, "amount_due") ?? 0;

    if (event.type === "invoice.payment_failed") {
      const failedAt = numberOf(invoice, "created");
      if (failedAt === null) return ignored(event);

      return {
        id: event.id,
        type: "invoice.failed",
        providerType: event.type,
        owner,
        providerSubscriptionId,
        providerCustomerId,
        amountCents: amountDue,
        currency,
        failedAt: iso(failedAt),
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
        id: invoiceId,
        periodStart: iso(periodStart),
        periodEnd: iso(periodEnd),
        amountCents: amountPaid > 0 ? amountPaid : amountDue,
        currency,
        status: textOf(invoice, "status") ?? "paid",
        hostedUrl: textOf(invoice, "hosted_invoice_url") ?? textOf(invoice, "invoice_pdf") ?? "",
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
      let event: StripeEventFacts;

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
          return ignored(event);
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
