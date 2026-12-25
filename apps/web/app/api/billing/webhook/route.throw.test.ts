import { describe, expect, it, vi } from "vitest";

vi.mock("@v2/capabilities", () => ({
  applyBillingEvent: () => Promise.reject(new Error("boom")),
}));

vi.mock("@/src/server/billing/provider-instance", () => ({
  billingProvider: () => ({
    parseWebhook: () => Promise.resolve({ id: "evt", type: "ignored", providerType: "x" }),
  }),
}));

vi.mock("@/src/server/billing/ledger", () => ({
  billingLedger: () => ({}),
}));

import { POST } from "./route";

describe("billing webhook failure", () => {
  it("answers 500 when applying throws", async () => {
    const payload = JSON.stringify({ id: "evt", type: "customer.subscription.updated" });
    const sig = "t=1,v1=deadbeef";
    const res = await POST(
      new Request("http://localhost/api/billing/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": sig },
        body: payload,
      }),
    );
    expect(res.status).toBe(500);
  });
});
