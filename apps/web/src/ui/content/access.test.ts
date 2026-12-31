import { describe, expect, it } from "vitest";

import { contentMediaUrl, contentPermission, contentReadOnly } from "./access";

describe("workspace content access", () => {
  it("derives the permission from the access kind", () => {
    expect(
      contentPermission({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "share",
        archived: false,
      }),
    ).toBe("share");
    expect(contentPermission({ kind: "share", workspaceId: "ws-1", token: "tok" })).toBe("view");
  });

  it("derives read-only state from the permission and archive state", () => {
    expect(
      contentReadOnly({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "edit",
        archived: false,
      }),
    ).toBe(false);
    expect(
      contentReadOnly({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "share",
        archived: false,
      }),
    ).toBe(true);
    expect(
      contentReadOnly({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "edit",
        archived: true,
      }),
    ).toBe(true);
  });

  it("always makes a share read-only", () => {
    expect(contentReadOnly({ kind: "share", workspaceId: "ws-1", token: "tok" })).toBe(true);
  });

  it("routes media through the workspace endpoint for members", () => {
    expect(
      contentMediaUrl(
        { kind: "workspace", workspaceId: "ws-1", permission: "edit", archived: false },
        "media 1",
      ),
    ).toBe("/api/media/media%201");
  });

  it("routes media through the share token for shared views", () => {
    expect(
      contentMediaUrl({ kind: "share", workspaceId: "ws-1", token: "tok/en" }, "media 1"),
    ).toBe("/api/share/tok%2Fen/media/media%201");
  });
});
