import { describe, expect, it } from "vitest";

import {
  STRIPE_WEBHOOK_EVENTS,
  signingSecretFromListenOutput,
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
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_succeeded",
      "invoice.payment_failed",
    ]);
  });
});

describe("signingSecretFromListenOutput", () => {
  it("reads the signing secret from the listener banner", () => {
    const output =
      "\u001b[K> Ready! Your webhook signing secret is whsec_8cb770f4cf823e0cbe46f70e9296a6a6 (^C to quit)";

    expect(signingSecretFromListenOutput(output)).toBe("whsec_8cb770f4cf823e0cbe46f70e9296a6a6");
  });

  it("answers null while the banner has not arrived yet", () => {
    expect(signingSecretFromListenOutput("Getting ready...")).toBeNull();
  });
});
