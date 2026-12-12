import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import type { BillingAccount, BillingRecords } from "../billing/types";
import type { CapabilityContext } from "../context";
import { billingRead, invoke } from "../index";
import { unusedBilling, unusedOrganizations, unusedThreads, unusedWorkspaces } from "../testing";

const person: Actor = { type: "user", userId: "account-1", accountId: "account-1" };

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const account: BillingAccount = {
  owner: { ownerType: "person", ownerId: "account-1" },
  name: "Ada",
  personal: true,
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
    workspaces: { ...unusedWorkspaces, countActive: () => Promise.resolve(active) },
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing: {
      ...unusedBilling,
      account: () => Promise.resolve(account),
      records: () => Promise.resolve(records),
    },
    threads: unusedThreads,
  };
}

describe("billing.read and the workspace count", () => {
  it("states the account's active workspaces against the plan's limit", async () => {
    const result = await invoke(billingRead, context(recordsFor("free"), 2), {});

    expect(result).toMatchObject({ ok: true, view: { workspaces: { used: 2, limit: 3 } } });
  });

  it("counts against the account that holds the workspaces, not one person's", async () => {
    let counted: string | null = null;
    const result = await invoke(
      billingRead,
      {
        ...context(recordsFor("free"), 1),
        workspaces: {
          ...unusedWorkspaces,
          countActive: (accountId) => {
            counted = accountId;
            return Promise.resolve(1);
          },
        },
      },
      {},
    );

    expect(counted).toBe("account-1");
    expect(result).toMatchObject({ ok: true });
  });

  it("answers an unlimited plan with the count and a null limit", async () => {
    const result = await invoke(billingRead, context(recordsFor("pro"), 7), {});

    expect(result).toMatchObject({ ok: true, view: { workspaces: { used: 7, limit: null } } });
  });
});
