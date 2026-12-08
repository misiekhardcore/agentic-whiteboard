import type { ToolDefinition } from "@langchain/core/language_models/base";
import type { ModelSchema } from "@v2/capabilities";
import { z } from "zod";

export function toolDefinitionOf(capability: {
  name: string;
  description: string;
  modelSchema: ModelSchema;
}): ToolDefinition {
  return {
    type: "function",
    function: {
      name: capability.name,
      description: capability.description,
      parameters: z.toJSONSchema(capability.modelSchema, { io: "input" }),
    },
  };
}
