import type { Capability, Result } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";
import { invoke } from "./invoke";

/**
 * How a capability appears to the model. Only a capability the agent may call
 * declares one, and then it is either a tool or the reason it is withheld. A
 * capability only people may call declares nothing: its `callers` already say
 * the model cannot reach it.
 */
export type ToolProjection = {
  kind: "tool";
  /** Input fields the run fills in, so they are not the model's to guess. */
  runSupplies?: readonly string[];
};

/**
 * A capability's own call path, bound where its input type is known. The
 * registry holds capabilities with different inputs, so a lookup by name cannot
 * know which one it found; it reaches the handler through this seam instead of
 * casting the capability to a wider type. `invoke` still validates the raw
 * arguments against that capability's own schema.
 */
export type CapabilityCall = {
  /** `null` when the capability's `authorize` found nothing; otherwise its row. */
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
  parameters: Record<string, unknown> | null;
  call: CapabilityCall;
};

/** What an author writes; the derived fields are added at definition. */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "parameters" | "call"
>;

/**
 * The input the model fills in. A field the run supplies — the workspace the
 * turn was opened for — never reaches the schema the model is bound to, so it
 * cannot answer with an id it had to invent.
 */
function modelInputOf(capability: { input: unknown; tool?: ToolProjection }): z.ZodType {
  const supplied = capability.tool?.kind === "tool" ? (capability.tool.runSupplies ?? []) : [];
  if (supplied.length === 0) return capability.input as z.ZodType;

  // A capability projected as a tool validates an object; the fields it names
  // as run-supplied are taken from the caller's own schema slice.
  const shape = (capability.input as z.ZodObject<z.ZodRawShape>).shape;
  const kept: Record<string, (typeof shape)[string]> = {};

  for (const [field, fieldSchema] of Object.entries(shape)) {
    if (!supplied.includes(field)) kept[field] = fieldSchema;
  }

  return z.object(kept);
}

/**
 * Keys the model cannot use: the schema's own `$schema` pointer, the validator's
 * regular expressions and the numeric bounds a model has no way to reason
 * about. Every definition is re-sent on every model call, so a `pattern` that
 * only `invoke` can enforce is bytes spent for nothing — and the agent binds
 * exactly this JSON, so what is left here is what the model is charged for.
 * `input` keeps every limit: trimming is a projection, not a relaxation.
 */
const MODEL_FACING_NOISE = [
  "$schema",
  "pattern",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "default",
] as const;

function withoutNoise(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutNoise);
  if (node === null || typeof node !== "object") return node;

  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if ((MODEL_FACING_NOISE as readonly string[]).includes(key)) continue;
    kept[key] = withoutNoise(value);
  }

  return kept;
}

function modelParametersOf(capability: {
  input: unknown;
  tool?: ToolProjection;
}): Record<string, unknown> {
  return withoutNoise(z.toJSONSchema(modelInputOf(capability), { io: "input" })) as Record<
    string,
    unknown
  >;
}

/**
 * Identity at runtime, plus the derived facts a caller needs. The JSON schema
 * comes from the capability's own input schema, so the model's arguments and
 * the handler's validation cannot drift apart; the call path is bound here,
 * where the capability's input type is still known.
 */
export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  return {
    ...capability,
    parameters: capability.tool?.kind === "tool" ? modelParametersOf(capability) : null,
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
