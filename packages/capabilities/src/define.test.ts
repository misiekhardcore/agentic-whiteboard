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

  it("leaves an agent-callable capability without a projection as a non-tool", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.undeclared",
      description: "A capability the agent may call but never projects as a tool.",
      effect: "read",
      callers: ["human", "agent"],
    });

    expect(capability.tool).toBeUndefined();
    expect(capability.parameters).toBeNull();
  });
});
