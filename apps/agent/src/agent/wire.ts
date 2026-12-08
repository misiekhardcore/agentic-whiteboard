import type { ToolDefinition } from "@langchain/core/language_models/base";
import type { ModelSchema } from "@v2/capabilities";
import { z } from "zod";

export function wireNameOf(capabilityName: string): string {
  return capabilityName.replaceAll(".", "_");
}

export function capabilityNameOf(toolName: string): string {
  return toolName.replaceAll("_", ".");
}

export function toolDefinitionOf(capability: {
  name: string;
  description: string;
  modelSchema: ModelSchema;
}): ToolDefinition {
  return {
    type: "function",
    function: {
      name: wireNameOf(capability.name),
      description: capability.description,
      parameters: z.toJSONSchema(capability.modelSchema, { io: "input" }),
    },
  };
}
