import type { Actor } from "@v2/contracts";
import { describe, expect, it, vi } from "vitest";

import { absentPorts } from "../absent-ports";
import type { BillingContext, BillingGateway, BillingRecords } from "../billing/types";
import type { CapabilityContext } from "../context";
import { billingRead, invoke } from "../index";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "user-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-1",
};

const personalBilling: BillingContext = {
  organization: { id: "user-1", name: "Ada", personal: true },
  owner: { ownerType: "person", ownerId: "user-1" },
  role: null,
  activeMembers: 1,
  memberId: "member-1",
};

const memberBilling: BillingContext = {
  organization: { id: "org-1", name: "Demo organization", personal: false },
  owner: { ownerType: "organization", ownerId: "org-1" },
  role: "member",
  activeMembers: 3,
  memberId: "member-1",
};

function emptyRecords(): BillingRecords {
  return {
    entitlement: null,
    credits: { used: 0, reserved: 0 },
    subscription: null,
    paymentFailure: null,
    invoices: [],
  };
}

function gateway(overrides: Partial<BillingGateway> = {}): BillingGateway {
  return {
    context: () => Promise.resolve(personalBilling),
    records: () => Promise.resolve(emptyRecords()),
    checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
    portal: () => Promise.reject(new Error("billing_portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run_settle was not expected")),
    ...overrides,
  };
}

function context(actor: Actor, billing: BillingGateway): CapabilityContext {
  return {
    actor,
    workspaces: { ...absentPorts.workspaces, countActive: () => Promise.resolve(0) },
    billing,
  };
}

describe("billing_read", () => {
  it("puts a brand-new personal organization on the free plan with the catalog credits", async () => {
    const result = await invoke(billingRead, context(person, gateway()), {});

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view).toMatchObject({
      organization: {
        id: "user-1",
        name: "Ada",
        ownerType: "person",
        ownerId: "user-1",
        personal: true,
      },
      canManage: true,
      plan: { id: "free", creditsPerMonth: 60 },
      seats: 1,
      credits: { limit: 60, used: 0, reserved: 0, remaining: 60, grant: 2 },
    });
    expect(result.view.upgrade).toEqual({ planId: "pro", name: "Pro" });
    expect(result.view.plans.map((card) => card.plan.id)).toEqual(["free", "pro"]);
    expect(result.view.plans.find((card) => card.plan.id === "pro")?.difference).toEqual({
      creditsPerMonth: 1440,
      priceMonthlyCents: 2000,
    });
  });

  it("shows a paid organization plan, its seats and its period end", async () => {
    const periodEnd = inDays(12);
    const record = gateway({
      context: () => Promise.resolve({ ...memberBilling, role: "owner" }),
      records: () =>
        Promise.resolve({
          credits: { used: 210, reserved: 0 },
          entitlement: {
            planId: "team",
            seats: 4,
            periodStart: inDays(-18),
            periodEnd,
          },
          subscription: {
            provider: "stripe",
            providerCustomerId: "cus_1",
            providerSubscriptionId: "sub_1",
            planId: "team",
            status: "active",
            seats: 4,
            currentPeriodStart: inDays(-18),
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
          },
          paymentFailure: null,
          invoices: [],
        }),
    });

    const result = await invoke(
      billingRead,
      context({ ...person, organizationId: "org-1" }, record),
      {},
    );

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view).toMatchObject({
      canManage: true,
      plan: { id: "team" },
      seats: 4,
      periodEnd,
      credits: { limit: 1500, used: 210, reserved: 0, remaining: 1290, grant: 2 },
      subscription: { status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: periodEnd },
    });
    expect(result.view.plans.map((card) => card.plan.id)).toEqual(["free", "team", "enterprise"]);
  });

  it("keeps the plan usable until the period end after a cancellation", async () => {
    const periodEnd = inDays(9);
    const record = gateway({
      context: () => Promise.resolve({ ...memberBilling, role: "admin" }),
      records: () =>
        Promise.resolve({
          ...emptyRecords(),
          credits: { used: 100, reserved: 0 },
          entitlement: {
            planId: "enterprise",
            seats: 3,
            periodStart: inDays(-21),
            periodEnd,
          },
          subscription: {
            provider: "stripe",
            providerCustomerId: "cus_1",
            providerSubscriptionId: "sub_1",
            planId: "enterprise",
            status: "canceled",
            seats: 3,
            currentPeriodStart: inDays(-21),
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: true,
          },
        }),
    });

    const result = await invoke(
      billingRead,
      context({ ...person, organizationId: "org-1" }, record),
      {},
    );

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view.plan.id).toBe("enterprise");
    expect(result.view.periodEnd).toBe(periodEnd);
  });

  it("drops back to the free plan once the paid period has ended", async () => {
    const record = gateway({
      records: () =>
        Promise.resolve({
          ...emptyRecords(),
          credits: { used: 0, reserved: 0 },
          entitlement: {
            planId: "pro",
            seats: 1,
            periodStart: inDays(-40),
            periodEnd: inDays(-1),
          },
        }),
    });

    const result = await invoke(billingRead, context(person, record), {});

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view.plan.id).toBe("free");
    expect(result.view.credits).toEqual({
      limit: 60,
      used: 0,
      reserved: 0,
      remaining: 60,
      grant: 2,
    });
  });

  it("shows a failed payment with its amount and date", async () => {
    const failedAt = inDays(-2);
    const record = gateway({
      context: () => Promise.resolve(memberBilling),
      records: () =>
        Promise.resolve({
          ...emptyRecords(),
          paymentFailure: { amountCents: 15000, currency: "usd", failedAt },
        }),
    });

    const result = await invoke(
      billingRead,
      context({ ...person, organizationId: "org-1" }, record),
      {},
    );

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view.paymentFailure).toEqual({ amountCents: 15000, currency: "usd", failedAt });
  });

  it("is read-only for a member: the view refuses changes but still shows the plan", async () => {
    const result = await invoke(
      billingRead,
      context(
        { ...person, organizationId: "org-1" },
        gateway({ context: () => Promise.resolve(memberBilling) }),
      ),
      {},
    );

    if (!result.ok) throw new Error("expected the read to succeed");
    expect(result.view.canManage).toBe(false);
    expect(result.view.plan.id).toBe("free");
    expect(result.view.upgrade).toBeNull();
  });

  it("does not find an organization the person does not belong to", async () => {
    const result = await invoke(
      billingRead,
      context(
        { ...person, organizationId: "org-1" },
        gateway({ context: () => Promise.resolve(null) }),
      ),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("answers the agent with its answer instead of reading billing", async () => {
    const result = await invoke(billingRead, context(agent, gateway()), {});

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toContain("I cannot do this for you.");
  });

  it("answers each person with their own figure, not the organization's", async () => {
    const periodEnd = inDays(12);
    const records = vi.fn((input: { owner: unknown; memberId: string }) =>
      Promise.resolve({
        ...emptyRecords(),
        credits:
          input.memberId === "member-1" ? { used: 210, reserved: 5 } : { used: 40, reserved: 0 },
        entitlement: {
          planId: "team",
          seats: 4,
          periodStart: inDays(-18),
          periodEnd,
        },
      } satisfies BillingRecords),
    );
    const billingContext = (input: { memberId: string }): Promise<BillingContext> =>
      Promise.resolve({
        ...memberBilling,
        memberId: input.memberId,
      });

    const ada = await invoke(
      billingRead,
      context(
        { ...person, organizationId: "org-1" },
        gateway({ context: billingContext, records }),
      ),
      {},
    );
    const teammate = await invoke(
      billingRead,
      context(
        { memberId: "member-2", type: "user", userId: "user-2", organizationId: "org-1" },
        gateway({ context: billingContext, records }),
      ),
      {},
    );

    if (!ada.ok || !teammate.ok) throw new Error("expected both reads to succeed");
    expect(ada.view.credits).toMatchObject({ used: 210, reserved: 5 });
    expect(teammate.view.credits).toMatchObject({ used: 40, reserved: 0 });
    expect(records.mock.calls.map((call) => call[0].memberId)).toEqual(["member-1", "member-2"]);
  });

  it("raises included on an upgrade mid-period and keeps used", async () => {
    const periodEnd = inDays(12);
    const onPlan = (planId: "team" | "enterprise") =>
      gateway({
        context: () => Promise.resolve(memberBilling),
        records: () =>
          Promise.resolve({
            ...emptyRecords(),
            credits: { used: 210, reserved: 0 },
            entitlement: {
              planId,
              seats: 4,
              periodStart: inDays(-18),
              periodEnd,
            },
          }),
      });

    const team = await invoke(
      billingRead,
      context({ ...person, organizationId: "org-1" }, onPlan("team")),
      {},
    );
    const enterprise = await invoke(
      billingRead,
      context({ ...person, organizationId: "org-1" }, onPlan("enterprise")),
      {},
    );

    if (!team.ok || !enterprise.ok) throw new Error("expected both reads to succeed");
    expect(team.view.credits).toMatchObject({ limit: 1500, used: 210 });
    expect(enterprise.view.credits).toMatchObject({ limit: 6000, used: 210 });
  });
});
