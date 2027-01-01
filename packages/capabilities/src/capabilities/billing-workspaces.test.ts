import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import type { BillingContext, BillingRecords } from "../billing/types";
import type { CapabilityContext } from "../context";
import { billingRead, invoke } from "../index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "org-1",
  organizationId: "org-1",
};

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const billingContext: BillingContext = {
  organization: { id: "org-1", name: "Ada", personal: true },
  owner: { ownerType: "person", ownerId: "org-1" },
  role: null,
  activeMembers: 1,
  memberId: "member-1",
};

function recordsFor(planId: "free" | "pro"): BillingRecords {
  return {
    entitlement: { planId, seats: 1, periodStart: inDays(-10), periodEnd: inDays(20) },
    credits: { used: 0, reserved: 0 },
    subscription: null,
    paymentFailure: null,
    invoices: [],
  };
}

function context(records: BillingRecords, active: number): CapabilityContext {
  return {
    actor: person,
    workspaces: { ...absentPorts.workspaces, countActive: () => Promise.resolve(active) },
    billing: {
      ...absentPorts.billing,
      context: () => Promise.resolve(billingContext),
      records: () => Promise.resolve(records),
    },
  };
}

describe("billing_read and the workspace count", () => {
  it("states the organization's active workspaces against the plan's limit", async () => {
    const result = await invoke(billingRead, context(recordsFor("free"), 2), {});

    expect(result).toMatchObject({ ok: true, view: { workspaces: { used: 2, limit: 3 } } });
  });

  it("counts against the organization that holds the workspaces, not one person's", async () => {
    let counted: string | null = null;
    const result = await invoke(
      billingRead,
      {
        ...context(recordsFor("free"), 1),
        workspaces: {
          ...absentPorts.workspaces,
          countActive: (organizationId) => {
            counted = organizationId;
            return Promise.resolve(1);
          },
        },
      },
      {},
    );

    expect(counted).toBe("org-1");
    expect(result).toMatchObject({ ok: true });
  });

  it("answers an unlimited plan with the count and a null limit", async () => {
    const result = await invoke(billingRead, context(recordsFor("pro"), 7), {});

    expect(result).toMatchObject({ ok: true, view: { workspaces: { used: 7, limit: null } } });
  });
});
