import { describe, expect, it } from "vitest";

import type { AppCapability } from "../define";
import { invoke } from "../invoke";
import { contextFor } from "../test-support/canvas-context";
import { createCanvasPort } from "../test-support/canvas-port";

import { canvasAlign } from "./canvas-align";
import { canvasCreate } from "./canvas-create";
import { canvasDelete } from "./canvas-delete";
import { canvasDistribute } from "./canvas-distribute";
import { canvasLabel } from "./canvas-label";
import { canvasMove } from "./canvas-move";
import { canvasPlace } from "./canvas-place";
import { canvasStack } from "./canvas-stack";
import { canvasUpdate } from "./canvas-update";

/**
 * Every write verb is one intent over the same port: the capability's job is
 * the payload it sends and the result it maps, so that is what these assert.
 */
const verbs = [
  {
    name: "canvas.create",
    capability: canvasCreate,
    input: { shapes: [{ type: "note", id: "card-1", text: "Hi" }] },
    op: { kind: "create", payload: { shapes: [{ type: "note", id: "card-1", text: "Hi" }] } },
  },
  {
    name: "canvas.update",
    capability: canvasUpdate,
    input: { shapes: [{ id: "card-1", x: 40 }] },
    op: { kind: "update", payload: { shapes: [{ id: "card-1", x: 40 }] } },
  },
  {
    name: "canvas.delete",
    capability: canvasDelete,
    input: { ids: ["card-1"] },
    op: { kind: "delete", payload: { ids: ["card-1"] } },
  },
  {
    name: "canvas.label",
    capability: canvasLabel,
    input: { ids: ["card-1", "card-2"], text: "Ship it" },
    op: { kind: "label", payload: { ids: ["card-1", "card-2"], text: "Ship it" } },
  },
  {
    name: "canvas.move",
    capability: canvasMove,
    input: { ids: ["card-1"], dx: 20, dy: -10 },
    op: { kind: "move", payload: { ids: ["card-1"], dx: 20, dy: -10 } },
  },
  {
    name: "canvas.place",
    capability: canvasPlace,
    input: { ids: ["card-1"], x: 500, y: 300 },
    op: { kind: "place", payload: { ids: ["card-1"], x: 500, y: 300 } },
  },
  {
    name: "canvas.align",
    capability: canvasAlign,
    input: { ids: ["card-1", "card-2"], edge: "left" },
    op: { kind: "align", payload: { ids: ["card-1", "card-2"], edge: "left" } },
  },
  {
    name: "canvas.stack",
    capability: canvasStack,
    input: { ids: ["card-1", "card-2"], direction: "row", gap: 24 },
    op: { kind: "stack", payload: { ids: ["card-1", "card-2"], direction: "row", gap: 24 } },
  },
  {
    name: "canvas.distribute",
    capability: canvasDistribute,
    input: { ids: ["card-1", "card-2"], axis: "horizontal" },
    op: { kind: "distribute", payload: { ids: ["card-1", "card-2"], axis: "horizontal" } },
  },
] as const;

describe.each(verbs)("$name", ({ capability, input, op }) => {
  it("sends one verb payload to the canvas room", async () => {
    const canvas = createCanvasPort();

    const result = await invoke(
      capability as AppCapability<unknown, Record<string, unknown>, unknown>,
      contextFor(canvas.port),
      { workspaceId: "ws-run", idempotencyKey: "op-1", ...input },
    );

    expect(result.ok).toBe(true);
    expect(canvas.calls).toHaveLength(1);
    expect(canvas.calls[0]).toMatchObject({
      room: { kind: "canvas", id: "ws-run", accountId: "account-1" },
      idempotencyKey: "op-1",
      mode: "auto",
      ops: [op],
    });
  });

  it("refuses an archived workspace before it reaches the room", async () => {
    const canvas = createCanvasPort();

    const result = await invoke(
      capability as AppCapability<unknown, Record<string, unknown>, unknown>,
      contextFor(canvas.port, { archived: true }),
      { workspaceId: "ws-run", idempotencyKey: "op-1", ...input },
    );

    expect(result).toMatchObject({ ok: false, code: "read-only" });
    expect(canvas.calls).toHaveLength(0);
  });
});
