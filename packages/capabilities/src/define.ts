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
  { kind: "tool"; name: string; description: string } | { kind: "not-a-tool"; reason: string };

export type AppCapability<Input, Output extends object, Resource> = Capability<
  CapabilityContext,
  Input,
  Output,
  Resource
> & {
  /** Absent when only people may call it; the agent has no catalog entry to hide. */
  tool?: ToolProjection;
  /** The model-facing JSON schema, derived from the same input schema. */
  parameters: Record<string, unknown> | null;
};

/** What an author writes; `parameters` is the one field derived at definition. */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "parameters"
>;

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
    parameters:
      capability.tool?.kind === "tool" ? z.toJSONSchema(capability.input as z.ZodType) : null,
  };
}
