import type { Capability, Result } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";
import type { HumanOnlyReason } from "./human-only";
import { invoke } from "./invoke";

/**
 * How a capability appears to the model. A capability the agent may call
 * declares a tool; one it may not call declares a guidance record or a
 * human-only reason. Silence is not an outcome: `agent-surface.test.ts`
 * enumerates the registry and fails unless every capability declares one.
 */
/** A field the run supplies, so the model is never asked for it. */
export type ToolSuppliedField = "workspaceId" | "idempotencyKey";

export type ToolProjection = {
  kind: "tool";
  /** Input fields the run fills in, so they are not the model's to guess. */
  runSupplies?: readonly ToolSuppliedField[];
};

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
  tool?: ToolProjection;
  /** The schema the model is bound to; absent for a capability that is no tool. */
  modelSchema?: ModelSchema;
  call: CapabilityCall;
};

/**
 * What an author writes; the derived fields are added at definition. The
 * human-only reason is narrowed to the recorded keys, so a new exclusion must
 * name its reason in `human-only.ts` rather than invent one here.
 */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "modelSchema" | "call" | "humanOnly"
> & {
  humanOnly?: { reason: HumanOnlyReason };
};

/**
 * The input the model fills in: the capability's own schema, minus the fields
 * the run supplies. A field the run fills in — the workspace the turn was
 * opened for — is not the model's to guess, so it is not in the schema the
 * model is bound to. Every limit stays: the schema the model reads is the one
 * `invoke` validates, and LangChain sends it as it stands.
 */
function modelInputOf(capability: { input: unknown; tool?: ToolProjection }): ModelSchema {
  // `InputSchema` is structural so `@v2/contracts` stays dependency-free, which
  // is why the one Zod object a tool needs is named here.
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

/**
 * Identity at runtime, plus the derived facts a caller needs. The model's
 * schema comes from the capability's own input schema, so the model's arguments
 * and the handler's validation cannot drift apart; the call path is bound here,
 * where the capability's input type is still known.
 */
export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  // Present only for a capability that is a tool, and by omission rather than
  // `null`: one fact, one representation.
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
