import { capabilities } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { DASHBOARD_PROMPT, SYSTEM_PROMPT } from "./graph";

describe("the agent's prompts", () => {
  it("name no tool: what a tool does and when to use it lives in the tool", () => {
    for (const prompt of [SYSTEM_PROMPT, DASHBOARD_PROMPT]) {
      for (const capability of capabilities) {
        expect(prompt).not.toContain(capability.name);
      }

      expect(prompt).not.toMatch(/`[a-z]+\.[a-z]/);
    }
  });

  it("keep the dashboard's scope: no open workspace, and no document to describe", () => {
    expect(DASHBOARD_PROMPT).toContain("no workspace is open");
    expect(DASHBOARD_PROMPT).toContain("Never describe a document's contents");
    expect(SYSTEM_PROMPT.length).toBeLessThan(DASHBOARD_PROMPT.length);
  });
});
