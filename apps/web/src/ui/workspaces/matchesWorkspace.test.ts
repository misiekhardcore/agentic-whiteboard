import { describe, expect, it } from "vitest";

import { matchesWorkspace } from "./matchesWorkspace";

const workspace = {
  name: "Zażółć gęślą jaźń",
  description: "Café launch planning",
};

describe("matchesWorkspace", () => {
  it("matches the name without the accents the person did not type", () => {
    expect(matchesWorkspace("zazolc gesla jazn", workspace)).toBe(true);
  });

  it("matches the description, case and accent free", () => {
    expect(matchesWorkspace("CAFE", workspace)).toBe(true);
    expect(matchesWorkspace("café launch", workspace)).toBe(true);
  });

  it("does not match text the workspace does not carry", () => {
    expect(matchesWorkspace("onboarding", workspace)).toBe(false);
  });

  it("matches everything for a blank query", () => {
    expect(matchesWorkspace("   ", workspace)).toBe(true);
  });

  it("treats a missing description as empty text", () => {
    expect(matchesWorkspace("anything", { name: "Activation", description: null })).toBe(false);
    expect(matchesWorkspace("activation", { name: "Activation", description: null })).toBe(true);
  });
});
