import { CHANGE_KEYS } from "@v2/contracts";
import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { BillingAccount, BillingGateway, BillingRecords } from "../billing/types";
import type { CapabilityContext } from "../context";
import { invoke, runBudgetRead, runReserve, runSettle } from "../index";
import { unusedOrganizations, unusedThreads, unusedWorkspaces } from "../testing";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const person: Actor = { type: "user", userId: "user-1", accountId: "user-1" };

const account: BillingAccount = {
  owner: { ownerType: "person", ownerId: "user-1" },
  name: "Ada",
  personal: true,
  role: null,
  activeMembers: 1,
  memberId: "member-1",
};

function records(used: number, reserved = 0): BillingRecords {
  const periodEnd = inDays(9);

  return {
    entitlement: {
      planId: "free",
      seats: 1,
      periodStart: inDays(-21),
      periodEnd,
    },
    credits: { used, reserved },
    subscription: null,
    paymentFailure: null,
    invoices: [],
  };
}

function gateway(overrides: Partial<BillingGateway> = {}): BillingGateway {
  return {
    account: () => Promise.resolve(account),
    records: () => Promise.resolve(records(0)),
    checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
    portal: () => Promise.reject(new Error("billing.portal was not expected")),
    reserveCredits: () => Promise.resolve({ state: "reserved" }),
    settleRun: () => Promise.resolve(),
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

describe("run.budget", () => {
  it("allows a run on an account with credits left", async () => {
    const result = await invoke(runBudgetRead, context(person, gateway()), {});

    if (!result.ok) throw new Error("expected the budget read to succeed");
    expect(result.budget).toMatchObject({
      allowed: true,
      limit: 60,
      used: 0,
      reserved: 0,
      remaining: 60,
      grant: 5,
      upgrade: { planId: "pro", name: "Pro" },
    });
  });

  it("counts a live reservation against the allowance", async () => {
    const result = await invoke(
      runBudgetRead,
      context(person, gateway({ records: () => Promise.resolve(records(0, 5)) })),
      {},
    );

    if (!result.ok) throw new Error("expected the budget read to succeed");
    expect(result.budget).toMatchObject({ reserved: 5, remaining: 55 });
  });

  it("blocks a run when the reserved grant no longer fits", async () => {
    const result = await invoke(
      runBudgetRead,
      context(person, gateway({ records: () => Promise.resolve(records(58)) })),
      {},
    );

    if (!result.ok) throw new Error("expected the budget read to succeed");
    expect(result.budget.allowed).toBe(false);
    expect(result.budget.remaining).toBe(2);
  });
});

describe("the credits changes", () => {
  it("publishes the person's credits after a reserve and after a settle", () => {
    expect(runReserve.changes?.({ creditGrant: 5 })).toEqual([
      { key: CHANGE_KEYS.credits, scope: "person" },
    ]);
    expect(runSettle.changes?.({ charged: 4 })).toEqual([
      { key: CHANGE_KEYS.credits, scope: "person" },
    ]);
  });
});

describe("run.reserve", () => {
  it("reserves the actor's grant with their account as the payer", async () => {
    const reserveCredits = vi.fn<BillingGateway["reserveCredits"]>(() =>
      Promise.resolve({ state: "reserved" }),
    );
    const fixture = records(0);

    const result = await invoke(
      runReserve,
      context(person, gateway({ records: () => Promise.resolve(fixture), reserveCredits })),
      { runId: "run-1" },
    );

    expect(result).toEqual({ ok: true, creditGrant: 5 });
    expect(reserveCredits).toHaveBeenCalledWith({
      memberId: "member-1",
      payer: { ownerType: "person", ownerId: "user-1" },
      period: {
        start: fixture.entitlement?.periodStart,
        end: fixture.entitlement?.periodEnd,
      },
      runId: "run-1",
      credits: 5,
      limit: 60,
    });
  });

  it("refuses without reserving when no allowance is left", async () => {
    const reserveCredits = vi.fn<BillingGateway["reserveCredits"]>(() =>
      Promise.resolve({ state: "reserved" }),
    );

    const result = await invoke(
      runReserve,
      context(person, gateway({ records: () => Promise.resolve(records(58)), reserveCredits })),
      { runId: "run-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the reserve to be refused");
    expect(result.error).toContain("2 of 60 credits left");
    expect(reserveCredits).not.toHaveBeenCalled();
  });

  it("refuses when the conditional reserve loses the race", async () => {
    const result = await invoke(
      runReserve,
      context(person, gateway({ reserveCredits: () => Promise.resolve({ state: "refused" }) })),
      { runId: "run-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("run.settle", () => {
  it("charges the credits the reported tokens come to", async () => {
    const settleRun = vi.fn<BillingGateway["settleRun"]>(() => Promise.resolve());

    const result = await invoke(runSettle, context(person, gateway({ settleRun })), {
      runId: "run-1",
      inputTokens: 2_400,
      outputTokens: 1_600,
    });

    expect(result).toEqual({ ok: true, charged: 4 });
    expect(settleRun).toHaveBeenCalledWith({ runId: "run-1", credits: 4 });
  });
});
