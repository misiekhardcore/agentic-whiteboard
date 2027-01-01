import type { Actor } from "@v2/contracts";
import { workspaceReadOnly } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import type { WorkspaceRecord } from "./context";
import { sharedWorkspaceAccess, workspaceAccessFor } from "./workspace-access";

const member: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
};

describe("workspace access", () => {
  it("resolves an organization member to edit", () => {
    const access = workspaceAccessFor(member, workspace);
    if (access === null) throw new Error("expected member access");

    expect(access).toEqual({ ...workspace, permission: "edit" });
    expect(workspaceReadOnly(access)).toBe(false);
  });

  it("resolves another organization's actor to no access", () => {
    const outsider: Actor = { ...member, organizationId: "org-2" };

    expect(workspaceAccessFor(outsider, workspace)).toBeNull();
  });

  it("resolves a share link to read-only view access", () => {
    const access = sharedWorkspaceAccess(workspace);

    expect(access).toEqual({ ...workspace, permission: "view" });
    expect(workspaceReadOnly(access)).toBe(true);
  });
});
