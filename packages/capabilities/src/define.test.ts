import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability, success } from "./index";

const shape = {
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
  run: () => success({ ok: true }),
};

describe("defineCapability's tool projection", () => {
  it("leaves a capability only people may call without a projection", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.people-only",
      description: "A capability the agent has no business calling.",
      effect: "read",
      callers: ["human"],
    });

    expect(capability.tool).toBeUndefined();
    expect(capability.parameters).toBeNull();
  });

  it("derives a tool's JSON schema from the input `invoke` validates", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.tool",
      description: "Read something.",
      effect: "read",
      callers: ["human", "agent"],
      tool: { kind: "tool" },
    });

    expect(capability.parameters).toMatchObject({
      type: "object",
      required: ["workspaceId"],
      properties: { workspaceId: { type: "string" } },
    });
  });

  it("keeps the reason a capability the agent may call is withheld", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.withheld",
      description: "A capability the agent may call, but not during reasoning.",
      effect: "write",
      callers: ["human", "agent"],
      tool: { kind: "not-a-tool", reason: "Collected and gated by the approval path." },
    });

    expect(capability.tool).toEqual({
      kind: "not-a-tool",
      reason: "Collected and gated by the approval path.",
    });
    expect(capability.parameters).toBeNull();
  });

  it("refuses an agent-callable capability that states no projection", () => {
    expect(() =>
      defineCapability({
        ...shape,
        name: "test.undeclared",
        description: "A capability the agent may call but never described.",
        effect: "read",
        callers: ["human", "agent"],
      }),
    ).toThrow(/test\.undeclared is callable by the agent but declares no tool projection/);
  });
});
