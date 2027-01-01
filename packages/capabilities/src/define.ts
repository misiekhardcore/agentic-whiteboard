import type { Capability, InputSchema, Result } from "@v2/contracts";
import { z } from "zod";

import type { ReadyContext } from "./absent-ports";
import type { Authorization } from "./authorize";
import { authorizeCall } from "./authorize";
import type { CapabilityContext } from "./context";
import { invoke } from "./invoke";

export const RUN_SUPPLIED_FIELDS = ["idempotencyKey"] as const;

export type RunSuppliedField = (typeof RUN_SUPPLIED_FIELDS)[number];

const runSupplied: ReadonlySet<string> = new Set(RUN_SUPPLIED_FIELDS);

export type ModelSchema = z.ZodObject<z.ZodRawShape>;

export type CapabilityCall = {
  authorize(context: CapabilityContext, raw: unknown): Promise<Authorization>;
  invoke(context: CapabilityContext, input: unknown): Promise<Result>;
};

export type AppCapability<Input, Output extends Record<string, unknown>, Resource> = Capability<
  ReadyContext,
  Input,
  Output,
  Resource
> & {
  modelSchema: ModelSchema;
  call: CapabilityCall;
};

export type CapabilityDefinition<Input, Output extends Record<string, unknown>, Resource> = Omit<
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

type FamilyDefinition<Input, Output extends Record<string, unknown>, Resource> = Omit<
  CapabilityDefinition<Input, Output, Resource>,
  "surface"
>;

export function defineDocCapability<
  Input,
  Output extends Record<string, unknown>,
  Resource = undefined,
>(capability: FamilyDefinition<Input, Output, Resource>): AppCapability<Input, Output, Resource> {
  return defineCapability({ ...capability, surface: "DOC" });
}

export function defineCanvasCapability<
  Input,
  Output extends Record<string, unknown>,
  Resource = undefined,
>(capability: FamilyDefinition<Input, Output, Resource>): AppCapability<Input, Output, Resource> {
  return defineCapability({ ...capability, surface: "CANVAS" });
}

export function defineCapability<
  Input,
  Output extends Record<string, unknown>,
  Resource = undefined,
>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  return {
    ...capability,
    modelSchema: modelInputOf(capability.input),
    call: {
      authorize: (context, raw) => authorizeCall(capability, context, raw),
      invoke: (context, input) => invoke(capability, context, input),
    },
  };
}
