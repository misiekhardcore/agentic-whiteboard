import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability } from "./define";
import { approvalGatedCapabilities, agentCapabilities, capabilities } from "./registry";

describe("the capability registry's tool projection", () => {
  it("derives the agent's tools from `callers`, never from a second list", () => {
    const tools = capabilities
      .filter((capability) => capability.tool?.kind === "tool")
      .map((capability) => capability.name);

    expect(tools).toEqual([
      "doc.read",
      "doc.append",
      "doc.replace",
      "workspace.archive",
      "workspace.restore",
    ]);

    for (const tool of tools) {
      const capability = capabilities.find((candidate) => candidate.name === tool);
      expect(capability?.callers, tool).toContain("agent");
      expect(capability?.parameters, tool).not.toBeNull();
      expect(agentCapabilities).toContain(capability);
    }
  });

  it("gates every capability that declares an approval, and only those", () => {
    expect(approvalGatedCapabilities.map((capability) => capability.name)).toEqual([
      "workspace.archive",
    ]);

    for (const capability of approvalGatedCapabilities) {
      expect(capability.effect).toBe("write");
      expect(capability.callers).toContain("agent");
      expect(capability.approvalCard).toBeDefined();
    }
  });

  it("declares no approval outside the two values", () => {
    for (const capability of capabilities) {
      if (capability.approval === undefined) continue;

      expect(["destructive", "always"], capability.name).toContain(capability.approval);
    }
  });
});

describe("defining an approval", () => {
  const base = {
    description: "Do the thing.",
    callers: ["human", "agent"] as const,
    input: z.object({}),
    output: z.object({ done: z.boolean() }),
    run: () => ({ ok: true as const, done: true }),
    approvalCard: () => ({ title: "Do", target: "the thing", consequence: "It is done." }),
  };

  it("refuses an approval on a read", () => {
    expect(() =>
      defineCapability({ ...base, name: "thing.read", effect: "read", approval: "always" }),
    ).toThrow(/only a write can declare an approval/);
  });

  it("refuses an approval the agent can never reach", () => {
    expect(() =>
      defineCapability({
        ...base,
        name: "thing.human",
        effect: "write",
        callers: ["human"],
        approval: "destructive",
      }),
    ).toThrow(/the agent must be a caller/);
  });

  it("refuses a gate without the card it renders", () => {
    expect(() =>
      defineCapability({
        name: "thing.write",
        description: "Do the thing.",
        effect: "write",
        callers: ["human", "agent"],
        input: z.object({}),
        output: z.object({ done: z.boolean() }),
        run: () => ({ ok: true as const, done: true }),
        approval: "always",
      }),
    ).toThrow(/needs the card it renders/);
  });
});
