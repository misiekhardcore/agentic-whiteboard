import { envValue } from "@v2/config/env/read";

import { appOrigin } from "../identity/auth";

import { createStripeProvider, priceIdsFromEnvironment } from "./provider";
import type { BillingProvider } from "./provider";

let cached: BillingProvider | null = null;

export function billingProvider(): BillingProvider {
  if (cached !== null) return cached;

  cached = createStripeProvider({
    secretKey: envValue(process.env, "STRIPE_SECRET_KEY"),
    webhookSecret: envValue(process.env, "STRIPE_WEBHOOK_SECRET"),
    priceIds: priceIdsFromEnvironment(),
    appOrigin: appOrigin(),
  });
  return cached;
}
