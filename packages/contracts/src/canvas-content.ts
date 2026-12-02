import type { JsonValue } from "./json";
import { RoomOwnerError } from "./room-owner";
import type { ContentOp } from "./room-owner";

export const CANVAS_META_FIELD = "meta";
export const CANVAS_REVISION_FIELD = "revision";

/**
 * Where the room records the actor that wrote a shape. tldraw's `meta` is the
 * extension point its own apps use for application data, so attribution travels
 * with the record instead of living in a second copy of the content.
 */
export const CANVAS_WRITTEN_BY_FIELD = "canvasWrittenBy";

/** A tldraw shape id is its name with this prefix. */
export const CANVAS_SHAPE_ID_PREFIX = "shape:";

/** tldraw's default page, which is the only page a canvas room holds. */
export const CANVAS_PAGE_ID = "page:page";

/** Any valid fractional index; the server never reorders a board. */
export const CANVAS_SHAPE_INDEX = "a1";

/** The shape types a server batch may create, because the owner knows their defaults. */
export const CANVAS_SHAPE_TYPES = ["geo", "arrow", "text"] as const;
export type CanvasShapeType = (typeof CANVAS_SHAPE_TYPES)[number];

/** An identity a URL, a shape id or an operation may carry. */
export const CANVAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

const MIN_COORD = -100000;
const MAX_COORD = 100000;

/** A tldraw shape record, as it travels over JSON. */
export type CanvasShape = {
  /** `shape:<id>`, tldraw's shape identity. */
  id: string;
  typeName: "shape";
  /** A tldraw shape type: `geo`, `arrow`, `text`, or one a person drew. */
  type: string;
  x: number;
  y: number;
  rotation: number;
  index: string;
  parentId: string;
  isLocked: boolean;
  opacity: number;
  meta: Record<string, JsonValue>;
  props: Record<string, JsonValue>;
};

/** The room's content: every shape on its one page. */
export type CanvasContent = { shapes: CanvasShape[] };

/**
 * The board's order: tldraw's fractional index is the z-order a board draws in,
 * and the id breaks a tie. A store may re-insert an updated record, so content
 * is sorted by what the board draws rather than by how the rows were written.
 */
export function sortCanvasShapes(shapes: readonly CanvasShape[]): CanvasShape[] {
  return [...shapes].sort((left, right) =>
    left.index === right.index
      ? left.id.localeCompare(right.id)
      : left.index.localeCompare(right.index),
  );
}

/** The fields a caller decides when it creates a shape; the owner fills the rest. */
export type CanvasShapeWrite = {
  id: string;
  type: CanvasShapeType;
  x?: number;
  y?: number;
  props?: Record<string, JsonValue>;
  meta?: Record<string, JsonValue>;
};

/** tldraw's shape partial: which fields of an existing shape to change. */
export type CanvasShapeUpdate = {
  id: string;
  x?: number;
  y?: number;
  rotation?: number;
  isLocked?: boolean;
  opacity?: number;
  props?: Record<string, JsonValue>;
  meta?: Record<string, JsonValue>;
};

export type CreateShapesOp = {
  kind: "create-shapes";
  payload: { shapes: CanvasShape[] };
};

export type UpdateShapesOp = {
  kind: "update-shapes";
  payload: { shapes: CanvasShapeUpdate[] };
};

export type DeleteShapesOp = {
  kind: "delete-shapes";
  payload: { shapeIds: string[] };
};

export type CanvasContentOp = CreateShapesOp | UpdateShapesOp | DeleteShapesOp;

/** One record write a batch commits, in the order the batch names it. */
export type CanvasPlanStep =
  | { kind: "create-shape"; shape: CanvasShape }
  | { kind: "update-shape"; update: CanvasShapeUpdate }
  | { kind: "delete-shape"; shapeId: string };

const EMPTY_RICH_TEXT: JsonValue = { type: "doc", content: [{ type: "paragraph" }] };

/**
 * tldraw's own defaults for the shapes a server creates, as JSON. A shape a
 * person draws arrives from the client complete, so these are only the starting
 * props of a record the server mints; the caller's props win over them.
 */
const DEFAULT_PROPS: Record<CanvasShapeType, Record<string, JsonValue>> = {
  geo: {
    geo: "rectangle",
    dash: "draw",
    url: "",
    w: 200,
    h: 100,
    growY: 0,
    scale: 1,
    flipX: false,
    flipY: false,
    color: "black",
    labelColor: "black",
    fill: "none",
    size: "m",
    font: "draw",
    align: "middle",
    verticalAlign: "middle",
    richText: EMPTY_RICH_TEXT,
  },
  arrow: {
    kind: "arc",
    dash: "draw",
    size: "m",
    color: "black",
    labelColor: "black",
    fill: "none",
    font: "draw",
    arrowheadStart: "none",
    arrowheadEnd: "arrow",
    start: { x: 0, y: 0 },
    end: { x: 200, y: 0 },
    bend: 0,
    labelPosition: 0.5,
    scale: 1,
    elbowMidPoint: 0.5,
    richText: EMPTY_RICH_TEXT,
  },
  text: {
    color: "black",
    size: "m",
    font: "draw",
    textAlign: "start",
    w: 200,
    scale: 1,
    autoSize: false,
    richText: EMPTY_RICH_TEXT,
  },
};

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function coord(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < MIN_COORD || value > MAX_COORD) return null;
  return value;
}

/** The shape's tldraw id: the name a caller chose, with tldraw's prefix. */
export function canvasShapeId(id: string): string {
  return id.startsWith(CANVAS_SHAPE_ID_PREFIX) ? id : `${CANVAS_SHAPE_ID_PREFIX}${id}`;
}

/** The name of a shape, without tldraw's prefix. */
export function canvasShapeName(shapeId: string): string {
  return shapeId.startsWith(CANVAS_SHAPE_ID_PREFIX)
    ? shapeId.slice(CANVAS_SHAPE_ID_PREFIX.length)
    : shapeId;
}

function withWriter(
  meta: Record<string, JsonValue> | undefined,
  writtenBy: string,
): Record<string, JsonValue> {
  return { ...meta, [CANVAS_WRITTEN_BY_FIELD]: writtenBy };
}

function isShapeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(CANVAS_SHAPE_ID_PREFIX) &&
    CANVAS_ID_PATTERN.test(value.slice(CANVAS_SHAPE_ID_PREFIX.length))
  );
}

export function isCanvasShape(value: unknown): value is CanvasShape {
  if (!isRecord(value)) return false;

  return (
    isShapeId(value.id) &&
    value.typeName === "shape" &&
    typeof value.type === "string" &&
    value.type.length > 0 &&
    typeof value.x === "number" &&
    Number.isFinite(value.x) &&
    typeof value.y === "number" &&
    Number.isFinite(value.y) &&
    typeof value.rotation === "number" &&
    typeof value.index === "string" &&
    typeof value.parentId === "string" &&
    typeof value.isLocked === "boolean" &&
    typeof value.opacity === "number" &&
    isRecord(value.meta) &&
    isRecord(value.props)
  );
}

export function isCanvasContent(value: unknown): value is CanvasContent {
  return (
    isRecord(value) && Array.isArray(value.shapes) && value.shapes.every((s) => isCanvasShape(s))
  );
}

/**
 * The full tldraw record a create writes: tldraw's defaults for the shape type,
 * the caller's props over them, and the actor that wrote it in the shape's own
 * `meta`.
 */
export function createCanvasShape(write: CanvasShapeWrite, writtenBy: string): CanvasShape {
  return {
    id: canvasShapeId(write.id),
    typeName: "shape",
    type: write.type,
    x: write.x ?? 0,
    y: write.y ?? 0,
    rotation: 0,
    index: CANVAS_SHAPE_INDEX,
    parentId: CANVAS_PAGE_ID,
    isLocked: false,
    opacity: 1,
    meta: withWriter(write.meta, writtenBy),
    props: { ...DEFAULT_PROPS[write.type], ...write.props },
  };
}

/** The record an update writes: the fields it names, over the shape it names. */
export function applyCanvasUpdate(
  shape: CanvasShape,
  update: CanvasShapeUpdate,
  writtenBy: string,
): CanvasShape {
  return {
    ...shape,
    x: update.x ?? shape.x,
    y: update.y ?? shape.y,
    rotation: update.rotation ?? shape.rotation,
    isLocked: update.isLocked ?? shape.isLocked,
    opacity: update.opacity ?? shape.opacity,
    meta: withWriter({ ...shape.meta, ...update.meta }, writtenBy),
    props: { ...shape.props, ...update.props },
  };
}

function readShapeUpdate(value: unknown): CanvasShapeUpdate | null {
  if (!isRecord(value) || !isShapeId(value.id)) return null;

  const update: CanvasShapeUpdate = { id: value.id };

  for (const field of ["x", "y", "rotation", "opacity"] as const) {
    if (value[field] === undefined) continue;
    const next = coord(value[field]);
    if (next === null) return null;
    update[field] = next;
  }

  if (value.isLocked !== undefined) {
    if (typeof value.isLocked !== "boolean") return null;
    update.isLocked = value.isLocked;
  }

  for (const field of ["props", "meta"] as const) {
    if (value[field] === undefined) continue;
    if (!isRecord(value[field])) return null;
    update[field] = value[field];
  }

  return update;
}

export function readCanvasContentOp(value: ContentOp): CanvasContentOp | null {
  if (!isRecord(value.payload)) return null;

  if (value.kind === "create-shapes") {
    const { shapes } = value.payload;
    if (!Array.isArray(shapes) || !shapes.every((shape) => isCanvasShape(shape))) return null;
    return { kind: "create-shapes", payload: { shapes } };
  }

  if (value.kind === "update-shapes") {
    const { shapes } = value.payload;
    if (!Array.isArray(shapes)) return null;
    const updates: CanvasShapeUpdate[] = [];
    for (const shape of shapes) {
      const update = readShapeUpdate(shape);
      if (update === null) return null;
      updates.push(update);
    }
    return { kind: "update-shapes", payload: { shapes: updates } };
  }

  if (value.kind === "delete-shapes") {
    const { shapeIds } = value.payload;
    if (!Array.isArray(shapeIds) || !shapeIds.every((id) => isShapeId(id))) return null;
    return { kind: "delete-shapes", payload: { shapeIds } };
  }

  return null;
}

/**
 * Checks the whole batch against the shapes the room holds before any record is
 * written, so a second invalid operation leaves the first unapplied. A shape is
 * created, updated or deleted at most once per batch, and only a shape that
 * already exists can be updated or deleted.
 */
export function planCanvasBatch(
  content: CanvasContent,
  ops: readonly ContentOp[],
  writtenBy: string,
): CanvasPlanStep[] {
  const steps: CanvasPlanStep[] = [];
  const existing = new Set(content.shapes.map((shape) => shape.id));
  const created = new Set<string>();
  const updated = new Set<string>();
  const deleted = new Set<string>();

  for (const op of ops) {
    const parsed = readCanvasContentOp(op);
    if (parsed === null) {
      throw new RoomOwnerError(
        "invalid-ops",
        "The batch contains an operation this canvas cannot apply",
      );
    }

    if (parsed.kind === "create-shapes") {
      for (const shape of parsed.payload.shapes) {
        if (existing.has(shape.id) || created.has(shape.id)) {
          throw new RoomOwnerError("invalid-ops", `Shape ${shape.id} already exists`);
        }
        created.add(shape.id);
        steps.push({
          kind: "create-shape",
          shape: { ...shape, meta: withWriter(shape.meta, writtenBy) },
        });
      }
      continue;
    }

    if (parsed.kind === "update-shapes") {
      for (const update of parsed.payload.shapes) {
        if (!existing.has(update.id)) {
          throw new RoomOwnerError("invalid-ops", `Shape ${update.id} does not exist`);
        }
        if (created.has(update.id)) {
          throw new RoomOwnerError("invalid-ops", `Shape ${update.id} is created in this batch`);
        }
        if (updated.has(update.id) || deleted.has(update.id)) {
          throw new RoomOwnerError("invalid-ops", `Shape ${update.id} is written twice`);
        }
        updated.add(update.id);
        steps.push({ kind: "update-shape", update });
      }
      continue;
    }

    for (const shapeId of parsed.payload.shapeIds) {
      if (!existing.has(shapeId)) {
        throw new RoomOwnerError("invalid-ops", `Shape ${shapeId} does not exist`);
      }
      if (deleted.has(shapeId) || updated.has(shapeId)) {
        throw new RoomOwnerError("invalid-ops", `Shape ${shapeId} is written twice`);
      }
      deleted.add(shapeId);
      steps.push({ kind: "delete-shape", shapeId });
    }
  }

  return steps;
}

/** The content a planned batch produces; the owners apply it, tests assert it. */
export function applyCanvasPlan(
  content: CanvasContent,
  steps: readonly CanvasPlanStep[],
  writtenBy: string,
): CanvasContent {
  const shapes = content.shapes.map((shape) => ({ ...shape }));

  for (const step of steps) {
    if (step.kind === "create-shape") {
      shapes.push({ ...step.shape });
      continue;
    }

    if (step.kind === "delete-shape") {
      const index = shapes.findIndex((shape) => shape.id === step.shapeId);
      if (index === -1) {
        throw new RoomOwnerError("invalid-ops", `Shape ${step.shapeId} does not exist`);
      }
      shapes.splice(index, 1);
      continue;
    }

    const index = shapes.findIndex((shape) => shape.id === step.update.id);
    const current = shapes[index];
    if (current === undefined) {
      throw new RoomOwnerError("invalid-ops", `Shape ${step.update.id} does not exist`);
    }
    shapes[index] = applyCanvasUpdate(current, step.update, writtenBy);
  }

  return { shapes };
}
