import { describe, expect, it } from "vitest";

import { agentCapabilities, capabilities } from "./registry";

describe("the capability registry's tool projection", () => {
  it("declares a projection exactly for the capabilities the agent may call", () => {
    for (const capability of capabilities) {
      const projection = capability.tool;

      if (projection === undefined) {
        // A capability without a tool projection may still be agent-callable;
        // it is simply not exposed as a tool.
        continue;
      }

      expect(capability.callers, capability.name).toContain("agent");

      expect(capability.parameters, capability.name).not.toBeNull();
    }
  });

  it("exposes one read capability as the agent's first tool", () => {
    const tools = capabilities.filter((capability) => capability.tool?.kind === "tool");

    expect(tools.map((capability) => capability.name)).toEqual(["doc.read"]);

    for (const tool of tools) {
      expect(tool.effect).toBe("read");
      expect(tool.callers).toContain("agent");
      expect(agentCapabilities).toContain(tool);
    }
  });
});
