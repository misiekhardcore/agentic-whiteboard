import { describe, expect, it } from "vitest";

import type { CanvasShape } from "./canvas";
import {
  alignShapes,
  CanvasIntentError,
  distributeShapes,
  labelShapes,
  moveShapes,
  placeShapes,
  stackShapes,
} from "./canvas-intent";

function shape(id: string, x: number, y: number, w: number, h: number, type = "geo"): CanvasShape {
  return {
    id: `shape:${id}`,
    typeName: "shape",
    type,
    x,
    y,
    rotation: 0,
    index: "a1",
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props: { w, h },
  };
}

const board = [shape("a", 0, 0, 100, 50), shape("b", 200, 100, 60, 40)];

function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof CanvasIntentError) return error.code;
    throw error;
  }
  throw new Error("Expected the intent to be refused");
}

describe("moving shapes", () => {
  it("returns absolute positions, never deltas", () => {
    expect(moveShapes(board, { dx: 20, dy: -10 })).toEqual([
      { id: "shape:a", x: 20, y: -10 },
      { id: "shape:b", x: 220, y: 90 },
    ]);
  });

  it("is stable when the absolute positions are applied twice", () => {
    const targets = moveShapes(board, { dx: 20, dy: -10 });
    const moved = board.map((current) => ({
      ...current,
      ...(targets.find((target) => target.id === current.id) ?? {}),
    }));

    expect(moveShapes(moved, { dx: 0, dy: 0 })).toEqual(targets);
  });

  it("accepts one shape", () => {
    expect(moveShapes(board.slice(0, 1), { dx: 5, dy: 5 })).toEqual([
      { id: "shape:a", x: 5, y: 5 },
    ]);
  });
});

describe("placing shapes", () => {
  it("puts the set's bounding box at the requested point", () => {
    expect(placeShapes(board, { x: 500, y: 300 })).toEqual([
      { id: "shape:a", x: 500, y: 300 },
      { id: "shape:b", x: 700, y: 400 },
    ]);
  });

  it("measures an arrow by its endpoints", () => {
    const arrow = shape("arrow", 0, 0, 0, 0, "arrow");
    arrow.props = { start: { x: 0, y: 0 }, end: { x: 10, y: 5 } };
    expect(placeShapes([arrow], { x: 0, y: 0 })).toEqual([{ id: "shape:arrow", x: 0, y: 0 }]);
  });
});

describe("labelling shapes", () => {
  it("sets the same text on each shape", () => {
    expect(labelShapes(board, { text: "Ship it" })).toEqual([
      { id: "shape:a", text: "Ship it" },
      { id: "shape:b", text: "Ship it" },
    ]);
  });
});

describe("aligning shapes", () => {
  it("aligns the set's left edges", () => {
    expect(alignShapes(board, { edge: "left" })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 0, y: 100 },
    ]);
  });

  it("aligns the set's right edges", () => {
    expect(alignShapes(board, { edge: "right" })).toEqual([
      { id: "shape:a", x: 160, y: 0 },
      { id: "shape:b", x: 200, y: 100 },
    ]);
  });

  it("centres the set horizontally", () => {
    expect(alignShapes(board, { edge: "center-horizontal" })).toEqual([
      { id: "shape:a", x: 80, y: 0 },
      { id: "shape:b", x: 100, y: 100 },
    ]);
  });

  it("aligns the set's bottom edges", () => {
    expect(alignShapes(board, { edge: "bottom" })).toEqual([
      { id: "shape:a", x: 0, y: 90 },
      { id: "shape:b", x: 200, y: 100 },
    ]);
  });

  it("aligns the set's top edges", () => {
    expect(alignShapes(board, { edge: "top" })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 200, y: 0 },
    ]);
  });

  it("centres the set vertically", () => {
    expect(alignShapes(board, { edge: "center-vertical" })).toEqual([
      { id: "shape:a", x: 0, y: 45 },
      { id: "shape:b", x: 200, y: 50 },
    ]);
  });

  it("refuses fewer than two shapes", () => {
    expect(refusal(() => alignShapes(board.slice(0, 1), { edge: "left" }))).toBe("too-few-shapes");
  });
});

describe("stacking shapes", () => {
  it("stacks a row from the set's left edge with the gap between boxes", () => {
    expect(stackShapes(board, { direction: "row", gap: 40 })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 140, y: 0 },
    ]);
  });

  it("stacks a column from the set's top edge with the gap between boxes", () => {
    expect(stackShapes(board, { direction: "column", gap: 10 })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 0, y: 60 },
    ]);
  });

  it("refuses fewer than two shapes", () => {
    expect(refusal(() => stackShapes(board.slice(0, 1), { direction: "row", gap: 0 }))).toBe(
      "too-few-shapes",
    );
  });
});

describe("distributing shapes", () => {
  it("spreads three shapes evenly along the horizontal axis", () => {
    const row = [
      shape("a", 0, 0, 100, 50),
      shape("b", 120, 0, 100, 50),
      shape("c", 180, 0, 100, 50),
    ];

    expect(distributeShapes(row, { axis: "horizontal" })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 90, y: 0 },
      { id: "shape:c", x: 180, y: 0 },
    ]);
  });

  it("spreads three shapes evenly along the vertical axis", () => {
    const column = [
      shape("a", 0, 0, 100, 50),
      shape("b", 0, 80, 100, 50),
      shape("c", 0, 150, 100, 50),
    ];

    expect(distributeShapes(column, { axis: "vertical" })).toEqual([
      { id: "shape:a", x: 0, y: 0 },
      { id: "shape:b", x: 0, y: 75 },
      { id: "shape:c", x: 0, y: 150 },
    ]);
  });

  it("refuses fewer than two shapes", () => {
    expect(refusal(() => distributeShapes(board.slice(0, 1), { axis: "horizontal" }))).toBe(
      "too-few-shapes",
    );
  });
});
