import type { Actor, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import type { BillingContext, BillingGateway, BillingRecords } from "../billing/types";
import { archiveWorkspace, invoke, restoreWorkspace } from "../index";
import type { CapabilityContext, WorkspaceReader, WorkspaceRecord } from "../index";
import { auditMatching } from "../testing";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const outsider: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Launch plan",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
};

const rooms: RoomOwnerPort = createInMemoryRoomOwner({ rooms: [] });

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

function billingFor(records: BillingRecords): BillingGateway {
  return {
    context: () => Promise.resolve(billingContext),
    records: () => Promise.resolve(records),
    checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
    portal: () => Promise.reject(new Error("billing_portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run_settle was not expected")),
  };
}

type Archival = Parameters<WorkspaceReader["setArchived"]>[0];
type Restoration = Parameters<WorkspaceReader["restoreWithinLimit"]>[0];

function context(
  options: {
    record?: WorkspaceRecord;
    records?: BillingRecords;
    restore?: Restoration["limit"];
  } = {},
): {
  context: CapabilityContext;
  archivals: Archival[];
  restorations: Restoration[];
} {
  let record = options.record ?? workspace;
  const archivals: Archival[] = [];
  const restorations: Restoration[] = [];
  const restoredLimit = options.restore ?? null;

  return {
    archivals,
    restorations,
    context: {
      actor: person,
      workspaces: {
        findById: (id) => Promise.resolve(id === record.id ? record : null),
        list: () => Promise.resolve([]),
        countActive: () => Promise.resolve(0),
        createWithinLimit: () => Promise.reject(new Error("workspace_create was not expected")),
        restoreWithinLimit: (input) => {
          restorations.push(input);
          if (restoredLimit !== null) {
            return Promise.resolve({ state: "limit-reached" as const, count: restoredLimit });
          }
          record = { ...record, archived: false };
          return Promise.resolve({ state: "restored" as const });
        },
        remove: () => Promise.reject(new Error("workspace_delete was not expected")),
        setArchived: (input) => {
          archivals.push(input);
          record = { ...record, archived: input.archived };
          return Promise.resolve();
        },
        move: () => Promise.reject(new Error("workspace_move was not expected")),
        update: () => Promise.reject(new Error("workspace_update was not expected")),
      },
      rooms,
      billing: billingFor(options.records ?? recordsFor("free")),
    },
  };
}

describe("workspace_archive", () => {
  it("declares an `always` approval and asks the model for the workspace", () => {
    expect(archiveWorkspace.approval).toBe("always");
    expect(Object.keys(archiveWorkspace.modelSchema.shape)).toEqual(["workspaceId"]);
  });

  it("archives the workspace for the asking person", async () => {
    const { context: capabilityContext, archivals } = context();

    const result = await invoke(archiveWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toEqual({ ok: true, workspaceId: "ws-1", archived: true });
    expect(archivals).toEqual([
      {
        id: "ws-1",
        archived: true,
        actorUserId: "user-1",
        audit: auditMatching({ actorType: "PERSON", actorUserId: "user-1" }),
      },
    ]);
  });

  it("records the asking person, not the agent's run, as the actor", async () => {
    const { context: capabilityContext, archivals } = context();

    await invoke(archiveWorkspace, { ...capabilityContext, actor: agent }, { workspaceId: "ws-1" });

    expect(archivals[0]?.actorUserId).toBe("user-1");
  });

  it("refuses a workspace in another organization without confirming it exists", async () => {
    const { context: capabilityContext, archivals } = context();

    const result = await invoke(
      archiveWorkspace,
      { ...capabilityContext, actor: outsider },
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(archivals).toEqual([]);
  });
});

describe("workspace_restore", () => {
  it("declares no approval: a restore is the undo of an archive", () => {
    expect(restoreWorkspace.approval).toBeUndefined();
  });

  it("brings an archived workspace back for the agent, under the plan's limit", async () => {
    const { context: capabilityContext, restorations } = context({
      record: { ...workspace, archived: true },
    });

    const result = await invoke(
      restoreWorkspace,
      { ...capabilityContext, actor: agent },
      { workspaceId: "ws-1" },
    );

    expect(result).toEqual({ ok: true, workspaceId: "ws-1", archived: false });
    expect(restorations).toEqual([
      {
        id: "ws-1",
        organizationId: "org-1",
        actorUserId: "user-1",
        limit: 3,
        audit: auditMatching({
          actorType: "AGENT",
          actorUserId: null,
          requestedByUserId: "user-1",
          runId: "run-1",
        }),
      },
    ]);
  });

  it("takes a slot back, so a restore at the limit is refused with the way down", async () => {
    const { context: capabilityContext } = context({
      record: { ...workspace, archived: true },
      restore: 3,
    });

    const result = await invoke(restoreWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "limit-reached" });
    if (result.ok) throw new Error("expected the restore to be refused");
    expect(result.error).toContain("3 of 3");
    expect(result.error).toContain("Archive");
  });

  it("makes the rooms read-only on archive and writable again on restore", async () => {
    const owner = createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "doc", id: "doc-1", organizationId: "org-1" },
          content: { blocks: [] },
        },
        {
          room: { kind: "canvas", id: "ws-1", organizationId: "org-1" },
          content: { shapes: [], bindings: [] },
        },
      ],
    });
    const capabilityContext = { ...context().context, rooms: owner };

    await invoke(archiveWorkspace, capabilityContext, { workspaceId: "ws-1" });

    await expect(
      owner.apply({
        room: { kind: "doc", id: "doc-1", organizationId: "org-1" },
        actor: person,
        idempotencyKey: "write-1",
        ops: [],
      }),
    ).rejects.toMatchObject({ code: "read-only" });

    await invoke(restoreWorkspace, capabilityContext, { workspaceId: "ws-1" });

    await expect(
      owner.apply({
        room: { kind: "doc", id: "doc-1", organizationId: "org-1" },
        actor: person,
        idempotencyKey: "write-2",
        ops: [],
      }),
    ).resolves.toMatchObject({ applied: 0 });
  });

  it("restores on a paid plan without counting", async () => {
    const { context: capabilityContext, restorations } = context({
      record: { ...workspace, archived: true },
      records: recordsFor("pro"),
    });

    const result = await invoke(restoreWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: true });
    expect(restorations[0]?.limit).toBeNull();
  });
});
