import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability, success } from "./index";

const shape = {
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  run: () => success({ ok: true }),
};

describe("defineCapability's tool projection", () => {
  it("derives 'not a tool' for a capability only people may call", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.people-only",
      description: "A capability the agent has no business calling.",
      effect: "read",
      callers: ["human"],
    });

    expect(capability.tool).toEqual({
      kind: "not-a-tool",
      reason: "People only: the agent is not a caller.",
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
