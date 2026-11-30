import type { Caller, Capability } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";

/**
 * How a capability appears to the model. A capability is either a tool the
 * agent may call, or it says why it is not one. A capability only people can
 * call is not a tool by construction, so its projection is derived from
 * `callers`; one the agent may call has to state the projection itself, so the
 * registry test can tell a decision from an omission.
 */
export type ToolProjection =
  { kind: "tool"; name: string; description: string } | { kind: "not-a-tool"; reason: string };

export type AppCapability<Input, Output extends object, Resource> = Capability<
  CapabilityContext,
  Input,
  Output,
  Resource
> & {
  tool: ToolProjection;
  /** The model-facing JSON schema, derived from the same input schema. */
  parameters: Record<string, unknown> | null;
};

/** What an author writes; `tool` is left out when the callers already decide it. */
export type CapabilityDefinition<Input, Output extends object, Resource> = Omit<
  AppCapability<Input, Output, Resource>,
  "parameters" | "tool"
> & { tool?: ToolProjection };

/**
 * Identity at runtime, plus the one derived fact a tool needs. The JSON schema
 * comes from the capability's own input schema, so the model's arguments and
 * the handler's validation cannot drift apart.
 */
export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: CapabilityDefinition<Input, Output, Resource>,
): AppCapability<Input, Output, Resource> {
  const tool = capability.tool ?? implicitProjection(capability);

  return {
    ...capability,
    tool,
    parameters: tool.kind === "tool" ? z.toJSONSchema(capability.input as z.ZodType) : null,
  };
}

/**
 * A capability no agent may call is not a tool, because its callers say so.
 * One the agent may call has to choose; a missing projection is a mistake that
 * fails at import rather than a capability the model silently cannot see.
 */
function implicitProjection(capability: {
  name: string;
  callers: readonly Caller[];
}): ToolProjection {
  if (capability.callers.includes("agent")) {
    throw new Error(
      `${capability.name} is callable by the agent but declares no tool projection. ` +
        'Declare { kind: "tool" } to expose it, or { kind: "not-a-tool", reason } to say why not.',
    );
  }

  return { kind: "not-a-tool", reason: "People only: the agent is not a caller." };
}
