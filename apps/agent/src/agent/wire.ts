import type { ToolDefinition } from "@langchain/core/language_models/base";
import { capabilities } from "@v2/capabilities";
import type { ModelSchema } from "@v2/capabilities";
import { z } from "zod";

import { updatePlanTool } from "./plan";

export type ToolSpec = {
  name: string;
  description: string;
  modelSchema: ModelSchema;
};

export const toolSpecs: ToolSpec[] = [...capabilities, updatePlanTool];

export function toolDefinitionOf(spec: ToolSpec): ToolDefinition {
  return {
    type: "function",
    function: {
      name: spec.name,
      description: spec.description,
      parameters: z.toJSONSchema(spec.modelSchema, { io: "input" }),
    },
  };
}

export function toolDefinitions(): ToolDefinition[] {
  return toolSpecs.map(toolDefinitionOf);
}
