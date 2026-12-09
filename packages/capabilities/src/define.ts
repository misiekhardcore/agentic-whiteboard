import type { Capability, InputSchema, Result } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";
import { invoke } from "./invoke";

export const RUN_SUPPLIED_FIELDS = ["idempotencyKey"] as const;

export type RunSuppliedField = (typeof RUN_SUPPLIED_FIELDS)[number];

const runSupplied: ReadonlySet<string> = new Set(RUN_SUPPLIED_FIELDS);

export type ModelSchema = z.ZodObject<z.ZodRawShape>;

export type CapabilityCall = {
  authorize(context: CapabilityContext, raw: unknown): Promise<unknown>;
  invoke(context: CapabilityContext, raw: unknown): Promise<Result<object>>;
};

export type AppCapability<Input, Output extends object, Resource> = Capability<
  CapabilityContext,
  Input,
  Output,
  Resource
> & {
  modelSchema: ModelSchema;
  call: CapabilityCall;
};

export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "modelSchema" | "call"
> & { input: InputSchema<Input> & ModelSchema };

function modelInputOf(input: ModelSchema): ModelSchema {
  const kept: Record<string, (typeof input.shape)[string]> = {};

  for (const [field, fieldSchema] of Object.entries(input.shape)) {
    if (!runSupplied.has(field)) kept[field] = fieldSchema;
  }

  return z.object(kept);
}

type FamilyDefinition<Input, Output extends object, Resource> = Omit<
  CapabilityDefinition<Input, Output, Resource>,
  "surface"
>;

export function defineDocCapability<Input, Output extends object, Resource = undefined>(
  capability: FamilyDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  return defineCapability({ ...capability, surface: "DOC" });
}

export function defineCanvasCapability<Input, Output extends object, Resource = undefined>(
  capability: FamilyDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  return defineCapability({ ...capability, surface: "CANVAS" });
}

export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  return {
    ...capability,
    modelSchema: modelInputOf(capability.input),
    call: {
      authorize: async (context, raw) => {
        const parsed = capability.input.safeParse(raw);
        if (!parsed.success) return null;
        if (capability.authorize === undefined) return undefined;

        return await capability.authorize(context, parsed.data);
      },
      invoke: (context, raw) => invoke(capability, context, raw),
    },
  };
}
