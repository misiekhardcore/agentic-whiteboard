import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { BillingAccount, BillingGateway, BillingRecords } from "../billing/types";
import type { CapabilityContext, WorkspaceReader } from "../context";
import { createWorkspace, invoke, WORKSPACE_DESCRIPTION_MAX } from "../index";
import {
  auditMatching,
  unusedOrganizations,
  unusedPeople,
  unusedThreads,
  unusedWorkspaces,
} from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const created = {
  id: "ws-new",
  name: "Untitled workspace",
  status: "PLANNING" as const,
};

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

function billingFor(records: BillingRecords): BillingGateway {
  return {
    account: () => Promise.resolve(account),
    records: () => Promise.resolve(records),
    checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
    portal: () => Promise.reject(new Error("billing.portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run.reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run.settle was not expected")),
  };
}

function context(
  actor: Actor,
  workspaces: Partial<WorkspaceReader> = {},
  records: BillingRecords = recordsFor("free"),
): CapabilityContext {
  return {
    actor,
    workspaces: {
      ...unusedWorkspaces,
      createWithinLimit: () => Promise.resolve({ state: "created", workspace: created }),
      ...workspaces,
    },
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    people: unusedPeople,
    billing: billingFor(records),
    threads: unusedThreads,
  };
}

function limitReached(count: number) {
  return vi.fn(() => Promise.resolve({ state: "limit-reached" as const, count }));
}

describe("workspace.create", () => {
  it("creates a blank workspace in the actor's account under the plan's limit", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    const result = await invoke(createWorkspace, context(person, { createWithinLimit }), {});

    expect(createWithinLimit).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Untitled workspace",
      description: null,
      createdBy: "user-1",
      limit: 3,
      audit: auditMatching({
        actorType: "PERSON",
        actorUserId: "user-1",
        requestedByUserId: null,
        startedAt: expect.any(Number),
      }),
    });
    expect(result).toEqual({
      ok: true,
      workspace: { id: created.id, name: created.name, status: created.status },
    });
  });

  it("keeps the name the person gave, trimmed", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: { ...created, name: "Activation" } }),
    );

    const result = await invoke(createWorkspace, context(person, { createWithinLimit }), {
      name: "  Activation  ",
    });

    expect(createWithinLimit).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Activation",
      description: null,
      createdBy: "user-1",
      limit: 3,
      audit: auditMatching({ actorUserId: "user-1" }),
    });
    expect(result).toMatchObject({ ok: true, workspace: { name: "Activation" } });
  });

  it("falls back to the blank name when the name is only whitespace", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    await invoke(createWorkspace, context(person, { createWithinLimit }), { name: "   " });

    expect(createWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Untitled workspace" }),
    );
  });

  it("refuses a name longer than the limit before writing anything", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    const result = await invoke(createWorkspace, context(person, { createWithinLimit }), {
      name: "a".repeat(121),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(createWithinLimit).not.toHaveBeenCalled();
  });

  it("creates for the agent too, naming the person who asked", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    const result = await invoke(createWorkspace, context(agent, { createWithinLimit }), {
      name: "Billing revamp",
    });

    expect(createWithinLimit).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Billing revamp",
      description: null,
      createdBy: "user-1",
      limit: 3,
      audit: auditMatching({
        actorType: "AGENT",
        actorUserId: null,
        requestedByUserId: "user-1",
        runId: "run-1",
      }),
    });
    expect(result).toMatchObject({ ok: true, workspace: { id: "ws-new" } });
  });

  it("refuses the fourth workspace on the free plan, naming the count, the limit and the way out", async () => {
    const createWithinLimit = limitReached(3);

    const result = await invoke(createWorkspace, context(person, { createWithinLimit }), {});

    expect(result).toMatchObject({ ok: false, code: "limit-reached" });
    if (result.ok) throw new Error("expected the create to be refused");
    expect(result.error).toContain("3 of 3");
    expect(result.error).toContain("Free");
    expect(result.error).toContain("Pro");
    expect(result.error).toContain("Archive");
  });

  it("never refuses on a paid plan: a null limit goes to the store uncounted", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    const result = await invoke(
      createWorkspace,
      context(person, { createWithinLimit }, recordsFor("pro")),
      {},
    );

    expect(result).toMatchObject({ ok: true });
    expect(createWithinLimit).toHaveBeenCalledWith(expect.objectContaining({ limit: null }));
  });

  it("creates when the account has no billing view to read", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );
    const context_: CapabilityContext = {
      ...context(person, { createWithinLimit }),
      billing: { ...billingFor(recordsFor("free")), account: () => Promise.resolve(null) },
    };

    const result = await invoke(createWorkspace, context_, {});

    expect(result).toMatchObject({ ok: true });
    expect(createWithinLimit).toHaveBeenCalledWith(expect.objectContaining({ limit: null }));
  });

  it("writes no entitlement: it reads billing and never checks out or settles", async () => {
    const billing = billingFor(recordsFor("free"));
    const reads = vi.fn((input: Parameters<BillingGateway["records"]>[0]) =>
      billing.records(input),
    );
    const writes = vi.fn(() => Promise.reject(new Error("billing.checkout was not expected")));

    await invoke(
      createWorkspace,
      { ...context(person), billing: { ...billing, records: reads, checkout: writes } },
      {},
    );

    expect(reads).toHaveBeenCalledTimes(1);
    expect(writes).not.toHaveBeenCalled();
  });

  it("keeps the description the person wrote, trimmed", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    await invoke(createWorkspace, context(person, { createWithinLimit }), {
      name: "Activation",
      description: "  The onboarding flow.  ",
    });

    expect(createWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ description: "The onboarding flow." }),
    );
  });

  it("treats a blank description as no description", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    await invoke(createWorkspace, context(person, { createWithinLimit }), {
      name: "Activation",
      description: "   ",
    });

    expect(createWithinLimit).toHaveBeenCalledWith(expect.objectContaining({ description: null }));
  });

  it("refuses a description longer than the limit before writing anything", async () => {
    const createWithinLimit = vi.fn(() =>
      Promise.resolve({ state: "created" as const, workspace: created }),
    );

    const result = await invoke(createWorkspace, context(person, { createWithinLimit }), {
      name: "Activation",
      description: "a".repeat(WORKSPACE_DESCRIPTION_MAX + 1),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(createWithinLimit).not.toHaveBeenCalled();
  });

  it("declares the dataset a caller must re-read after the write", () => {
    expect(createWorkspace.changes?.({ workspace: created })).toEqual([
      { key: "workspaces", scope: "account" },
    ]);
  });
});
