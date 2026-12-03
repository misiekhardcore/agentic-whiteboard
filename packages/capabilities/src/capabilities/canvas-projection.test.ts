import { describe, expect, it } from "vitest";

import { capabilities } from "../registry";

const canvasTools = capabilities.filter((capability) => capability.name.startsWith("canvas."));

describe("the canvas tool projection", () => {
  it("projects exactly the ten verbs", () => {
    expect(canvasTools.map((capability) => capability.name).sort()).toEqual([
      "canvas.align",
      "canvas.create",
      "canvas.delete",
      "canvas.distribute",
      "canvas.label",
      "canvas.move",
      "canvas.place",
      "canvas.read",
      "canvas.stack",
      "canvas.update",
    ]);
  });

  it("never asks the model for the workspace or the replay key", () => {
    for (const capability of canvasTools) {
      const projected = JSON.stringify(capability.parameters);
      expect(projected).not.toContain("workspaceId");
      expect(projected).not.toContain("idempotencyKey");
    }
  });

  it("does the same for the two document writes the agent may call", () => {
    for (const name of ["doc.append", "doc.replace"]) {
      const capability = capabilities.find((candidate) => candidate.name === name);
      const projected = JSON.stringify(capability?.parameters);
      expect(projected).not.toContain("workspaceId");
      expect(projected).not.toContain("idempotencyKey");
    }
  });
});
