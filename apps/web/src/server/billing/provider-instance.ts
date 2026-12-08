import { appOrigin } from "../identity/auth";

import { createStripeProvider, priceIdsFromEnvironment } from "./provider";
import type { BillingProvider } from "./provider";

let cached: BillingProvider | null = null;

export function billingProvider(): BillingProvider {
  if (cached !== null) return cached;

  cached = createStripeProvider({
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    priceIds: priceIdsFromEnvironment(),
    appOrigin: appOrigin(),
  });
  return cached;
}
