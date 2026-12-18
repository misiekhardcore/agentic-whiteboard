import { describe, expect, it } from "vitest";

import {
  STRIPE_WEBHOOK_EVENTS,
  stripeListenArgs,
  webhookConfigurationWarning,
} from "./webhook-listener";

describe("webhookConfigurationWarning", () => {
  it("warns when checkout is configured but the webhook signing secret is missing", () => {
    const warning = webhookConfigurationWarning({ STRIPE_SECRET_KEY: "sk_test_123" });

    expect(warning).toContain("STRIPE_WEBHOOK_SECRET");
    expect(warning).toContain("pnpm stripe:listen");
  });

  it("warns when webhooks are configured without the Stripe secret key", () => {
    const warning = webhookConfigurationWarning({ STRIPE_WEBHOOK_SECRET: "whsec_123" });

    expect(warning).toContain("STRIPE_SECRET_KEY");
  });

  it("stays silent when billing is off or fully configured", () => {
    expect(webhookConfigurationWarning({})).toBeNull();
    expect(
      webhookConfigurationWarning({
        STRIPE_SECRET_KEY: "sk_test_123",
        STRIPE_WEBHOOK_SECRET: "whsec_123",
      }),
    ).toBeNull();
  });
});

describe("stripeListenArgs", () => {
  it("forwards the subscription and invoice events to the local webhook route", () => {
    const args = stripeListenArgs("http://localhost:3000");

    expect(args).toContain("listen");
    expect(args).toContain("--forward-to");
    expect(args[args.indexOf("--forward-to") + 1]).toBe(
      "http://localhost:3000/api/billing/webhook",
    );
    expect(args[args.indexOf("--events") + 1]).toBe(STRIPE_WEBHOOK_EVENTS.join(","));
    expect(STRIPE_WEBHOOK_EVENTS).toEqual([
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_succeeded",
      "invoice.payment_failed",
    ]);
  });
});
