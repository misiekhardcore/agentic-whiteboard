import { type Environment, envValue } from "@v2/config/env/read";

export const STRIPE_WEBHOOK_EVENTS = [
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
] as const;

export function stripeListenArgs(webOrigin: string): string[] {
  return [
    "listen",
    "--forward-to",
    `${webOrigin.replace(/\/+$/, "")}/api/billing/webhook`,
    "--events",
    STRIPE_WEBHOOK_EVENTS.join(","),
  ];
}

export function signingSecretFromListenOutput(text: string): string | null {
  const match = /webhook signing secret is (whsec_[A-Za-z0-9]+)/.exec(text);
  return match?.[1] ?? null;
}

export function webhookConfigurationWarning(env: Environment): string | null {
  const secretKey = envValue(env, "STRIPE_SECRET_KEY");
  const webhookSecret = envValue(env, "STRIPE_WEBHOOK_SECRET");

  if (secretKey !== undefined && webhookSecret === undefined) {
    return (
      "[billing] STRIPE_WEBHOOK_SECRET is not set, so paid plans stay pending until Stripe can " +
      "deliver events. Run `pnpm stripe:listen` to start the listener and write the signing secret."
    );
  }

  if (webhookSecret !== undefined && secretKey === undefined) {
    return (
      "[billing] STRIPE_WEBHOOK_SECRET is set but STRIPE_SECRET_KEY is missing, so webhook " +
      "deliveries are refused. Set STRIPE_SECRET_KEY."
    );
  }

  return null;
}
