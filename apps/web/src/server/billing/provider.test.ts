import { createHmac } from "node:crypto";

import { planById, type Plan } from "@v2/capabilities";
import { describe, expect, it, vi } from "vitest";

import { BillingProviderError, createStripeProvider } from "./provider";
import type { StripeClient, StripeEventFacts, StripeSubscriptionFacts } from "./provider";

const WEBHOOK_SECRET = "whsec_test";
const PRICE_IDS = {
  pro: "price_pro",
  team: "price_team",
  enterprise: "price_enterprise",
};

function signed(payload: string): string {
  const timestamp = Math.floor(Date.now() / 1_000);
  const signature = createHmac("sha256", WEBHOOK_SECRET)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

function provider(client?: StripeClient) {
  return createStripeProvider({
    secretKey: "sk_test_dummy",
    webhookSecret: WEBHOOK_SECRET,
    priceIds: PRICE_IDS,
    appOrigin: "https://app.example",
    client,
  });
}

function planNamed(id: string): Plan {
  const plan = planById(id);
  if (plan === null) throw new Error(`expected a ${id} plan`);
  return plan;
}

function subscriptionFacts(
  overrides: Partial<StripeSubscriptionFacts> = {},
): StripeSubscriptionFacts {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    ended_at: null,
    canceled_at: null,
    metadata: { ownerType: "organization", ownerId: "org-1" },
    items: {
      data: [
        {
          price: { id: "price_pro" },
          quantity: 1,
          current_period_start: 1_764_547_200,
          current_period_end: 1_767_139_200,
        },
      ],
    },
    ...overrides,
  };
}

function eventFacts(id: string, type: string, object: unknown): StripeEventFacts {
  return { id, type, data: { object } };
}

function unusedClient(): StripeClient {
  return {
    webhooks: { constructEvent: () => eventFacts("evt_unused", "unused", {}) },
    checkout: { sessions: { create: () => Promise.resolve({ url: null, client_secret: null }) } },
    billingPortal: {
      sessions: { create: () => Promise.resolve({ url: "https://portal.example/unused" }) },
    },
    subscriptions: { retrieve: () => Promise.resolve(subscriptionFacts()) },
  };
}

function subscriptionPayload(priceId = "price_team"): string {
  return JSON.stringify({
    id: "evt_1",
    object: "event",
    type: "customer.subscription.updated",
    data: {
      object: {
        id: "sub_1",
        object: "subscription",
        customer: "cus_1",
        status: "active",
        cancel_at_period_end: false,
        metadata: { ownerType: "organization", ownerId: "org-1" },
        items: {
          object: "list",
          data: [
            {
              id: "si_1",
              quantity: 3,
              price: { id: priceId },
              current_period_start: 1_764_547_200,
              current_period_end: 1_767_139_200,
            },
          ],
        },
      },
    },
  });
}

describe("the Stripe provider", () => {
  it("verifies the signature and normalizes a subscription into a plan, seats and a period", async () => {
    const payload = subscriptionPayload();

    const event = await provider().parseWebhook({ payload, signature: signed(payload) });

    expect(event).toEqual({
      id: "evt_1",
      type: "subscription.changed",
      providerType: "customer.subscription.updated",
      owner: { ownerType: "organization", ownerId: "org-1" },
      providerSubscriptionId: "sub_1",
      providerCustomerId: "cus_1",
      planId: "team",
      status: "active",
      seats: 3,
      currentPeriodStart: new Date(1_764_547_200_000).toISOString(),
      currentPeriodEnd: new Date(1_767_139_200_000).toISOString(),
      cancelAtPeriodEnd: false,
    });
  });

  it("rejects a payload whose signature does not match", async () => {
    const payload = subscriptionPayload();

    await expect(
      provider().parseWebhook({ payload, signature: "t=1,v1=deadbeef" }),
    ).rejects.toThrow(BillingProviderError);

    try {
      await provider().parseWebhook({ payload, signature: "t=1,v1=deadbeef" });
    } catch (error) {
      expect(error).toMatchObject({ code: "invalid-signature" });
    }
  });

  it("refuses a webhook when the deployment has no secret key", async () => {
    const unconfigured = createStripeProvider({
      secretKey: undefined,
      webhookSecret: WEBHOOK_SECRET,
      priceIds: PRICE_IDS,
      appOrigin: "https://app.example",
    });
    const payload = subscriptionPayload();
    let refusal: unknown = null;

    try {
      await unconfigured.parseWebhook({ payload, signature: signed(payload) });
    } catch (error) {
      refusal = error;
    }

    if (!(refusal instanceof BillingProviderError)) throw new Error("expected a refusal");
    expect(refusal.code).toBe("unconfigured");
    expect(refusal.message).toContain("STRIPE_SECRET_KEY");
  });

  it("ignores a subscription whose price is not in the catalog", async () => {
    const payload = subscriptionPayload("price_unknown");

    const event = await provider().parseWebhook({ payload, signature: signed(payload) });

    expect(event).toMatchObject({ type: "ignored", providerType: "customer.subscription.updated" });
  });

  it.each(["checkout.session.completed", "checkout.session.async_payment_succeeded"] as const)(
    "normalizes a %s checkout by reading its subscription",
    async (type) => {
      const retrieve = vi.fn<StripeClient["subscriptions"]["retrieve"]>(() =>
        Promise.resolve(subscriptionFacts()),
      );
      const session = {
        id: "cs_1",
        object: "checkout.session",
        mode: "subscription",
        subscription: "sub_1",
        metadata: { ownerType: "organization", ownerId: "checkout-org" },
      };
      const client: StripeClient = {
        ...unusedClient(),
        webhooks: { constructEvent: () => eventFacts("evt_checkout", type, session) },
        subscriptions: { retrieve },
      };

      const event = await provider(client).parseWebhook({
        payload: "{}",
        signature: "ignored",
      });

      expect(retrieve).toHaveBeenCalledWith("sub_1");
      expect(event).toMatchObject({
        id: "evt_checkout",
        type: "subscription.changed",
        providerType: type,
        owner: { ownerType: "organization", ownerId: "org-1" },
        providerSubscriptionId: "sub_1",
        providerCustomerId: "cus_1",
        planId: "pro",
        status: "active",
        seats: 1,
        cancelAtPeriodEnd: false,
      });
    },
  );

  it("normalizes a paid invoice with its owner and hosted copy", async () => {
    const payload = JSON.stringify({
      id: "evt_invoice",
      object: "event",
      type: "invoice.payment_succeeded",
      data: {
        object: {
          id: "in_1",
          object: "invoice",
          customer: "cus_1",
          currency: "usd",
          status: "paid",
          amount_paid: 15_000,
          amount_due: 15_000,
          period_start: 1_764_547_200,
          period_end: 1_767_139_200,
          hosted_invoice_url: "https://invoice.example/in_1",
          parent: {
            subscription_details: {
              subscription: "sub_1",
              metadata: { ownerType: "organization", ownerId: "org-1" },
            },
          },
        },
      },
    });

    const event = await provider().parseWebhook({ payload, signature: signed(payload) });

    expect(event).toMatchObject({
      type: "invoice.paid",
      owner: { ownerType: "organization", ownerId: "org-1" },
      providerSubscriptionId: "sub_1",
      providerCustomerId: "cus_1",
      invoice: {
        id: "in_1",
        amountCents: 15_000,
        currency: "usd",
        status: "paid",
        hostedUrl: "https://invoice.example/in_1",
      },
    });
  });

  it("opens an embedded checkout with the selected price and the seat count", async () => {
    const create = vi.fn<StripeClient["checkout"]["sessions"]["create"]>(() =>
      Promise.resolve({ url: null, client_secret: "cs_1_secret_1" }),
    );
    const client: StripeClient = {
      ...unusedClient(),
      checkout: { sessions: { create } },
    };

    const result = await provider(client).checkout({
      owner: { ownerType: "organization", ownerId: "org-1" },
      plan: planNamed("team"),
      seats: 3,
      customerId: "cus_1",
    });

    expect(result).toEqual({ clientSecret: "cs_1_secret_1" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "subscription",
        ui_mode: "embedded_page",
        redirect_on_completion: "if_required",
        customer: "cus_1",
        client_reference_id: "organization:org-1",
        line_items: [{ price: "price_team", quantity: 3 }],
        metadata: { ownerType: "organization", ownerId: "org-1" },
        subscription_data: { metadata: { ownerType: "organization", ownerId: "org-1" } },
        return_url: "https://app.example/dashboard/billing",
      }),
    );
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("success_url");
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("cancel_url");
  });

  it("refuses a checkout the provider opens without a client secret", async () => {
    const create = vi.fn<StripeClient["checkout"]["sessions"]["create"]>(() =>
      Promise.resolve({ url: null, client_secret: null }),
    );
    const client: StripeClient = {
      ...unusedClient(),
      checkout: { sessions: { create } },
    };

    await expect(
      provider(client).checkout({
        owner: { ownerType: "organization", ownerId: "org-1" },
        plan: planNamed("team"),
        seats: 3,
        customerId: null,
      }),
    ).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses checkout for a plan with no configured price id", async () => {
    const create = vi.fn<StripeClient["checkout"]["sessions"]["create"]>(() =>
      Promise.resolve({ url: "https://checkout.example/cs_1", client_secret: "cs_1_secret_1" }),
    );
    const unconfigured = createStripeProvider({
      secretKey: "sk_test_dummy",
      webhookSecret: WEBHOOK_SECRET,
      priceIds: {},
      appOrigin: "https://app.example",
      client: { ...unusedClient(), checkout: { sessions: { create } } },
    });

    await expect(
      unconfigured.checkout({
        owner: { ownerType: "organization", ownerId: "org-1" },
        plan: planNamed("team"),
        seats: 3,
        customerId: null,
      }),
    ).rejects.toMatchObject({ code: "unconfigured" });
    expect(create).not.toHaveBeenCalled();
  });

  it("opens the portal for the customer and returns to billing", async () => {
    const create = vi.fn<StripeClient["billingPortal"]["sessions"]["create"]>(() =>
      Promise.resolve({ url: "https://portal.example/bps_1" }),
    );
    const client: StripeClient = {
      ...unusedClient(),
      billingPortal: { sessions: { create } },
    };

    const result = await provider(client).portal({
      owner: { ownerType: "organization", ownerId: "org-1" },
      customerId: "cus_1",
    });

    expect(result).toEqual({ url: "https://portal.example/bps_1" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_1",
        return_url: "https://app.example/dashboard/billing",
      }),
    );
  });
});
