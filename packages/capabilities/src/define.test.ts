import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability, success } from "./index";
import type { ModelSchema } from "./index";

const shape = {
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
  run: () => success({ ok: true }),
};

/** The schema the model is bound to, for a capability that declares one. */
function schemaOf(capability: { modelSchema?: ModelSchema }): ModelSchema {
  if (capability.modelSchema === undefined) {
    throw new Error("expected the capability to declare a model schema");
  }

  return capability.modelSchema;
}

describe("defineCapability's tool projection", () => {
  it("leaves a capability only people may call without a model schema", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.people-only",
      description: "A capability the agent has no business calling.",
      effect: "read",
      callers: ["human"],
    });

    expect(capability.tool).toBeUndefined();
    expect(capability.modelSchema).toBeUndefined();
    // Absent, not `null`: a capability that is no tool simply has no model
    // schema, so a reader asks one question instead of two.
    expect("modelSchema" in capability).toBe(false);
  });

  it("derives the model's schema from the input `invoke` validates", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.tool",
      description: "Read something.",
      effect: "read",
      callers: ["human", "agent"],
      tool: { kind: "tool" },
    });

    expect(z.toJSONSchema(schemaOf(capability))).toMatchObject({
      type: "object",
      required: ["workspaceId"],
      properties: { workspaceId: { type: "string" } },
    });
  });

  it("keeps a limit the model can read on the model's schema", () => {
    // LangChain sends a tool's schema to the provider as it stands, so nothing
    // trims a bound away: the schema the model reads is the one `invoke`
    // enforces.
    const capability = defineCapability({
      input: z.object({ text: z.string().max(40) }),
      output: z.object({ ok: z.boolean() }),
      run: () => success({ ok: true }),
      name: "test.limited",
      description: "Write something short.",
      effect: "write",
      callers: ["human", "agent"],
      tool: { kind: "tool" },
    });

    expect(z.toJSONSchema(schemaOf(capability), { io: "input" })).toMatchObject({
      properties: { text: { maxLength: 40 } },
    });
  });

  it("leaves the fields the run supplies out of the model's schema", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.supplied",
      description: "Read the workspace the turn was opened for.",
      effect: "read",
      callers: ["human", "agent"],
      tool: { kind: "tool", runSupplies: ["workspaceId"] },
    });

    expect(Object.keys(schemaOf(capability).shape)).toEqual([]);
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
    expect(capability.modelSchema).toBeUndefined();
  });
});
