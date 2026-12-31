import { describe, expect, it } from "vitest";

import { contentMediaUrl, contentReadOnly } from "./access";

describe("workspace content access", () => {
  it("keeps a member workspace read-only only when the workspace says so", () => {
    expect(contentReadOnly({ kind: "workspace", workspaceId: "ws-1", readOnly: false })).toBe(
      false,
    );
    expect(contentReadOnly({ kind: "workspace", workspaceId: "ws-1", readOnly: true })).toBe(true);
  });

  it("always makes a share read-only", () => {
    expect(contentReadOnly({ kind: "share", workspaceId: "ws-1", token: "tok" })).toBe(true);
  });

  it("routes media through the workspace endpoint for members", () => {
    expect(
      contentMediaUrl({ kind: "workspace", workspaceId: "ws-1", readOnly: false }, "media 1"),
    ).toBe("/api/media/media%201");
  });

  it("routes media through the share token for shared views", () => {
    expect(
      contentMediaUrl({ kind: "share", workspaceId: "ws-1", token: "tok/en" }, "media 1"),
    ).toBe("/api/share/tok%2Fen/media/media%201");
  });
});
