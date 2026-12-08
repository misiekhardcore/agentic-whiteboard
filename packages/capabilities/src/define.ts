import type { Capability, Result } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";
import { invoke } from "./invoke";

export type ToolSuppliedField = "workspaceId" | "idempotencyKey";

export type ToolProjection = {
  kind: "tool";
  runSupplies?: readonly ToolSuppliedField[];
};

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
  tool?: ToolProjection;
  modelSchema?: ModelSchema;
  call: CapabilityCall;
};

export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "modelSchema" | "call"
>;

function modelInputOf(capability: { input: unknown; tool?: ToolProjection }): ModelSchema {
  const input = capability.input as ModelSchema;
  const supplied = new Set<string>(
    capability.tool?.kind === "tool" ? (capability.tool.runSupplies ?? []) : [],
  );
  if (supplied.size === 0) return input;

  const shape = input.shape;
  const kept: Record<string, (typeof shape)[string]> = {};

  for (const [field, fieldSchema] of Object.entries(shape)) {
    if (!supplied.has(field)) kept[field] = fieldSchema;
  }

  return z.object(kept);
}

export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  const modelSchema = capability.tool?.kind === "tool" ? modelInputOf(capability) : undefined;

  return {
    ...capability,
    ...(modelSchema === undefined ? {} : { modelSchema }),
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
