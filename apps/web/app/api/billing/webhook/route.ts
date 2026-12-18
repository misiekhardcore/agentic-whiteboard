import { applyBillingEvent } from "@v2/capabilities";

import { billingLedger } from "@/src/server/billing/ledger";
import { BillingProviderError } from "@/src/server/billing/provider";
import { billingProvider } from "@/src/server/billing/provider-instance";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  let event;

  try {
    event = await billingProvider().parseWebhook({ payload, signature });
  } catch (error) {
    if (error instanceof BillingProviderError && error.code === "invalid-signature") {
      console.error("[billing] rejected a webhook with an invalid signature");
      return Response.json({ error: "Invalid signature" }, { status: 400 });
    }

    console.error(
      "[billing] webhook could not be verified:",
      error instanceof Error ? error.message : error,
    );
    return Response.json({ error: "Billing is unavailable" }, { status: 503 });
  }

  try {
    const result = await applyBillingEvent(billingLedger(), event);

    if (result.reason === "unknown-owner") {
      console.error(`[billing] event ${event.id} names no billing owner`);
    }

    return Response.json({ received: true, applied: result.applied, reason: result.reason });
  } catch (error) {
    console.error(
      "[billing] webhook could not be applied:",
      error instanceof Error ? error.message : error,
    );
    return Response.json({ error: "Webhook failed" }, { status: 500 });
  }
}
