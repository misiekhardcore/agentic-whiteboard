import type { Capability } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";

/**
 * How a capability appears to the model. Only a capability the agent may call
 * declares one, and then it is either a tool or the reason it is withheld. A
 * capability only people may call declares nothing: its `callers` already say
 * the model cannot reach it.
 */
export type ToolProjection =
  | {
      kind: "tool";
      /** Input fields the run fills in, so they are not the model's to guess. */
      runSupplies?: readonly string[];
    }
  | { kind: "not-a-tool"; reason: string };

export type AppCapability<Input, Output extends object, Resource> = Capability<
  CapabilityContext,
  Input,
  Output,
  Resource
> & {
  tool?: ToolProjection;
  parameters: Record<string, unknown> | null;
};

/** What an author writes; `parameters` is the one field derived at definition. */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "parameters"
>;

/**
 * The input the model fills in. A field the run supplies — the workspace the
 * turn was opened for — never reaches the schema the model is bound to, so it
 * cannot answer with an id it had to invent.
 */
export function modelInputOf(capability: { input: unknown; tool?: ToolProjection }): z.ZodType {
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
 * Identity at runtime, plus the one derived fact a tool needs. The JSON schema
 * comes from the capability's own input schema, so the model's arguments and
 * the handler's validation cannot drift apart.
 */
export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  // A capability the agent may call has to choose; a missing projection is a
  // mistake that fails at import rather than one the model silently cannot see.
  if (capability.tool === undefined && capability.callers.includes("agent")) {
    throw new Error(
      `${capability.name} is callable by the agent but declares no tool projection. ` +
        'Declare { kind: "tool" } to expose it, or { kind: "not-a-tool", reason } to say why not.',
    );
  }

  return {
    ...capability,
    parameters: capability.tool?.kind === "tool" ? z.toJSONSchema(modelInputOf(capability)) : null,
  };
}
