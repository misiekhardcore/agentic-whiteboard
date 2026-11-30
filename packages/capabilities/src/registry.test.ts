import { describe, expect, it } from "vitest";

import { agentCapabilities, capabilities } from "./registry";

describe("the capability registry's tool projection", () => {
  it("declares every capability as a tool or says why it is not one", () => {
    for (const capability of capabilities) {
      const projection = capability.tool;

      expect(projection, capability.name).toBeDefined();

      if (projection.kind === "not-a-tool") {
        expect(projection.reason.trim().length, capability.name).toBeGreaterThan(0);
        continue;
      }

      expect(projection.name).toBe(capability.name);
      expect(projection.description.trim().length, capability.name).toBeGreaterThan(0);
    }
  });

  it("exposes one read capability as the agent's first tool", () => {
    const tools = capabilities.filter((capability) => capability.tool.kind === "tool");

    expect(tools.map((capability) => capability.name)).toEqual(["doc.read"]);

    for (const tool of tools) {
      expect(tool.effect).toBe("read");
      expect(tool.callers).toContain("agent");
      expect(agentCapabilities).toContain(tool);
    }
  });

  it("records a reason for every agent-callable capability it does not expose", () => {
    for (const capability of agentCapabilities) {
      if (capability.tool.kind === "tool") continue;

      expect(capability.tool.reason.trim().length, capability.name).toBeGreaterThan(0);
    }
  });
});
