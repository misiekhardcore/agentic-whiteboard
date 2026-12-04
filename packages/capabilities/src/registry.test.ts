import { describe, expect, it } from "vitest";

import { agentCapabilities, approvalGatedCapabilities, capabilities } from "./registry";

describe("the capability registry's tool projection", () => {
  it("declares a projection exactly for the capabilities the agent may call", () => {
    for (const capability of capabilities) {
      const projection = capability.tool;

      if (projection === undefined) {
        // A capability without a tool projection may still be agent-callable;
        // it is simply not exposed as a tool.
        continue;
      }

      expect(capability.callers, capability.name).toContain("agent");

      expect(capability.parameters, capability.name).not.toBeNull();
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
        // The run stamps the replay key; the model never sees the field.
        // Archiving states a target, not an edit, so a replay is the same
        // archive twice and declares no key of its own.
        expect(tool.tool?.runSupplies, tool.name).toContain("idempotencyKey");
      }
      expect(tool.callers).toContain("agent");
      expect(agentCapabilities).toContain(tool);
    }

    const reads = tools.filter((tool) => tool.effect === "read");
    expect(reads.map((tool) => tool.name)).toEqual(["doc.read", "canvas.read"]);
  });

  it("sends one shape object per kind, not a six-branch union", () => {
    const create = capabilities.find((c) => c.name === "canvas.create");
    const parameters = create?.parameters as {
      properties?: { shapes?: { items?: Record<string, unknown> } };
    };
    const items = parameters.properties?.shapes?.items ?? {};
    const properties = items.properties as Record<string, { enum?: readonly string[] }> | undefined;

    // The six kinds share nearly every field; inlining one branch each is what
    // made the model's tool block large enough to crowd a small provider's
    // tokens-per-minute budget, so the shape is one object with a type enum.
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
    // Every model call re-sends these definitions, so growth here is a per-call
    // cost. The budget is a guard, not a target: it fails when a union or a
    // paragraph creeps back in, not when a new field is added deliberately.
    const chars = capabilities
      .filter((capability) => capability.tool?.kind === "tool")
      .map(
        (capability) =>
          JSON.stringify({
            name: capability.name,
            description: capability.description,
            parameters: capability.parameters,
          }).length,
      )
      .reduce((total, one) => total + one, 0);

    expect(chars).toBeLessThan(7_100);
  });

  it("says which shape field is drawn and which is hidden", () => {
    // `note` is an invisible annotation on tldraw's meta; a model asked for a
    // note that "says" something filled it and drew an empty shape. The two
    // fields say what they do where the model reads them.
    const create = capabilities.find((c) => c.name === "canvas.create");
    const shape = (
      create?.parameters as
        | {
            properties?: {
              shapes?: { items?: { properties?: Record<string, { description?: string }> } };
            };
          }
        | undefined
    )?.properties?.shapes?.items?.properties;

    expect(shape?.text?.description).toBe("the text drawn on the shape");
    expect(shape?.note?.description).toBe("a hidden annotation, never drawn");
  });

  it("keeps every limit in the capability and out of the model's schema", () => {
    // The model cannot use a numeric bound, and each definition rides on every
    // call; `invoke` still validates the schema that holds the limits.
    for (const tool of capabilities.filter((candidate) => candidate.tool?.kind === "tool")) {
      const projected = JSON.stringify(tool.parameters);
      for (const key of [
        "$schema",
        "pattern",
        "maxLength",
        "minLength",
        "maxItems",
        "minItems",
        "maximum",
        "minimum",
        "exclusiveMinimum",
        "exclusiveMaximum",
      ]) {
        expect(projected, `${tool.name} carries ${key}`).not.toContain(`"${key}"`);
      }
    }
  });

  it("describes a shape's opaque props without a recursive union", () => {
    // `props` is deliberately coarser than `z.json()`: a concrete JSON schema is
    // recursive, so it projects to a `$defs`/`$ref` union re-sent with every
    // tool definition on every call. `z.unknown()` admits more values but
    // projects to one short `additionalProperties: {}` line, and the room
    // normalises the record when it applies it.
    const projected = capabilities
      .filter((candidate) => candidate.name.startsWith("canvas."))
      .map((candidate) => JSON.stringify(candidate.parameters));

    for (const schema of projected) {
      expect(schema).not.toContain('"$defs"');
      expect(schema).not.toContain('"$ref"');
    }

    const update = capabilities.find((candidate) => candidate.name === "canvas.update");
    const props = (
      update?.parameters as
        | {
            properties?: {
              shapes?: { items?: { properties?: Record<string, unknown> } };
            };
          }
        | undefined
    )?.properties?.shapes?.items?.properties?.props;

    expect(props).toEqual({
      type: "object",
      propertyNames: { type: "string" },
      additionalProperties: {},
    });
  });

  it("still enforces the limits its schema no longer advertises", () => {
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
      const projected = JSON.stringify(capability.parameters);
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
      expect(capability.approvalCard).toBeDefined();
    }
  });

  it("declares no approval outside the two values", () => {
    for (const capability of capabilities) {
      if (capability.approval === undefined) continue;

      expect(["destructive", "always"], capability.name).toContain(capability.approval);
    }
  });
});
