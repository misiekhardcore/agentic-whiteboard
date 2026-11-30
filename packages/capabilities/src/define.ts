import type { Capability } from "@v2/contracts";
import { z } from "zod";

import type { CapabilityContext } from "./context";

/**
 * How a capability appears to the model. A capability is either a tool the
 * agent may call, or it says why it is not one; the registry test fails when it
 * declares neither, so a new operation cannot silently become invisible.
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

/**
 * Identity at runtime, plus the one derived fact a tool needs. The JSON schema
 * comes from the capability's own input schema, so the model's arguments and
 * the handler's validation cannot drift apart.
 */
export function defineCapability<Input, Output extends object, Resource = undefined>(
  capability: Omit<AppCapability<Input, Output, Resource>, "parameters">,
): AppCapability<Input, Output, Resource> {
  return {
    ...capability,
    parameters:
      capability.tool.kind === "tool" ? z.toJSONSchema(capability.input as z.ZodType) : null,
  };
}
