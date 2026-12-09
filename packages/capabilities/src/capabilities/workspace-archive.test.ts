import type { Actor, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { archiveWorkspace, invoke, restoreWorkspace } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";
import { unusedBilling, unusedOrganizations, unusedThreads } from "../testing";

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

const rooms: RoomOwnerPort = createInMemoryRoomOwner({ rooms: [] });

type Archival = Parameters<CapabilityContext["workspaces"]["setArchived"]>[0];

const auditMatching = (subject: Record<string, unknown>): unknown =>
  expect.objectContaining(subject);

function context(options: { record?: WorkspaceRecord } = {}): {
  context: CapabilityContext;
  archivals: Archival[];
} {
  let record = options.record ?? workspace;
  const archivals: Archival[] = [];

  return {
    archivals,
    context: {
      actor: person,
      workspaces: {
        findById: (id) => Promise.resolve(id === record.id ? record : null),
        list: () => Promise.resolve([]),
        create: () => Promise.reject(new Error("workspace.create was not expected")),
        setArchived: (input) => {
          archivals.push(input);
          record = { ...record, archived: input.archived };
          return Promise.resolve();
        },
        update: () => Promise.reject(new Error("workspace.update was not expected")),
      },
      rooms,
      organizations: unusedOrganizations,
      billing: unusedBilling,
      threads: unusedThreads,
    },
  };
}

describe("workspace.archive", () => {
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

  it("refuses a workspace in another account without confirming it exists", async () => {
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

describe("workspace.restore", () => {
  it("declares no approval: a restore is the undo of an archive", () => {
    expect(restoreWorkspace.approval).toBeUndefined();
  });

  it("brings an archived workspace back for the agent", async () => {
    const { context: capabilityContext, archivals } = context({
      record: { ...workspace, archived: true },
    });

    const result = await invoke(
      restoreWorkspace,
      { ...capabilityContext, actor: agent },
      { workspaceId: "ws-1" },
    );

    expect(result).toEqual({ ok: true, workspaceId: "ws-1", archived: false });
    expect(archivals).toEqual([
      {
        id: "ws-1",
        archived: false,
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
});
