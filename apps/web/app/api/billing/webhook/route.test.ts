import { createHmac } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { POST } from "./route";

import { createStripeProvider } from "@/src/server/billing/provider";
import type { BillingProvider } from "@/src/server/billing/provider";

const WEBHOOK_SECRET = "whsec_route_test";
const PRICE_IDS = { pro: "price_pro", team: "price_team", enterprise: "price_enterprise" };

const state = await vi.hoisted(async () => {
  const { createStripeProvider } = await import("@/src/server/billing/provider");

  return {
    provider: createStripeProvider({
      secretKey: undefined,
      webhookSecret: "whsec_route_test",
      priceIds: { pro: "price_pro", team: "price_team", enterprise: "price_enterprise" },
      appOrigin: "https://app.example",
    }),
    ledgerCalls: 0,
  };
});

vi.mock("@/src/server/billing/provider-instance", () => ({
  billingProvider: () => state.provider,
}));

vi.mock("@/src/server/billing/ledger", () => ({
  billingLedger: () => {
    state.ledgerCalls += 1;
    return { resolveOwner: () => Promise.resolve(null) };
  },
}));

function provider(secretKey: string | undefined): BillingProvider {
  return createStripeProvider({
    secretKey,
    webhookSecret: WEBHOOK_SECRET,
    priceIds: PRICE_IDS,
    appOrigin: "https://app.example",
  });
}

function signed(payload: string): string {
  const timestamp = Math.floor(Date.now() / 1_000);
  const signature = createHmac("sha256", WEBHOOK_SECRET)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

function delivery(signature: string): Request {
  return new Request("http://localhost/api/billing/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: JSON.stringify({ id: "evt_1", type: "customer.subscription.updated" }),
  });
}

describe("the billing webhook route", () => {
  it("answers 503 when the deployment has no Stripe key, so the provider retries", async () => {
    state.provider = provider(undefined);
    state.ledgerCalls = 0;
    const payload = JSON.stringify({ id: "evt_1", object: "event" });

    const response = await POST(delivery(signed(payload)));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Billing is unavailable" });
    expect(state.ledgerCalls).toBe(0);
  });

  it("answers 400 for a signature that does not match and writes nothing", async () => {
    state.provider = provider("sk_test_dummy");
    state.ledgerCalls = 0;

    const response = await POST(delivery("t=1,v1=deadbeef"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid signature" });
    expect(state.ledgerCalls).toBe(0);
  });

  it("applies a verified webhook", async () => {
    state.provider = provider("sk_test_dummy");
    state.ledgerCalls = 0;
    const payload = JSON.stringify({
      id: "evt_1",
      type: "customer.subscription.updated",
      data: { object: {} },
    });

    const response = await POST(
      new Request("http://localhost/api/billing/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": signed(payload) },
        body: payload,
      }),
    );

    expect(response.status).toBe(200);
    expect(state.ledgerCalls).toBe(1);
  });
});
