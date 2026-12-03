import { createCanvasArrowBinding, createCanvasShape } from "@v2/contracts";
import type { CanvasContent, ContentOp } from "@v2/contracts";

export type CanvasFixture = {
  seedContent: CanvasContent;
  applyOps: ContentOp[];
  appliedShapeIds: string[];
  bindOps: ContentOp[];
  appliedBindingIds: string[];
  rebindOps: ContentOp[];
  repeatedShapeOps: ContentOp[];
  invalidOps: ContentOp[];
};

const actor = "user:user-1";

/**
 * The board the canvas tests start from: one geo shape, then a batch that
 * creates a text and a note shape and moves the seeded one. The ids are the
 * test's, not a counter, so a replay is a collision rather than a duplicate.
 */
export function canvasFixture(): CanvasFixture {
  const seeded = createCanvasShape({ id: "card-1", type: "geo" }, "user:seed");

  return {
    seedContent: { shapes: [seeded], bindings: [] },
    applyOps: [
      {
        kind: "create-shapes",
        payload: {
          shapes: [createCanvasShape({ id: "card-2", type: "text", x: 240 }, actor)],
        },
      },
      {
        kind: "create-shapes",
        payload: {
          shapes: [createCanvasShape({ id: "note-1", type: "note", x: 480 }, actor)],
        },
      },
      { kind: "update-shapes", payload: { shapes: [{ id: seeded.id, x: 40 }] } },
    ],
    appliedShapeIds: [seeded.id, "shape:card-2", "shape:note-1"],
    bindOps: [
      {
        kind: "create-shapes",
        payload: { shapes: [createCanvasShape({ id: "arrow-1", type: "arrow" }, actor)] },
      },
      {
        kind: "create-bindings",
        payload: {
          bindings: [createCanvasArrowBinding({ fromId: "arrow-1", toId: "card-1" })],
        },
      },
    ],
    appliedBindingIds: ["binding:arrow-1-end"],
    rebindOps: [
      {
        kind: "create-shapes",
        payload: { shapes: [createCanvasShape({ id: "card-2", type: "geo", x: 320 }, actor)] },
      },
      { kind: "delete-shapes", payload: { shapeIds: ["shape:card-1"] } },
      {
        kind: "create-bindings",
        payload: {
          bindings: [createCanvasArrowBinding({ fromId: "arrow-1", toId: "card-2" })],
        },
      },
    ],
    repeatedShapeOps: [
      {
        kind: "update-shapes",
        payload: {
          shapes: [
            { id: seeded.id, x: 1 },
            { id: seeded.id, x: 2 },
          ],
        },
      },
    ],
    invalidOps: [
      {
        kind: "create-shapes",
        payload: { shapes: [createCanvasShape({ id: "ok", type: "geo" }, actor)] },
      },
      { kind: "add-node", payload: { node: { id: "card-3" } } },
    ],
  };
}
