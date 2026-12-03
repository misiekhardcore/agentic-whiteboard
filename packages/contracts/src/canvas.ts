import type { JsonValue } from "./json";

/**
 * The canvas wire model: tldraw's own records, as they travel over JSON.
 * A shape is a full record (the store validates it), never a partial the
 * receiver would have to complete.
 */

/** Where the room records the actor that wrote a shape. */
export const CANVAS_WRITTEN_BY_FIELD = "canvasWrittenBy";

/** The action a record belongs to, so a person can see what the agent touched. */
export const CANVAS_AGENT_ACTION_FIELD = "agentAction";

/** A tldraw shape id is its name with this prefix. */
export const CANVAS_SHAPE_ID_PREFIX = "shape:";

/** A tldraw binding id is its name with this prefix. */
export const CANVAS_BINDING_ID_PREFIX = "binding:";

/** tldraw's default page, which is the only page a canvas room holds. */
export const CANVAS_PAGE_ID = "page:page";

/** Any valid fractional index; the server never reorders a board. */
export const CANVAS_SHAPE_INDEX = "a1";

/** The shape types a verb may create. */
export const CANVAS_SHAPE_TYPES = ["geo", "arrow", "text", "note", "line", "draw"] as const;
export type CanvasShapeType = (typeof CANVAS_SHAPE_TYPES)[number];

/** The shape type an arrow binding's `fromId` names. */
export const CANVAS_ARROW_SHAPE_TYPE = "arrow";

/** The binding types a verb may create. */
export const CANVAS_BINDING_TYPES = [CANVAS_ARROW_SHAPE_TYPE] as const;
export type CanvasBindingType = (typeof CANVAS_BINDING_TYPES)[number];

/** An arrow has two ends, and each end attaches to at most one shape. */
export const CANVAS_BINDING_TERMINALS = ["start", "end"] as const;
export type CanvasBindingTerminal = (typeof CANVAS_BINDING_TERMINALS)[number];

/** An identity a URL, a shape id or an operation may carry. */
export const CANVAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

/** A tldraw shape record, as it travels over JSON. */
export type CanvasShape = {
  /** `shape:<id>`, tldraw's shape identity. */
  id: string;
  typeName: "shape";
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

/** A tldraw binding record: one arrow end attached to one shape. */
export type CanvasBinding = {
  /** `binding:<id>`, tldraw's binding identity. */
  id: string;
  typeName: "binding";
  type: CanvasBindingType;
  /** The arrow shape. */
  fromId: string;
  /** The shape the arrow terminal attaches to. */
  toId: string;
  meta: Record<string, JsonValue>;
  props: Record<string, JsonValue>;
};

/** The room's content: every shape on its one page, and their bindings. */
export type CanvasContent = { shapes: CanvasShape[]; bindings: CanvasBinding[] };

/** The records one action writes, and the record ids it removes. */
export type CanvasAction = {
  actionId: string;
  /** Shape records to put: created or updated. */
  shapes: CanvasShape[];
  /** Binding records to put. */
  bindings: CanvasBinding[];
  /** Record ids to delete, bindings before their shapes. */
  remove: string[];
};

/**
 * The board's order: tldraw's fractional index is the z-order a board draws in,
 * and the id breaks a tie.
 */
export function sortCanvasShapes(shapes: readonly CanvasShape[]): CanvasShape[] {
  return [...shapes].sort((left, right) =>
    left.index === right.index
      ? left.id.localeCompare(right.id)
      : left.index.localeCompare(right.index),
  );
}

/** Bindings have no z-order, so their id is the order a snapshot lists them in. */
export function sortCanvasBindings(bindings: readonly CanvasBinding[]): CanvasBinding[] {
  return [...bindings].sort((left, right) => left.id.localeCompare(right.id));
}

/** The name of a shape, without tldraw's prefix. */
export function canvasShapeName(shapeId: string): string {
  return shapeId.startsWith(CANVAS_SHAPE_ID_PREFIX)
    ? shapeId.slice(CANVAS_SHAPE_ID_PREFIX.length)
    : shapeId;
}

/** The shape's tldraw id: the name a caller chose, with tldraw's prefix. */
export function canvasShapeId(id: string): string {
  return id.startsWith(CANVAS_SHAPE_ID_PREFIX) ? id : `${CANVAS_SHAPE_ID_PREFIX}${id}`;
}

/** The name of a binding, without tldraw's prefix. */
export function canvasBindingName(bindingId: string): string {
  return bindingId.startsWith(CANVAS_BINDING_ID_PREFIX)
    ? bindingId.slice(CANVAS_BINDING_ID_PREFIX.length)
    : bindingId;
}

/** The binding's tldraw id: the arrow's name and the end it attaches. */
export function canvasBindingId(fromId: string, terminal: CanvasBindingTerminal): string {
  return `${CANVAS_BINDING_ID_PREFIX}${canvasShapeName(fromId)}-${terminal}`;
}

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShapeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(CANVAS_SHAPE_ID_PREFIX) &&
    CANVAS_ID_PATTERN.test(value.slice(CANVAS_SHAPE_ID_PREFIX.length))
  );
}

function isBindingId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(CANVAS_BINDING_ID_PREFIX) &&
    CANVAS_ID_PATTERN.test(value.slice(CANVAS_BINDING_ID_PREFIX.length))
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

export function isCanvasBinding(value: unknown): value is CanvasBinding {
  if (!isRecord(value)) return false;

  return (
    isBindingId(value.id) &&
    value.typeName === "binding" &&
    CANVAS_BINDING_TYPES.includes(value.type as CanvasBindingType) &&
    isShapeId(value.fromId) &&
    isShapeId(value.toId) &&
    value.fromId !== value.toId &&
    isRecord(value.meta) &&
    isRecord(value.props) &&
    CANVAS_BINDING_TERMINALS.includes(value.props.terminal as CanvasBindingTerminal)
  );
}

export function isCanvasContent(value: unknown): value is CanvasContent {
  return (
    isRecord(value) &&
    Array.isArray(value.shapes) &&
    value.shapes.every((shape) => isCanvasShape(shape)) &&
    Array.isArray(value.bindings) &&
    value.bindings.every((binding) => isCanvasBinding(binding))
  );
}
