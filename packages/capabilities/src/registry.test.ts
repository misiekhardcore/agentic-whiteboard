import { describe, expect, it } from "vitest";
import { z } from "zod";

import { PORT_NAMES } from "./ports";
import { approvalGatedCapabilities, capabilities } from "./registry";

type ShapeField = { description?: string; enum?: readonly string[] };

function schemaOf(name: string): Record<string, unknown> {
  const capability = capabilities.find((candidate) => candidate.name === name);
  if (capability === undefined) throw new Error(`${name} is not registered`);

  return z.toJSONSchema(capability.modelSchema, { io: "input" });
}

function shapePropertiesOf(name: string) {
  const parameters = schemaOf(name) as {
    properties?: { shapes?: { items?: { properties?: Record<string, ShapeField> } } };
  };

  return parameters.properties?.shapes?.items?.properties;
}

describe("the capability registry's tool projection", () => {
  it("binds the model to every capability in the registry", () => {
    expect(capabilities.length).toBeGreaterThan(0);

    for (const capability of capabilities) {
      expect(capability.modelSchema, capability.name).toBeDefined();
    }
  });

  it("asks the model for the workspace a tool acts on, and never for the replay key", () => {
    const docRead = capabilities.find((capability) => capability.name === "doc.read");
    expect(docRead?.modelSchema.shape).toHaveProperty("workspaceId");

    for (const capability of capabilities) {
      const projected = JSON.stringify(schemaOf(capability.name));
      expect(projected, capability.name).not.toContain("idempotencyKey");
    }
  });

  it("sends one shape object per kind, not a six-branch union", () => {
    const parameters = schemaOf("canvas.create") as {
      properties?: { shapes?: { items?: Record<string, unknown> } };
    };
    const items = parameters.properties?.shapes?.items ?? {};
    const properties = items.properties as Record<string, { enum?: readonly string[] }> | undefined;

    expect(items).not.toHaveProperty("anyOf");
    expect(items).not.toHaveProperty("oneOf");
    expect(items.type).toBe("object");
    expect(properties?.type?.enum).toEqual(["geo", "text", "note", "arrow", "line", "draw"]);
    expect(Object.keys(properties ?? {})).toEqual(
      expect.arrayContaining([
        "id",
        "x",
        "y",
        "geo",
        "text",
        "fromId",
        "toId",
        "points",
        "segments",
      ]),
    );
  });

  it("says which shape field is drawn and which is hidden", () => {
    const shape = shapePropertiesOf("canvas.create");

    expect(shape?.text?.description).toBe("the text drawn on the shape");
    expect(shape?.note?.description).toBe("a hidden annotation, never drawn");
  });

  it("keeps a field's limits in the schema the capability validates", () => {
    const create = JSON.stringify(schemaOf("canvas.create"));

    expect(create).toContain('"maxLength":10000');
    expect(create).toContain('"maxItems":50');
    expect(create).toContain('"pattern"');
  });

  it("describes a shape's opaque props without a recursive union", () => {
    const projected = capabilities
      .filter((candidate) => candidate.name.startsWith("canvas."))
      .map((candidate) => JSON.stringify(schemaOf(candidate.name)));

    for (const schema of projected) {
      expect(schema).not.toContain('"$defs"');
      expect(schema).not.toContain('"$ref"');
    }

    const parameters = schemaOf("canvas.update") as {
      properties?: { shapes?: { items?: { properties?: Record<string, unknown> } } };
    };
    const props = parameters.properties?.shapes?.items?.properties?.props;

    expect(props).toEqual({
      type: "object",
      propertyNames: { type: "string" },
      additionalProperties: {},
    });
  });

  it("still enforces the limits its schema advertises", () => {
    const create = capabilities.find((candidate) => candidate.name === "canvas.create");
    if (create === undefined) throw new Error("canvas.create is not registered");

    const input = create.input;
    const base = { workspaceId: "ws_demo", idempotencyKey: "run-1-call-1" };

    expect(
      input.safeParse({ ...base, shapes: [{ type: "note", text: "x".repeat(10_001) }] }).success,
    ).toBe(false);
    expect(
      input.safeParse({ ...base, shapes: Array.from({ length: 51 }, () => ({ type: "note" })) })
        .success,
    ).toBe(false);
    expect(input.safeParse({ ...base, shapes: [{ type: "note", text: "ok" }] }).success).toBe(true);
  });
});

describe("the ports a capability names", () => {
  it("names known ports and never the same one twice", () => {
    for (const capability of capabilities) {
      expect(capability.ports.length, capability.name).toBeGreaterThan(0);
      expect(new Set(capability.ports).size, capability.name).toBe(capability.ports.length);

      for (const port of capability.ports) {
        expect(PORT_NAMES, capability.name).toContain(port);
      }
    }
  });
});

describe("approval declarations", () => {
  it("gates every capability that declares an approval, and only those", () => {
    expect(approvalGatedCapabilities.map((capability) => capability.name)).toEqual([
      "workspace.archive",
      "workspace.delete",
    ]);

    for (const capability of approvalGatedCapabilities) {
      expect(capability.changes, capability.name).toBeDefined();
    }
  });

  it("declares no approval outside the two values", () => {
    for (const capability of capabilities) {
      if (capability.approval === undefined) continue;

      expect(["destructive", "always"], capability.name).toContain(capability.approval);
    }
  });
});
