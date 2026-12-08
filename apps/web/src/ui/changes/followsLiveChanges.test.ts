import { describe, expect, it } from "vitest";

import { followsLiveChanges } from "./followsLiveChanges";

describe("followsLiveChanges", () => {
  it.each(["/workspaces", "/workspaces/ws-1", "/dashboard/organization"])(
    "asks for changes on %s",
    (pathname) => {
      expect(followsLiveChanges(pathname)).toBe(true);
    },
  );

  it.each([
    "/",
    "/sign-in",
    "/sign-up",
    "/forgot-password",
    "/invite/invite-1",
    "/dashboard",
    "/dashboard/settings",
    "/dashboard/billing",
  ])("opens no socket on %s", (pathname) => {
    expect(followsLiveChanges(pathname)).toBe(false);
  });

  it("tolerates a trailing slash", () => {
    expect(followsLiveChanges("/workspaces/")).toBe(true);
    expect(followsLiveChanges("/workspaces/ws-1/")).toBe(true);
  });
});
