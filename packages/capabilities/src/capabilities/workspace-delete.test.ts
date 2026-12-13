import type { Actor, RoomOwnerPort, RoomRef } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { deleteWorkspace, invoke } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";
import { auditMatching, unusedBilling, unusedOrganizations, unusedThreads } from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };
const outsider: Actor = { type: "user", userId: "user-2", accountId: "account-2" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Launch plan",
  accountId: "account-1",
  docRoomId: "doc-1",
  archived: false,
};

type Removal = Parameters<CapabilityContext["workspaces"]["remove"]>[0];

function context(options: { record?: WorkspaceRecord } = {}): {
  context: CapabilityContext;
  removals: Removal[];
  revoked: RoomRef[];
  actor: { current: Actor };
} {
  const record = options.record ?? workspace;
  const removals: Removal[] = [];
  const revoked: RoomRef[] = [];
  const actor = { current: person };
  const rooms: RoomOwnerPort = {
    ...createInMemoryRoomOwner(),
    revoke: (room) => {
      revoked.push(room);
      return Promise.resolve();
    },
  };

  return {
    removals,
    revoked,
    actor,
    context: {
      get actor() {
        return actor.current;
      },
      workspaces: {
        findById: (id) => Promise.resolve(id === record.id ? record : null),
        list: () => Promise.resolve([]),
        countActive: () => Promise.resolve(0),
        createWithinLimit: () => Promise.reject(new Error("workspace.create was not expected")),
        restoreWithinLimit: () => Promise.reject(new Error("workspace.restore was not expected")),
        remove: (input) => {
          removals.push(input);
          return Promise.resolve();
        },
        setArchived: () => Promise.reject(new Error("workspace.archive was not expected")),
        move: () => Promise.reject(new Error("workspace.move was not expected")),
        update: () => Promise.reject(new Error("workspace.update was not expected")),
      },
      rooms,
      organizations: unusedOrganizations,
      billing: unusedBilling,
      threads: unusedThreads,
    },
  };
}

describe("workspace.delete", () => {
  it("declares an `always` approval and asks the model only for the workspace", () => {
    expect(deleteWorkspace.approval).toBe("always");
    expect(Object.keys(deleteWorkspace.modelSchema.shape)).toEqual(["workspaceId"]);
  });

  it("removes the workspace and ends both of its rooms for the asking person", async () => {
    const { context: capabilityContext, removals, revoked } = context();

    const result = await invoke(deleteWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toEqual({ ok: true, workspaceId: "ws-1", deleted: true });
    expect(removals).toEqual([
      {
        id: "ws-1",
        accountId: "account-1",
        actorUserId: "user-1",
        audit: auditMatching({ actorType: "PERSON", actorUserId: "user-1" }),
      },
    ]);
    expect(revoked).toEqual([
      { kind: "doc", id: "doc-1", accountId: "account-1" },
      { kind: "canvas", id: "ws-1", accountId: "account-1" },
    ]);
  });

  it("removes an archived workspace with no restore first", async () => {
    const { context: capabilityContext, removals } = context({
      record: { ...workspace, archived: true },
    });

    const result = await invoke(deleteWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: true, deleted: true });
    expect(removals).toHaveLength(1);
  });

  it("removes for the agent too, naming the person who asked and the run", async () => {
    const { context: capabilityContext, removals, actor } = context();
    actor.current = agent;

    await invoke(deleteWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(removals).toEqual([
      {
        id: "ws-1",
        accountId: "account-1",
        actorUserId: "user-1",
        audit: auditMatching({
          actorType: "AGENT",
          actorUserId: null,
          requestedByUserId: "user-1",
          runId: "run-1",
        }),
      },
    ]);
  });

  it("refuses a workspace in another account and removes nothing", async () => {
    const { context: capabilityContext, removals, revoked, actor } = context();
    actor.current = outsider;

    const result = await invoke(deleteWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(removals).toEqual([]);
    expect(revoked).toEqual([]);
  });

  it("ends the workspace's rooms even when the room service refuses the end", async () => {
    const { context: capabilityContext, removals } = context();
    const refusingRooms: RoomOwnerPort = {
      ...createInMemoryRoomOwner(),
      revoke: vi.fn(() => Promise.reject(new Error("the room service is down"))),
    };

    const result = await invoke(
      deleteWorkspace,
      { ...capabilityContext, rooms: refusingRooms },
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: true, deleted: true });
    expect(removals).toHaveLength(1);
  });

  it("declares the datasets a caller must re-read after the delete", () => {
    expect(deleteWorkspace.changes?.({ workspaceId: "ws-1", deleted: true })).toEqual([
      { key: "workspaces", scope: "account" },
      { key: "workspace:ws-1", scope: "account" },
    ]);
  });
});
