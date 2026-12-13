import { expect, test } from "@playwright/test";

import {
  E2E_PRICE_IDS,
  E2E_UNCONFIGURED_WEB_URL,
  subscriptionUpdatedEvent,
} from "./billing-webhook";
import { queryDb } from "./support";

test.skip(
  process.env.E2E_SKIP_WEB_SERVER === "1",
  "the unconfigured deployment is started by the web server",
);

test("a deployment without a Stripe key refuses a delivery so the provider retries", async ({
  request,
}) => {
  const event = subscriptionUpdatedEvent({
    ownerType: "person",
    ownerId: "person-without-a-key",
    priceId: E2E_PRICE_IDS.pro,
  });

  const response = await request.post(`${E2E_UNCONFIGURED_WEB_URL}/api/billing/webhook`, {
    data: event.payload,
    headers: { "content-type": "application/json", "stripe-signature": event.signature },
  });

  expect(response.status()).toBe(503);
  expect(await response.json()).toEqual({ error: "Billing is unavailable" });
});

test("a delivery whose signature does not match is refused and writes nothing", async ({
  request,
  baseURL,
}) => {
  const id = `evt_e2e_rejected_${Date.now()}`;
  const event = subscriptionUpdatedEvent({
    id,
    ownerType: "person",
    ownerId: "person-with-a-bad-signature",
    priceId: E2E_PRICE_IDS.pro,
  });

  const response = await request.post(`${baseURL}/api/billing/webhook`, {
    data: event.payload,
    headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
  });

  expect(response.status()).toBe(400);
  expect(await queryDb(`select event_id from billing_event where event_id = $1`, [id])).toEqual([]);
});
