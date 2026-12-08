import { describe, expect, it } from "vitest";
import { z } from "zod";

import { agentCapabilities, approvalGatedCapabilities, capabilities } from "./registry";

type ShapeField = { description?: string; enum?: readonly string[] };

function schemaOf(name: string): Record<string, unknown> {
  const capability = capabilities.find((candidate) => candidate.name === name);
  if (capability?.modelSchema === undefined) throw new Error(`${name} is not a tool`);

  return z.toJSONSchema(capability.modelSchema, { io: "input" });
}

function shapePropertiesOf(name: string) {
  const parameters = schemaOf(name) as {
    properties?: { shapes?: { items?: { properties?: Record<string, ShapeField> } } };
  };

  return parameters.properties?.shapes?.items?.properties;
}

describe("the capability registry's tool projection", () => {
  it("declares a projection exactly for the capabilities the agent may call", () => {
    for (const capability of capabilities) {
      const projection = capability.tool;

      if (projection === undefined) {
        continue;
      }

      expect(capability.callers, capability.name).toContain("agent");

      expect(capability.modelSchema, capability.name).toBeDefined();
    }
  });

  it("exposes the document and canvas operations as the agent's tools", () => {
    const tools = capabilities.filter((capability) => capability.tool?.kind === "tool");

    expect(tools.map((capability) => capability.name)).toEqual([
      "doc.read",
      "doc.append",
      "doc.replace",
      "canvas.read",
      "canvas.create",
      "canvas.update",
      "canvas.delete",
      "canvas.label",
      "canvas.move",
      "canvas.place",
      "canvas.align",
      "canvas.stack",
      "canvas.distribute",
      "workspace.archive",
      "workspace.restore",
    ]);

    for (const tool of tools) {
      expect(tool.tool?.runSupplies, tool.name).toContain("workspaceId");
      if (tool.effect === "write" && !tool.name.startsWith("workspace.")) {
        expect(tool.tool?.runSupplies, tool.name).toContain("idempotencyKey");
      }
      expect(tool.callers).toContain("agent");
      expect(agentCapabilities).toContain(tool);
    }

    const reads = tools.filter((tool) => tool.effect === "read");
    expect(reads.map((tool) => tool.name)).toEqual(["doc.read", "canvas.read"]);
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

  it("keeps the projected tool block compact", () => {
    const chars = capabilities
      .filter((capability) => capability.tool?.kind === "tool")
      .map(
        (capability) =>
          JSON.stringify({
            name: capability.name,
            description: capability.description,
            parameters: schemaOf(capability.name),
          }).length,
      )
      .reduce((total, one) => total + one, 0);

    expect(chars).toBeLessThan(8_600);
  });

  it("says which shape field is drawn and which is hidden", () => {
    const shape = shapePropertiesOf("canvas.create");

    expect(shape?.text?.description).toBe("the text drawn on the shape");
    expect(shape?.note?.description).toBe("a hidden annotation, never drawn");
  });

  it("sends a field's limits with the schema the model reads", () => {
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
    const input = create?.input as unknown as {
      safeParse: (value: unknown) => { success: boolean };
    };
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

  it("never asks the model for the workspace or the replay key", () => {
    for (const capability of capabilities.filter(
      (candidate) =>
        candidate.name.startsWith("canvas.") ||
        candidate.name === "doc.append" ||
        candidate.name === "doc.replace",
    )) {
      const projected = JSON.stringify(schemaOf(capability.name));
      expect(projected).not.toContain("workspaceId");
      expect(projected).not.toContain("idempotencyKey");
    }
  });
});

describe("approval declarations", () => {
  it("gates every capability that declares an approval, and only those", () => {
    expect(approvalGatedCapabilities.map((capability) => capability.name)).toEqual([
      "workspace.archive",
    ]);

    for (const capability of approvalGatedCapabilities) {
      expect(capability.effect).toBe("write");
      expect(capability.callers).toContain("agent");
    }
  });

  it("declares no approval outside the two values", () => {
    for (const capability of capabilities) {
      if (capability.approval === undefined) continue;

      expect(["destructive", "always"], capability.name).toContain(capability.approval);
    }
  });
});
