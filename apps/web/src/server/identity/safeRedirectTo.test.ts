import { describe, expect, it } from "vitest";

import { safeRedirectTo } from "./safeRedirectTo";

describe("safeRedirectTo", () => {
  it("keeps a same-origin path, including its query string", () => {
    expect(safeRedirectTo("/workspaces/ws_1?tab=doc")).toBe("/workspaces/ws_1?tab=doc");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "",
    // A browser drops the tab, so this would otherwise become "//evil.example".
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r\n/evil.example",
    "/\u0000evil.example",
  ])("refuses %j", (value) => {
    expect(safeRedirectTo(value)).toBeUndefined();
  });

  it("refuses a value that is not a string", () => {
    expect(safeRedirectTo(null)).toBeUndefined();
    expect(safeRedirectTo(new URLSearchParams())).toBeUndefined();
  });
});
