import { capabilities } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { toolDefinitionOf } from "./wire";

const definitions = capabilities.map(toolDefinitionOf);

const parametersOf = (name: string) => {
  const tool = definitions.find((candidate) => candidate.function.name === name);
  if (tool === undefined) throw new Error(`${name} is not offered to the model`);

  return tool.function.parameters as {
    $schema?: string;
    required?: string[];
    properties?: Record<string, unknown>;
  };
};

describe("the definition the model reads", () => {
  it("offers each tool under a name the provider's grammar accepts", () => {
    const names = definitions.map((definition) => definition.function.name);

    expect(names).toContain("workspace_list");
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  it("is the schema the capability declares, limit for limit", () => {
    const parameters = parametersOf("canvas_create");
    const shapes = parameters.properties?.shapes as {
      minItems?: number;
      maxItems?: number;
      items?: { properties?: Record<string, { pattern?: string }> };
    };
    const json = JSON.stringify(parameters);

    expect(parameters.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(shapes.minItems).toBe(1);
    expect(shapes.maxItems).toBe(50);
    expect(shapes.items?.properties?.id?.pattern).toBe("^(shape:)?[A-Za-z0-9_-]{1,120}$");
    expect(json).toContain('"minLength"');
    expect(json).toContain('"exclusiveMinimum"');
    expect(json).toContain('"additionalProperties"');
  });

  it("still names every required field and every choice", () => {
    const create = parametersOf("canvas_create");
    const shapes = create.properties?.shapes as {
      items?: { required?: string[]; properties?: Record<string, { enum?: string[] }> };
    };

    expect(create.required).toEqual(["workspaceId", "shapes"]);
    expect(shapes.items?.required).toEqual(["type"]);
    expect(shapes.items?.properties?.type?.enum).toEqual([
      "geo",
      "text",
      "note",
      "arrow",
      "line",
      "draw",
    ]);
  });

  it("keeps the one hint a shape field cannot show", () => {
    const shapes = parametersOf("canvas_create").properties?.shapes as {
      items?: { properties?: Record<string, { description?: string }> };
    };

    expect(shapes.items?.properties?.text?.description).toBe("the text drawn on the shape");
    expect(shapes.items?.properties?.note?.description).toBe("a hidden annotation, never drawn");
  });
});
