import type { Capability, Result } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";
import { invoke } from "./invoke";

/**
 * The fields a run fills in, in every capability that names one: the workspace
 * the turn was opened for, and the replay key stamped from the run and the call.
 * The names are one convention rather than a declaration per capability, so the
 * model is never asked for either and a new capability needs no projection.
 */
export const RUN_SUPPLIED_FIELDS = ["workspaceId", "idempotencyKey"] as const;

export type RunSuppliedField = (typeof RUN_SUPPLIED_FIELDS)[number];

const runSupplied: ReadonlySet<string> = new Set(RUN_SUPPLIED_FIELDS);

/** The schema the model is bound to: the capability's own input, minus run fields. */
export type ModelSchema = z.ZodObject<z.ZodRawShape>;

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
  /** The schema the model is bound to; every capability has one. */
  modelSchema: ModelSchema;
  call: CapabilityCall;
};

/** What an author writes; the derived fields are added at definition. */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "modelSchema" | "call"
>;

/**
 * The input the model fills in: the capability's own schema, minus the fields
 * the run fills in. A field the run fills in — the workspace the turn was opened
 * for, the replay key — is not the model's to guess, so it is not in the schema
 * the model is bound to. Every limit stays: the schema the model reads is the
 * one `invoke` validates, and LangChain sends it as it stands.
 */
function modelInputOf(input: unknown): ModelSchema {
  // `InputSchema` is structural so `@v2/contracts` stays dependency-free, which
  // is why the one Zod object a tool needs is named here.
  const schema = input as ModelSchema;
  const kept: Record<string, (typeof schema.shape)[string]> = {};

  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    if (!runSupplied.has(field)) kept[field] = fieldSchema;
  }

  return z.object(kept);
}

/**
 * Identity at runtime, plus the derived facts a caller needs. The model's
 * schema comes from the capability's own input schema, so the model's arguments
 * and the handler's validation cannot drift apart; the call path is bound here,
 * where the capability's input type is still known.
 */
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
