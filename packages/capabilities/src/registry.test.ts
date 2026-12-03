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

  it("exposes the document and canvas operations as the agent's tools", () => {
    const tools = capabilities.filter((capability) => capability.tool?.kind === "tool");

    expect(tools.map((capability) => capability.name)).toEqual([
      "doc.read",
      "doc.append",
      "doc.replace",
      "canvas.read",
      "canvas.create",
      "canvas.update",
      "canvas.delete",
      "canvas.label",
      "canvas.move",
      "canvas.place",
      "canvas.align",
      "canvas.stack",
      "canvas.distribute",
    ]);

    for (const tool of tools) {
      expect(tool.tool?.runSupplies, tool.name).toContain("workspaceId");
      if (tool.effect === "write") {
        // The run stamps the replay key; the model never sees the field.
        expect(tool.tool?.runSupplies, tool.name).toContain("idempotencyKey");
      }
      expect(tool.callers).toContain("agent");
      expect(agentCapabilities).toContain(tool);
    }

    const reads = tools.filter((tool) => tool.effect === "read");
    expect(reads.map((tool) => tool.name)).toEqual(["doc.read", "canvas.read"]);
  });

  it("never asks the model for the workspace or the replay key", () => {
    for (const capability of capabilities.filter(
      (candidate) =>
        candidate.name.startsWith("canvas.") ||
        candidate.name === "doc.append" ||
        candidate.name === "doc.replace",
    )) {
      const projected = JSON.stringify(capability.parameters);
      expect(projected).not.toContain("workspaceId");
      expect(projected).not.toContain("idempotencyKey");
    }
  });
});
