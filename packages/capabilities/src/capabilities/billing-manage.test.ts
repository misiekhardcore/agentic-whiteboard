import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { BillingAccount, BillingGateway, BillingRecords } from "../billing/types";
import type { CapabilityContext } from "../context";
import { billingCheckout, billingPortal, invoke } from "../index";
import { unusedBilling, unusedOrganizations, unusedThreads, unusedWorkspaces } from "../testing";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const person: Actor = { type: "user", userId: "user-1", accountId: "user-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "org-1",
  requestedByUserId: "user-1",
};

const personal: BillingAccount = {
  owner: { ownerType: "person", ownerId: "user-1" },
  name: "Ada",
  personal: true,
  role: null,
  activeMembers: 1,
  memberId: "member-1",
};

const organization = (role: "owner" | "admin" | "member"): BillingAccount => ({
  owner: { ownerType: "organization", ownerId: "org-1" },
  name: "Demo account",
  personal: false,
  role,
  activeMembers: 3,
  memberId: "member-1",
});

function records(overrides: Partial<BillingRecords> = {}): BillingRecords {
  return {
    entitlement: null,
    credits: { used: 0, reserved: 0 },
    subscription: null,
    paymentFailure: null,
    invoices: [],
    ...overrides,
  };
}

function context(actor: Actor, billing: BillingGateway): CapabilityContext {
  return {
    actor,
    workspaces: unusedWorkspaces,
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing,
    threads: unusedThreads,
  };
}

const ownerActor: Actor = { ...person, accountId: "org-1" };

describe("billing.checkout", () => {
  it("opens checkout with the selected price and the account's seat count", async () => {
    const checkout = vi.fn<BillingGateway["checkout"]>(() =>
      Promise.resolve({ url: "https://checkout.example/session" }),
    );
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("owner")),
      records: () => Promise.resolve(records()),
      checkout,
    };

    const result = await invoke(billingCheckout, context(ownerActor, billing), {
      planId: "team",
    });

    expect(result).toEqual({ ok: true, url: "https://checkout.example/session" });
    expect(checkout).toHaveBeenCalledTimes(1);
    expect(checkout.mock.calls[0]?.[0]).toMatchObject({
      owner: { ownerType: "organization", ownerId: "org-1" },
      seats: 3,
      customerId: null,
    });
    expect(checkout.mock.calls[0]?.[0].plan).toMatchObject({ id: "team", priceMonthlyCents: 5000 });
  });

  it("lets a personal account buy its own plan with one seat", async () => {
    const checkout = vi.fn(() => Promise.resolve({ url: "https://checkout.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(personal),
      records: () => Promise.resolve(records()),
      checkout,
    };

    const result = await invoke(billingCheckout, context(person, billing), { planId: "pro" });

    expect(result).toMatchObject({ ok: true });
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ seats: 1 }));
  });

  it("refuses a seat quantity below the number of active members and names the number", async () => {
    const checkout = vi.fn(() => Promise.resolve({ url: "https://checkout.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("owner")),
      records: () => Promise.resolve(records()),
      checkout,
    };

    const result = await invoke(billingCheckout, context(ownerActor, billing), {
      planId: "team",
      seats: 2,
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the checkout to be refused");
    expect(result.error).toContain("3");
    expect(checkout).not.toHaveBeenCalled();
  });

  it("refuses a member, and no checkout is opened", async () => {
    const checkout = vi.fn(() => Promise.resolve({ url: "https://checkout.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("member")),
      records: () => Promise.resolve(records()),
      checkout,
    };

    const result = await invoke(billingCheckout, context(ownerActor, billing), { planId: "team" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(checkout).not.toHaveBeenCalled();
  });

  it("refuses a plan that belongs to another audience", async () => {
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(personal),
      records: () => Promise.resolve(records()),
    };

    const result = await invoke(billingCheckout, context(person, billing), { planId: "team" });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    if (result.ok) throw new Error("expected the checkout to be refused");
    expect(result.fieldErrors?.planId).toBeTypeOf("string");
  });

  it("refuses the free plan, which cannot be bought", async () => {
    const result = await invoke(
      billingCheckout,
      context(person, { ...unusedBilling, account: () => Promise.resolve(personal) }),
      { planId: "free" },
    );

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("sends an existing subscriber to Manage instead of opening a second subscription", async () => {
    const checkout = vi.fn(() => Promise.resolve({ url: "https://checkout.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("owner")),
      records: () =>
        Promise.resolve(
          records({
            subscription: {
              provider: "stripe",
              providerCustomerId: "cus_1",
              providerSubscriptionId: "sub_1",
              planId: "team",
              status: "active",
              seats: 3,
              currentPeriodStart: inDays(-10),
              currentPeriodEnd: inDays(20),
              cancelAtPeriodEnd: false,
            },
          }),
        ),
      checkout,
    };

    const result = await invoke(billingCheckout, context(ownerActor, billing), {
      planId: "enterprise",
    });

    expect(result).toMatchObject({ ok: false, code: "conflict" });
    expect(checkout).not.toHaveBeenCalled();
  });

  it("answers the agent with its answer instead of opening checkout", async () => {
    const result = await invoke(billingCheckout, context(agent, unusedBilling), { planId: "pro" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toContain("Settings → Billing");
  });
});

describe("billing.portal", () => {
  const subscribed = records({
    subscription: {
      provider: "stripe",
      providerCustomerId: "cus_1",
      providerSubscriptionId: "sub_1",
      planId: "team",
      status: "active",
      seats: 3,
      currentPeriodStart: inDays(-10),
      currentPeriodEnd: inDays(20),
      cancelAtPeriodEnd: false,
    },
  });

  it("opens the provider's portal for an owner and returns its address", async () => {
    const portal = vi.fn(() => Promise.resolve({ url: "https://portal.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("admin")),
      records: () => Promise.resolve(subscribed),
      portal,
    };

    const result = await invoke(billingPortal, context(ownerActor, billing), {});

    expect(result).toEqual({ ok: true, url: "https://portal.example/session" });
    expect(portal).toHaveBeenCalledWith({
      owner: { ownerType: "organization", ownerId: "org-1" },
      customerId: "cus_1",
    });
  });

  it("refuses a member, and no portal is opened", async () => {
    const portal = vi.fn(() => Promise.resolve({ url: "https://portal.example/session" }));
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(organization("member")),
      records: () => Promise.resolve(subscribed),
      portal,
    };

    const result = await invoke(billingPortal, context(ownerActor, billing), {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(portal).not.toHaveBeenCalled();
  });

  it("refuses an account that has no provider customer yet", async () => {
    const billing = {
      ...unusedBilling,
      account: () => Promise.resolve(personal),
      records: () => Promise.resolve(records()),
    };

    const result = await invoke(billingPortal, context(person, billing), {});

    expect(result).toMatchObject({ ok: false, code: "conflict" });
  });
});
