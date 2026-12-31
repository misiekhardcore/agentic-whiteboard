import type { Actor, RoomOwnerPort } from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import { invoke, readWorkspace } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";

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

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
};

const context = (actor: Actor, rooms?: RoomOwnerPort): CapabilityContext => ({
  actor,
  workspaces: {
    ...absentPorts.workspaces,
    findById: (id) => Promise.resolve(id === workspace.id ? workspace : null),
  },
  rooms:
    rooms ??
    createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "doc", id: workspace.docRoomId, organizationId: workspace.organizationId },
          content: {},
          revision: "rev-1",
        },
      ],
    }),
});

describe("workspace_read", () => {
  it("returns the workspace name and the revision the room owner reports", async () => {
    const result = await invoke(readWorkspace, context(person), { workspaceId: "ws-1" });

    expect(result).toEqual({
      ok: true,
      title: "Product brief",
      revision: "rev-1",
      readOnly: false,
      permission: "edit",
      archived: false,
    });
  });

  it("lets an agent acting in the organization read the same workspace", async () => {
    const agent: Actor = {
      memberId: "member-1",
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      userId: person.userId,
    };

    const result = await invoke(readWorkspace, context(agent), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: true, title: "Product brief" });
  });

  it("reports an archived workspace as read-only", async () => {
    const archived: WorkspaceRecord = { ...workspace, archived: true };
    const contextForArchived: CapabilityContext = {
      ...context(person),
      workspaces: { ...absentPorts.workspaces, findById: () => Promise.resolve(archived) },
    };

    const result = await invoke(readWorkspace, contextForArchived, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: true, readOnly: true, permission: "edit", archived: true });
  });

  it("keeps the workspace readable when the room owner is unreachable", async () => {
    const unreachable: RoomOwnerPort = {
      snapshot: () => Promise.reject(new RoomOwnerError("not-found", "No room")),
      apply: () => Promise.reject(new RoomOwnerError("unavailable", "No room")),
      save: () => Promise.resolve({ revision: "rev-1" }),
      revoke: () => Promise.resolve(),
    };

    const result = await invoke(readWorkspace, context(person, unreachable), {
      workspaceId: "ws-1",
    });

    expect(result).toEqual({
      ok: true,
      title: "Product brief",
      revision: null,
      readOnly: false,
      permission: "edit",
      archived: false,
    });
  });

  it("does not mask an unexpected room owner failure as an empty document", async () => {
    const defect = new Error("snapshot codec crashed");
    const broken: RoomOwnerPort = {
      snapshot: () => Promise.reject(defect),
      apply: () => Promise.reject(new RoomOwnerError("unavailable", "No room")),
      save: () => Promise.resolve({ revision: "rev-1" }),
      revoke: () => Promise.resolve(),
    };

    await expect(
      invoke(readWorkspace, context(person, broken), { workspaceId: "ws-1" }),
    ).rejects.toThrow(defect);
  });

  it("reports a workspace in another organization as not found", async () => {
    const result = await invoke(readWorkspace, context(outsider), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("reports a missing workspace as not found", async () => {
    const result = await invoke(readWorkspace, context(person), { workspaceId: "missing" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});
