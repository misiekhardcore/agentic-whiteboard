import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability, success } from "./index";

const shape = {
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
  run: () => success({ ok: true }),
};

describe("defineCapability's tool projection", () => {
  it("derives the model's schema from the input `invoke` validates", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.tool",
      description: "Read something.",
      effect: "read",
    });

    expect(z.toJSONSchema(capability.modelSchema)).toMatchObject({
      type: "object",
      required: ["workspaceId"],
      properties: { workspaceId: { type: "string" } },
    });
  });

  it("binds a capability that answers with guidance to the same schema", () => {
    // The model calls it like any other tool; the answer is the record, so the
    // schema it fills in is still the capability's own input.
    const capability = defineCapability({
      ...shape,
      name: "test.account-owned",
      description: "An account-level action.",
      effect: "write",
      guidance: {
        family: "billing",
        route: "/dashboard/billing",
        action: "Open Billing",
        steps: [],
      },
    });

    expect(Object.keys(capability.modelSchema.shape)).toEqual(["workspaceId"]);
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
    });

    expect(z.toJSONSchema(capability.modelSchema, { io: "input" })).toMatchObject({
      properties: { text: { maxLength: 40 } },
    });
  });

  it("leaves the fields the run supplies out of the model's schema", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.supplied",
      description: "Read the workspace the turn was opened for.",
      effect: "read",
      tool: { runSupplies: ["workspaceId"] },
    });

    expect(Object.keys(capability.modelSchema.shape)).toEqual([]);
  });
});
