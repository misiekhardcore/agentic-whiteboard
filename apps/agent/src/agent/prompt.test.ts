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

  it("tells the model how to read and change a canvas safely", () => {
    expect(SYSTEM_PROMPT).toContain("Before you change a canvas, read it.");
    expect(SYSTEM_PROMPT).toContain("Use only shape ids a tool returned");
    expect(SYSTEM_PROMPT).toContain("Say a drawing is done only when a tool confirmed it.");
    expect(SYSTEM_PROMPT).toContain("When the canvas is unavailable");
  });

  it("tells the model to search the help pages for product questions and cite them", () => {
    expect(SYSTEM_PROMPT).toMatch(/search the help pages/i);
    expect(SYSTEM_PROMPT).toContain("From:");
    expect(SYSTEM_PROMPT).toMatch(/fixed answer/i);
    expect(SYSTEM_PROMPT).toMatch(/cannot approve|never authoriz|no authority/i);
  });

  it("tells the model to plan multi-step work with update_plan", () => {
    expect(SYSTEM_PROMPT).toContain("update_plan");
    expect(SYSTEM_PROMPT).toMatch(/more than one step/i);
    expect(DASHBOARD_PROMPT).toContain("update_plan");
  });

  it("keep the dashboard's scope: no open workspace, and no document to describe", () => {
    expect(DASHBOARD_PROMPT).toContain("no workspace is open");
    expect(DASHBOARD_PROMPT).toContain("Never describe a document's contents");
    expect(SYSTEM_PROMPT.length).toBeLessThan(DASHBOARD_PROMPT.length);
  });
});
