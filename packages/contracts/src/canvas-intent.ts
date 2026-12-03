import type { CanvasShape, CanvasBindingTerminal } from "./canvas";
import type { JsonValue } from "./json";

/**
 * What a model sends and what a read answers: focused shapes, one intent per
 * action. There is no second editor in the vocabulary; the room builds the
 * tldraw records from these.
 */

type FocusedBase = {
  /** The id the model chose, or nothing so the room mints a `shape:` id. */
  id?: string;
  x?: number;
  y?: number;
  /** Why the shape exists, carried on its record. */
  note?: string;
};

export type FocusedGeoShape = FocusedBase & {
  type: "geo";
  w?: number;
  h?: number;
  geo?: "rectangle" | "ellipse" | "triangle" | "diamond" | "cloud" | "star" | "oval";
  text?: string;
  color?: string;
};

export type FocusedTextShape = FocusedBase & {
  type: "text";
  w?: number;
  text: string;
  color?: string;
};

export type FocusedNoteShape = FocusedBase & {
  type: "note";
  text?: string;
  color?: string;
};

export type FocusedArrowShape = FocusedBase & {
  type: "arrow";
  /** The shape the arrow starts on; the arrow's binding follows from it. */
  fromId?: string;
  /** The shape the arrow ends on. */
  toId?: string;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  text?: string;
  color?: string;
};

export type FocusedLineShape = FocusedBase & {
  type: "line";
  points?: { x: number; y: number }[];
  color?: string;
};

export type FocusedDrawShape = FocusedBase & {
  type: "draw";
  segments?: { points: { x: number; y: number }[] }[];
  color?: string;
};

/** A record whose type this build does not focus; a read reports it whole. */
export type FocusedUnknownShape = {
  type: "unknown";
  id: string;
  record: CanvasShape;
};

export type FocusedShape =
  | FocusedGeoShape
  | FocusedTextShape
  | FocusedNoteShape
  | FocusedArrowShape
  | FocusedLineShape
  | FocusedDrawShape;

export type FocusedShapeOrUnknown = FocusedShape | FocusedUnknownShape;

/** What an update names: the record id and the fields it changes. */
export type FocusedShapeUpdate = {
  id: string;
  x?: number;
  y?: number;
  rotation?: number;
  isLocked?: boolean;
  opacity?: number;
  props?: Record<string, JsonValue>;
};

export type CanvasAlignEdge =
  "left" | "right" | "top" | "bottom" | "center-horizontal" | "center-vertical";

export type CanvasStackDirection = "row" | "column";
export type CanvasDistributeAxis = "horizontal" | "vertical";

/** One verb payload; `kind` names the verb, so a verb is one shape of body. */
export type CanvasVerbPayload =
  | { kind: "create"; shapes: FocusedShape[] }
  | { kind: "update"; shapes: FocusedShapeUpdate[] }
  | { kind: "delete"; ids: string[] }
  | { kind: "read" }
  | { kind: "label"; ids: string[]; text: string }
  | { kind: "move"; ids: string[]; dx: number; dy: number }
  | { kind: "place"; ids: string[]; x: number; y: number }
  | { kind: "align"; ids: string[]; edge: CanvasAlignEdge }
  | { kind: "stack"; ids: string[]; direction: CanvasStackDirection; gap: number }
  | { kind: "distribute"; ids: string[]; axis: CanvasDistributeAxis };

export const CANVAS_VERBS = [
  "create",
  "update",
  "delete",
  "read",
  "label",
  "move",
  "place",
  "align",
  "stack",
  "distribute",
] as const;

export type CanvasVerb = (typeof CANVAS_VERBS)[number];

export type CanvasIntentErrorCode = "too-few-shapes" | "missing-shape";

export class CanvasIntentError extends Error {
  readonly code: CanvasIntentErrorCode;

  constructor(code: CanvasIntentErrorCode, message: string) {
    super(message);
    this.name = "CanvasIntentError";
    this.code = code;
  }
}

/** One shape's absolute position: what every verb answers, never a delta. */
export type CanvasPosition = { id: string; x: number; y: number };

export type CanvasLabel = { id: string; text: string };

type Box = { x: number; y: number; w: number; h: number };

/** tldraw's default footprint, used only when a record declares no width. */
function footprint(shape: CanvasShape): { w: number; h: number } {
  const w = typeof shape.props.w === "number" ? shape.props.w : null;
  const h = typeof shape.props.h === "number" ? shape.props.h : null;

  if (shape.type === "note") return { w: w ?? 200, h: h ?? 200 };
  if (shape.type === "text") return { w: w ?? 200, h: h ?? 40 };
  if (shape.type === "frame") return { w: w ?? 320, h: h ?? 180 };
  if (shape.type === "arrow") {
    const start = isPoint(shape.props.start) ? shape.props.start : { x: 0, y: 0 };
    const end = isPoint(shape.props.end) ? shape.props.end : { x: 2, y: 0 };
    return { w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
  }

  return { w: w ?? 100, h: h ?? 100 };
}

function isPoint(value: unknown): value is { x: number; y: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { x?: unknown }).x === "number" &&
    typeof (value as { y?: unknown }).y === "number"
  );
}

function boxOf(shape: CanvasShape): Box {
  const size = footprint(shape);
  return { x: shape.x, y: shape.y, ...size };
}

/** The box around every shape in the set. */
export function canvasBounds(shapes: readonly CanvasShape[]): Box {
  if (shapes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };

  const boxes = shapes.map(boxOf);
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));

  return { x, y, w: right - x, h: bottom - y };
}

function requireTwo(shapes: readonly CanvasShape[], verb: string): void {
  if (shapes.length < 2) {
    throw new CanvasIntentError("too-few-shapes", `${verb} needs at least two shapes.`);
  }
}

function positionsOf(
  shapes: readonly CanvasShape[],
  next: (box: Box) => { x: number; y: number },
): CanvasPosition[] {
  return shapes.map((shape) => ({ id: shape.id, ...next(boxOf(shape)) }));
}

/** Move the set by a delta, answered as the positions it lands on. */
export function moveShapes(
  shapes: readonly CanvasShape[],
  input: { dx: number; dy: number },
): CanvasPosition[] {
  return shapes.map((shape) => ({ id: shape.id, x: shape.x + input.dx, y: shape.y + input.dy }));
}

/** Move the set so its bounding box sits at the requested point. */
export function placeShapes(
  shapes: readonly CanvasShape[],
  input: { x: number; y: number },
): CanvasPosition[] {
  const bounds = canvasBounds(shapes);
  return positionsOf(shapes, (box) => ({
    x: input.x + (box.x - bounds.x),
    y: input.y + (box.y - bounds.y),
  }));
}

/** Set the same text on each shape. */
export function labelShapes(
  shapes: readonly CanvasShape[],
  input: { text: string },
): CanvasLabel[] {
  return shapes.map((shape) => ({ id: shape.id, text: input.text }));
}

/** Align every shape against the set's own bounding box. */
export function alignShapes(
  shapes: readonly CanvasShape[],
  input: { edge: CanvasAlignEdge },
): CanvasPosition[] {
  requireTwo(shapes, "align");
  const bounds = canvasBounds(shapes);

  return positionsOf(shapes, (box) => {
    switch (input.edge) {
      case "left":
        return { x: bounds.x, y: box.y };
      case "right":
        return { x: bounds.x + bounds.w - box.w, y: box.y };
      case "top":
        return { x: box.x, y: bounds.y };
      case "bottom":
        return { x: box.x, y: bounds.y + bounds.h - box.h };
      case "center-horizontal":
        return { x: bounds.x + (bounds.w - box.w) / 2, y: box.y };
      case "center-vertical":
        return { x: box.x, y: bounds.y + (bounds.h - box.h) / 2 };
    }
  });
}

/** Lay the set out in a row or a column, from its own top-left corner. */
export function stackShapes(
  shapes: readonly CanvasShape[],
  input: { direction: CanvasStackDirection; gap: number },
): CanvasPosition[] {
  requireTwo(shapes, "stack");
  const bounds = canvasBounds(shapes);
  let cursor = input.direction === "row" ? bounds.x : bounds.y;

  return shapes.map((shape) => {
    const box = boxOf(shape);
    const next =
      input.direction === "row" ? { x: cursor, y: bounds.y } : { x: bounds.x, y: cursor };
    cursor += (input.direction === "row" ? box.w : box.h) + input.gap;
    return { id: shape.id, ...next };
  });
}

/** Spread the set's shapes so the gaps between them are equal. */
export function distributeShapes(
  shapes: readonly CanvasShape[],
  input: { axis: CanvasDistributeAxis },
): CanvasPosition[] {
  requireTwo(shapes, "distribute");
  const horizontal = input.axis === "horizontal";
  const ordered = [...shapes].sort((left, right) =>
    horizontal ? left.x - right.x : left.y - right.y,
  );
  const bounds = canvasBounds(ordered);
  const span = horizontal ? bounds.w : bounds.h;
  const total = ordered.reduce((sum, shape) => {
    const box = boxOf(shape);
    return sum + (horizontal ? box.w : box.h);
  }, 0);
  const gap = (span - total) / (ordered.length - 1);

  let cursor = horizontal ? bounds.x : bounds.y;
  return ordered.map((shape) => {
    const box = boxOf(shape);
    const next = horizontal ? { x: cursor, y: shape.y } : { x: shape.x, y: cursor };
    cursor += (horizontal ? box.w : box.h) + gap;
    return { id: shape.id, ...next };
  });
}

/** The binding record an arrow's two named ends produce. */
export function arrowBindingsOf(shape: FocusedArrowShape): {
  fromId: string;
  toId: string;
  terminal: CanvasBindingTerminal;
}[] {
  const bindings: { fromId: string; toId: string; terminal: CanvasBindingTerminal }[] = [];
  if (shape.fromId !== undefined) {
    bindings.push({ fromId: shape.id ?? "", toId: shape.fromId, terminal: "start" });
  }
  if (shape.toId !== undefined) {
    bindings.push({ fromId: shape.id ?? "", toId: shape.toId, terminal: "end" });
  }
  return bindings;
}
