import { capabilities } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { CATALOGUE_CHARS_BUDGET, toolWireOf } from "./wire";

const wire = capabilities.map(toolWireOf);

const parametersOf = (name: string) => {
  const tool = wire.find((candidate) => candidate.function.name === name);
  if (tool === undefined) throw new Error(`${name} is not on the wire`);

  return tool.function.parameters as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
};

describe("the catalogue the model reads", () => {
  it("fits one minute's share of a two-tool turn", () => {
    const characters = wire.reduce((total, tool) => total + JSON.stringify(tool).length, 0);

    expect(characters).toBeLessThanOrEqual(CATALOGUE_CHARS_BUDGET);
  });

  it("leaves out the limits only the capability validates", () => {
    const json = JSON.stringify(wire);

    for (const keyword of [
      "$schema",
      "additionalProperties",
      "maxLength",
      "maxItems",
      "minItems",
      "minLength",
      "exclusiveMinimum",
      "exclusiveMaximum",
      "pattern",
      "minimum",
      "maximum",
    ]) {
      expect(json, keyword).not.toContain(`"${keyword}"`);
    }
  });

  it("still names every required field and every choice", () => {
    const create = parametersOf("canvas.create");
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
    const shapes = parametersOf("canvas.create").properties?.shapes as {
      items?: { properties?: Record<string, { description?: string }> };
    };

    expect(shapes.items?.properties?.text?.description).toBe("the text drawn on the shape");
    expect(shapes.items?.properties?.note?.description).toBe("a hidden annotation, never drawn");
  });

  it("describes every tool in one short line", () => {
    for (const tool of wire) {
      const description = tool.function.description ?? "";

      expect(description.length, tool.function.name).toBeGreaterThan(0);
      expect(description.length, tool.function.name).toBeLessThanOrEqual(80);
      expect(description, tool.function.name).not.toContain("\n");
    }
  });
});
