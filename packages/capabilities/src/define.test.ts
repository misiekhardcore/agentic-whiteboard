import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineCapability, success } from "./index";

const shape = {
  input: z.object({ query: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
  run: () => success({ ok: true }),
};

describe("defineCapability's tool projection", () => {
  it("derives the model's schema from the input `invoke` validates", () => {
    const capability = defineCapability({
      ...shape,
      name: "test.tool",
      description: "Read something.",
    });

    expect(z.toJSONSchema(capability.modelSchema)).toMatchObject({
      type: "object",
      required: ["query"],
      properties: { query: { type: "string" } },
    });
  });

  it("leaves both run fields out of the model's schema, without a declaration", () => {
    // The two names are the kernel's convention: a capability that takes either
    // is bound to the rest of its input, and the run supplies the value.
    const capability = defineCapability({
      input: z.object({
        workspaceId: z.string(),
        idempotencyKey: z.string(),
        view: z.string(),
      }),
      output: z.object({ ok: z.boolean() }),
      run: () => success({ ok: true }),
      name: "test.supplied",
      description: "Read the workspace the turn was opened for.",
    });

    expect(Object.keys(capability.modelSchema.shape)).toEqual(["view"]);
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
    });

    expect(z.toJSONSchema(capability.modelSchema, { io: "input" })).toMatchObject({
      properties: { text: { maxLength: 40 } },
    });
  });
});
