import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import Stripe from "stripe";

export const E2E_STRIPE_WEBHOOK_SECRET = "whsec_e2e_plan_change";

export const E2E_UNCONFIGURED_WEB_PORT = process.env.E2E_UNCONFIGURED_WEB_PORT ?? "3101";
export const E2E_UNCONFIGURED_WEB_URL = `http://127.0.0.1:${E2E_UNCONFIGURED_WEB_PORT}`;

export const E2E_PRICE_IDS = {
  pro: "price_e2e_pro",
  team: "price_e2e_team",
  enterprise: "price_e2e_enterprise",
} as const;

type SubscriptionEventInput = {
  id?: string;
  ownerType: "person" | "organization";
  ownerId: string;
  priceId: string;
  seats?: number;
  now?: Date;
};

export function subscriptionUpdatedEvent(input: SubscriptionEventInput): {
  payload: string;
  signature: string;
} {
  const now = input.now ?? new Date();
  const seconds = Math.floor(now.getTime() / 1_000);
  const periodStart = seconds;
  const periodEnd = seconds + 30 * 24 * 60 * 60;

  const payload = JSON.stringify({
    id: input.id ?? `evt_e2e_${randomUUID()}`,
    object: "event",
    type: "customer.subscription.updated",
    data: {
      object: {
        id: `sub_e2e_${randomUUID()}`,
        object: "subscription",
        customer: `cus_e2e_${randomUUID()}`,
        status: "active",
        cancel_at_period_end: false,
        metadata: { ownerType: input.ownerType, ownerId: input.ownerId },
        items: {
          object: "list",
          data: [
            {
              id: "si_e2e",
              object: "subscription_item",
              quantity: input.seats ?? 1,
              price: { id: input.priceId, object: "price" },
              current_period_start: periodStart,
              current_period_end: periodEnd,
            },
          ],
        },
      },
    },
  });

  const signature = new Stripe("sk_test_e2e_webhook_only").webhooks.generateTestHeaderString({
    payload,
    secret: E2E_STRIPE_WEBHOOK_SECRET,
  });

  return { payload, signature };
}

export async function deliverWebhook(
  page: Page,
  event: { payload: string; signature: string },
): Promise<void> {
  const response = await page.request.post("/api/billing/webhook", {
    data: event.payload,
    headers: { "content-type": "application/json", "stripe-signature": event.signature },
  });

  if (!response.ok()) {
    throw new Error(`The webhook answered ${response.status()}: ${await response.text()}`);
  }
}
