import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import { docConnection, invoke } from "../index";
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
  permission: "edit",
};

function context(actor: Actor, record: WorkspaceRecord = workspace): CapabilityContext {
  return {
    actor,
    workspaces: {
      ...absentPorts.workspaces,
      findById: (id) => Promise.resolve(id === record.id ? record : null),
    },
  };
}

describe("doc_connection", () => {
  it("names the document room and allows a write on an active workspace", async () => {
    const result = await invoke(docConnection, context(person), { workspaceId: "ws-1" });

    expect(result).toEqual({
      ok: true,
      documentName: "doc-1",
      readOnly: false,
      permission: "edit",
    });
  });

  it("makes an archived workspace read-only", async () => {
    const archived: WorkspaceRecord = { ...workspace, archived: true };

    const result = await invoke(docConnection, context(person, archived), {
      workspaceId: "ws-1",
    });

    expect(result).toEqual({
      ok: true,
      documentName: "doc-1",
      readOnly: true,
      permission: "edit",
    });
  });

  it("makes a view-level workspace read-only and names the level", async () => {
    const viewed: WorkspaceRecord = { ...workspace, permission: "view" };

    const result = await invoke(docConnection, context(person, viewed), {
      workspaceId: "ws-1",
    });

    expect(result).toEqual({
      ok: true,
      documentName: "doc-1",
      readOnly: true,
      permission: "view",
    });
  });

  it("reports another organization's workspace as not found", async () => {
    const result = await invoke(docConnection, context(outsider), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("answers the agent with the recorded reason instead of opening a socket", async () => {
    const agent: Actor = {
      memberId: "member-1",
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      userId: person.userId,
    };

    const result = await invoke(docConnection, context(agent), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be refused");
    expect(result.error).toContain("socket");
  });
});
