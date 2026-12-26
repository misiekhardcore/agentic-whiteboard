import { CHANGE_KEYS } from "@v2/contracts";
import type { ChangeBatch } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { applyBillingEvent } from "./apply-event";
import type { BillingEvent, BillingLedger } from "./events";
import type { BillingOwner, Invoice } from "./types";

const owner: BillingOwner = { ownerType: "organization", ownerId: "org-1" };

const START = "2026-11-01T00:00:00.000Z";
const END = "2026-12-01T00:00:00.000Z";

function fakeLedger(overrides: Partial<BillingLedger> = {}) {
  const calls = {
    subscriptions: [] as unknown[],
    ended: [] as unknown[],
    entitlements: [] as unknown[],
    invoices: [] as unknown[],
    failures: [] as unknown[],
    cleared: [] as unknown[],
    released: [] as string[],
  };
  const claimed = new Set<string>();

  const ledger: BillingLedger = {
    claimEvent: ({ id }) => {
      if (claimed.has(id)) return Promise.resolve(false);
      claimed.add(id);
      return Promise.resolve(true);
    },
    releaseEvent: ({ id }) => {
      claimed.delete(id);
      calls.released.push(id);
      return Promise.resolve();
    },
    resolveOwner: () => Promise.resolve(owner),
    saveSubscription: (input) => {
      calls.subscriptions.push(input);
      return Promise.resolve();
    },
    endSubscription: (input) => {
      calls.ended.push(input);
      return Promise.resolve();
    },
    grantEntitlement: (input) => {
      calls.entitlements.push(input);
      return Promise.resolve();
    },
    recordInvoice: (input) => {
      calls.invoices.push(input);
      return Promise.resolve();
    },
    recordPaymentFailure: (input) => {
      calls.failures.push(input);
      return Promise.resolve();
    },
    clearPaymentFailure: (input) => {
      calls.cleared.push(input);
      return Promise.resolve();
    },
    ...overrides,
  };

  return { ledger, calls };
}

function subscriptionEvent(overrides: Partial<BillingEvent> = {}): BillingEvent {
  return {
    id: "evt_1",
    type: "subscription.changed",
    providerType: "customer.subscription.updated",
    owner,
    providerSubscriptionId: "sub_1",
    providerCustomerId: "cus_1",
    planId: "team",
    status: "active",
    seats: 3,
    currentPeriodStart: START,
    currentPeriodEnd: END,
    cancelAtPeriodEnd: false,
    ...overrides,
  } as BillingEvent;
}

describe("applying a provider event", () => {
  it("mirrors the subscription and grants its plan and seats", async () => {
    const { ledger, calls } = fakeLedger();

    const result = await applyBillingEvent(ledger, subscriptionEvent());

    expect(result).toEqual({ applied: true, reason: "applied" });
    expect(calls.subscriptions).toHaveLength(1);
    expect(calls.entitlements).toHaveLength(1);
    expect(calls.entitlements[0]).toMatchObject({
      owner,
      planId: "team",
      seats: 3,
      periodEnd: END,
    });
  });

  it("publishes the person's credits change when a subscription grants the plan", async () => {
    const { ledger } = fakeLedger();
    const published: ChangeBatch[][] = [];

    await applyBillingEvent(
      ledger,
      subscriptionEvent({ owner: { ownerType: "person", ownerId: "user-1" } }),
      (batches) => {
        published.push([...batches]);
      },
    );

    expect(published).toEqual([[{ topic: "app:user:user-1", keys: [CHANGE_KEYS.credits] }]]);
  });

  it("publishes the organization's credits change when a subscription grants the plan", async () => {
    const { ledger } = fakeLedger();
    const published: ChangeBatch[][] = [];

    await applyBillingEvent(ledger, subscriptionEvent(), (batches) => {
      published.push([...batches]);
    });

    expect(published).toEqual([[{ topic: "app:org:org-1", keys: [CHANGE_KEYS.credits] }]]);
  });

  it("publishes nothing when an event does not grant the plan", async () => {
    const { ledger } = fakeLedger();
    const published: ChangeBatch[][] = [];
    const publish = (batches: readonly ChangeBatch[]) => {
      published.push([...batches]);
    };

    await applyBillingEvent(
      ledger,
      subscriptionEvent({ id: "evt_incomplete", status: "incomplete" }),
      publish,
    );
    await applyBillingEvent(
      ledger,
      {
        id: "evt_end",
        type: "subscription.ended",
        providerType: "customer.subscription.deleted",
        owner,
        providerSubscriptionId: "sub_1",
        providerCustomerId: "cus_1",
        endedAt: "2026-12-01T00:00:00.000Z",
      },
      publish,
    );

    expect(published).toEqual([]);
  });

  it("applies a replayed event once: one period and one credit grant", async () => {
    const { ledger, calls } = fakeLedger();
    const event = subscriptionEvent();

    const first = await applyBillingEvent(ledger, event);
    const replay = await applyBillingEvent(ledger, event);

    expect(first).toEqual({ applied: true, reason: "applied" });
    expect(replay).toEqual({ applied: false, reason: "duplicate" });
    expect(calls.entitlements).toHaveLength(1);
    expect(calls.subscriptions).toHaveLength(1);
  });

  it("publishes once when a replayed event is duplicated", async () => {
    const { ledger } = fakeLedger();
    const published: ChangeBatch[][] = [];
    const publish = (batches: readonly ChangeBatch[]) => {
      published.push([...batches]);
    };
    const event = subscriptionEvent({ id: "evt_replay_publish" });

    await applyBillingEvent(ledger, event, publish);
    await applyBillingEvent(ledger, event, publish);

    expect(published).toHaveLength(1);
  });

  it("releases the claim when a write fails, so the provider retry applies the event", async () => {
    let fail = true;
    const { ledger, calls } = fakeLedger({
      saveSubscription: (input) => {
        if (fail) {
          fail = false;
          return Promise.reject(new Error("database unavailable"));
        }
        calls.subscriptions.push(input);
        return Promise.resolve();
      },
    });
    const event = subscriptionEvent({ id: "evt_retry" });

    await expect(applyBillingEvent(ledger, event)).rejects.toThrow("database unavailable");
    const retry = await applyBillingEvent(ledger, event);

    expect(calls.released).toEqual(["evt_retry"]);
    expect(retry).toEqual({ applied: true, reason: "applied" });
    expect(calls.entitlements).toHaveLength(1);
  });

  it("keeps the paid period when a cancellation is scheduled for its end", async () => {
    const { ledger, calls } = fakeLedger();

    await applyBillingEvent(
      ledger,
      subscriptionEvent({
        id: "evt_cancel",
        providerType: "customer.subscription.updated",
        status: "canceled",
        cancelAtPeriodEnd: true,
      }),
    );

    expect(calls.subscriptions[0]).toMatchObject({
      subscription: { status: "canceled", cancelAtPeriodEnd: true },
    });
    expect(calls.entitlements[0]).toMatchObject({ planId: "team", periodEnd: END });
  });

  it("ends the subscription without deleting the period already paid for", async () => {
    const { ledger, calls } = fakeLedger();

    const result = await applyBillingEvent(ledger, {
      id: "evt_end",
      type: "subscription.ended",
      providerType: "customer.subscription.deleted",
      owner,
      providerSubscriptionId: "sub_1",
      providerCustomerId: "cus_1",
      endedAt: "2026-12-01T00:00:00.000Z",
    });

    expect(result).toEqual({ applied: true, reason: "applied" });
    expect(calls.ended).toHaveLength(1);
    expect(calls.entitlements).toHaveLength(0);
  });

  it("records a paid invoice and clears the failed-payment banner", async () => {
    const { ledger, calls } = fakeLedger();
    const invoice: Invoice = {
      id: "in_1",
      periodStart: START,
      periodEnd: "2026-12-01T00:00:00.000Z",
      amountCents: 15000,
      currency: "usd",
      status: "paid",
      hostedUrl: "https://invoice.example/in_1",
    };

    const result = await applyBillingEvent(ledger, {
      id: "evt_paid",
      type: "invoice.paid",
      providerType: "invoice.payment_succeeded",
      owner,
      providerSubscriptionId: "sub_1",
      providerCustomerId: "cus_1",
      invoice,
    });

    expect(result).toEqual({ applied: true, reason: "applied" });
    expect(calls.invoices[0]).toMatchObject({ owner, invoice });
    expect(calls.cleared).toEqual([owner]);
  });

  it("records a failed payment with its amount and date, keeping the allowance", async () => {
    const { ledger, calls } = fakeLedger();
    const failedAt = "2026-11-30T00:00:00.000Z";

    const result = await applyBillingEvent(ledger, {
      id: "evt_failed",
      type: "invoice.failed",
      providerType: "invoice.payment_failed",
      owner,
      providerSubscriptionId: "sub_1",
      providerCustomerId: "cus_1",
      amountCents: 15000,
      currency: "usd",
      failedAt,
    });

    expect(result).toEqual({ applied: true, reason: "applied" });
    expect(calls.failures[0]).toMatchObject({
      owner,
      paymentFailure: { amountCents: 15000, currency: "usd", failedAt },
    });
    expect(calls.entitlements).toHaveLength(0);
  });

  it("does not claim an event whose owner cannot be resolved, so a corrected delivery can still apply", async () => {
    const { ledger, calls } = fakeLedger({ resolveOwner: () => Promise.resolve(null) });

    const result = await applyBillingEvent(
      ledger,
      subscriptionEvent({ owner: null, providerSubscriptionId: "sub_unknown" }),
    );

    expect(result).toEqual({ applied: false, reason: "unknown-owner" });
    expect(calls.entitlements).toHaveLength(0);
    expect(calls.subscriptions).toHaveLength(0);
  });

  it("ignores an event it does not model without writing anything", async () => {
    const { ledger, calls } = fakeLedger();

    const result = await applyBillingEvent(ledger, {
      id: "evt_other",
      type: "ignored",
      providerType: "customer.created",
    });

    expect(result).toEqual({ applied: false, reason: "ignored" });
    expect(calls.subscriptions).toHaveLength(0);
    expect(calls.entitlements).toHaveLength(0);
  });
});
