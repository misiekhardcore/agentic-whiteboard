import { describe, expect, it } from "vitest";

import {
  isWorkspacePermission,
  roomPermissionFor,
  WORKSPACE_PERMISSIONS,
  workspacePermissionSatisfies,
  workspaceReadOnly,
} from "./workspace";

describe("workspace permissions", () => {
  it("orders view below share below edit", () => {
    expect(WORKSPACE_PERMISSIONS).toEqual(["view", "share", "edit"]);
    expect(isWorkspacePermission("view")).toBe(true);
    expect(isWorkspacePermission("share")).toBe(true);
    expect(isWorkspacePermission("edit")).toBe(true);
    expect(isWorkspacePermission("admin")).toBe(false);
  });

  it("satisfies weaker levels from stronger ones and never the reverse", () => {
    expect(workspacePermissionSatisfies("edit", "share")).toBe(true);
    expect(workspacePermissionSatisfies("edit", "view")).toBe(true);
    expect(workspacePermissionSatisfies("share", "view")).toBe(true);
    expect(workspacePermissionSatisfies("share", "edit")).toBe(false);
    expect(workspacePermissionSatisfies("view", "share")).toBe(false);
    expect(workspacePermissionSatisfies("view", "edit")).toBe(false);
  });

  it("maps edit to a write room token and view or share to a read room token", () => {
    expect(roomPermissionFor("edit")).toBe("write");
    expect(roomPermissionFor("share")).toBe("read");
    expect(roomPermissionFor("view")).toBe("read");
  });

  it("derives read-only state from the held permission and archive state", () => {
    expect(workspaceReadOnly({ permission: "edit", archived: false })).toBe(false);
    expect(workspaceReadOnly({ permission: "edit", archived: true })).toBe(true);
    expect(workspaceReadOnly({ permission: "share", archived: false })).toBe(true);
    expect(workspaceReadOnly({ permission: "view", archived: false })).toBe(true);
  });
});
