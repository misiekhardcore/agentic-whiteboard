import { describe, expect, it } from "vitest";

import {
  canvasBindingId,
  isCanvasAction,
  isCanvasContent,
  isCanvasGeo,
  sortCanvasShapes,
} from "./canvas";
import type { CanvasShape } from "./canvas";

function shape(id: string, index: string): CanvasShape {
  return {
    id: `shape:${id}`,
    typeName: "shape",
    type: "geo",
    x: 0,
    y: 0,
    rotation: 0,
    index,
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props: { w: 100, h: 100 },
  };
}

describe("canvas content", () => {
  it("reads full shape and binding records", () => {
    const content = {
      shapes: [shape("a", "a1")],
      bindings: [
        {
          id: "binding:arrow-1-end",
          typeName: "binding",
          type: "arrow",
          fromId: "shape:arrow-1",
          toId: "shape:a",
          meta: {},
          props: { terminal: "end" },
        },
      ],
    };

    expect(isCanvasContent(content)).toBe(true);
  });

  it("refuses a partial record", () => {
    expect(isCanvasContent({ shapes: [{ id: "shape:a" }], bindings: [] })).toBe(false);
  });

  it("keeps the board's z-order, breaking a tie on the id", () => {
    expect(
      sortCanvasShapes([shape("b", "a2"), shape("c", "a1"), shape("a", "a1")]).map(
        (current) => current.id,
      ),
    ).toEqual(["shape:a", "shape:c", "shape:b"]);
  });

  it("derives a binding id from the arrow and the end", () => {
    expect(canvasBindingId("shape:arrow-1", "end")).toBe("binding:arrow-1-end");
  });

  it("recognises canvas geos", () => {
    expect(isCanvasGeo("rectangle")).toBe(true);
    expect(isCanvasGeo("nope")).toBe(false);
  });

  it("recognises an empty canvas action", () => {
    expect(isCanvasAction({ actionId: "a-1", shapes: [], bindings: [], remove: [] })).toBe(true);
    expect(isCanvasAction({ actionId: "a-1" })).toBe(false);
  });
});
