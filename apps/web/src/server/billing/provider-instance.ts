import { appOrigin } from "../identity/auth";

import { createStripeProvider, priceIdsFromEnvironment } from "./provider";
import type { BillingProvider } from "./provider";

let cached: BillingProvider | null = null;

/**
 * The deployment's provider. It is built on first use, so a build or a page
 * without billing configured still boots; a checkout that needs it answers
 * that billing is unavailable instead.
 */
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
