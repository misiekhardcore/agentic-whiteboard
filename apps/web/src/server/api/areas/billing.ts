import { applyBillingEvent } from "@v2/capabilities";
import { createApp } from "@v2/http/app";

import { billingLedger } from "@/src/server/billing/ledger";
import { BillingProviderError } from "@/src/server/billing/provider";
import { billingProvider } from "@/src/server/billing/provider-instance";
import { changesPublisher } from "@/src/server/realtime/publisher";

const NO_STORE = { "cache-control": "no-store" } as const;

export function billingApp() {
  return createApp().post("/webhook", async (c) => {
    const request = c.req.raw;
    const payload = await request.text();
    const signature = request.headers.get("stripe-signature") ?? "";

    let event;
    try {
      event = await billingProvider().parseWebhook({ payload, signature });
    } catch (error) {
      if (error instanceof BillingProviderError && error.code === "invalid-signature") {
        console.error("[billing] rejected a webhook with an invalid signature");
        return c.json({ error: "Invalid signature" }, 400, NO_STORE);
      }

      console.error(
        "[billing] webhook could not be verified:",
        error instanceof Error ? error.message : error,
      );
      return c.json({ error: "Billing is unavailable" }, 503, NO_STORE);
    }

    try {
      const result = await applyBillingEvent(billingLedger(), event, (batches) => {
        changesPublisher()(batches);
      });

      if (result.reason === "unknown-owner") {
        console.error(`[billing] event ${event.id} names no billing owner`);
      }

      return c.json(
        { received: true, applied: result.applied, reason: result.reason },
        200,
        NO_STORE,
      );
    } catch (error) {
      console.error(
        "[billing] webhook could not be applied:",
        error instanceof Error ? error.message : error,
      );
      return c.json({ error: "Webhook failed" }, 500, NO_STORE);
    }
  });
}
