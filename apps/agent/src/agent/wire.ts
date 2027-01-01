import type { ToolDefinition } from "@langchain/core/language_models/base";
import { capabilities } from "@v2/capabilities";
import type { ModelSchema } from "@v2/capabilities";
import { z } from "zod";

import { updatePlanTool } from "./plan";
import type { ToolResult } from "./tools";

export type ToolSpec = {
  name: string;
  description: string;
  modelSchema: ModelSchema;
  instructions?: string;
};

export type InternalTool = ToolSpec & {
  run(args: unknown): ToolResult;
};

export const internalTools: InternalTool[] = [updatePlanTool];

export function internalToolNamed(name: string): InternalTool | undefined {
  return internalTools.find((tool) => tool.name === name);
}

export function internalToolInstructions(): string[] {
  return internalTools.flatMap((tool) =>
    tool.instructions === undefined ? [] : [tool.instructions],
  );
}

export const toolSpecs: ToolSpec[] = [...capabilities, ...internalTools];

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
