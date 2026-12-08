import type { ToolDefinition } from "@langchain/core/language_models/base";
import type { ModelSchema } from "@v2/capabilities";
import { z } from "zod";

export const CATALOGUE_CHARS_BUDGET = 10_000;

const VALIDATOR_ONLY: ReadonlySet<string> = new Set([
  "$schema",
  "additionalProperties",
  "maxItems",
  "maxLength",
  "maximum",
  "minItems",
  "minLength",
  "minimum",
  "exclusiveMaximum",
  "exclusiveMinimum",
  "multipleOf",
  "pattern",
  "uniqueItems",
]);

type JsonObject = Record<string, unknown>;

function withoutValidatorOnly(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutValidatorOnly);
  if (typeof node !== "object" || node === null) return node;

  const kept: JsonObject = {};
  for (const [key, value] of Object.entries(node as JsonObject)) {
    if (VALIDATOR_ONLY.has(key)) continue;
    kept[key] = withoutValidatorOnly(value);
  }

  return kept;
}

export function toolWireOf(capability: {
  name: string;
  description: string;
  modelSchema: ModelSchema;
}): ToolDefinition {
  return {
    type: "function",
    function: {
      name: capability.name,
      description: capability.description,
      parameters: withoutValidatorOnly(
        z.toJSONSchema(capability.modelSchema, { io: "input" }),
      ) as JsonObject,
    },
  };
}
