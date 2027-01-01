import { isOneOf, isRecord } from "./guards";
import type { JsonValue } from "./json";

export const CANVAS_WRITTEN_BY_FIELD = "canvasWrittenBy";

export const CANVAS_AGENT_ACTION_FIELD = "agentAction";

export const CANVAS_SHAPE_ID_PREFIX = "shape:";

export const CANVAS_BINDING_ID_PREFIX = "binding:";

export const CANVAS_PAGE_ID = "page:page";

export const CANVAS_SHAPE_INDEX = "a1";

export const CANVAS_ARROW_SHAPE_TYPE = "arrow";

export const CANVAS_BINDING_TYPES = [CANVAS_ARROW_SHAPE_TYPE] as const;
export type CanvasBindingType = (typeof CANVAS_BINDING_TYPES)[number];

export const CANVAS_GEO_TYPES = [
  "rectangle",
  "ellipse",
  "triangle",
  "diamond",
  "cloud",
  "star",
  "oval",
] as const;
export type CanvasGeo = (typeof CANVAS_GEO_TYPES)[number];

export function isCanvasGeo(value: unknown): value is CanvasGeo {
  return isOneOf(value, CANVAS_GEO_TYPES);
}

export const CANVAS_BINDING_TERMINALS = ["start", "end"] as const;
export type CanvasBindingTerminal = (typeof CANVAS_BINDING_TERMINALS)[number];

export const CANVAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

export type CanvasShape = {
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

export type CanvasBinding = {
  id: string;
  typeName: "binding";
  type: CanvasBindingType;
  fromId: string;
  toId: string;
  meta: Record<string, JsonValue>;
  props: Record<string, JsonValue>;
};

export type CanvasContent = { shapes: CanvasShape[]; bindings: CanvasBinding[] };

export type CanvasAction = {
  actionId: string;
  shapes: CanvasShape[];
  bindings: CanvasBinding[];
  remove: string[];
};

export function isCanvasAction(value: unknown): value is CanvasAction {
  if (!isRecord(value)) return false;

  return (
    typeof value.actionId === "string" &&
    Array.isArray(value.shapes) &&
    value.shapes.every((shape) => isCanvasShape(shape)) &&
    Array.isArray(value.bindings) &&
    value.bindings.every((binding) => isCanvasBinding(binding)) &&
    Array.isArray(value.remove) &&
    value.remove.every((id) => typeof id === "string")
  );
}

export function sortCanvasShapes(shapes: readonly CanvasShape[]): CanvasShape[] {
  return [...shapes].sort((left, right) =>
    left.index === right.index
      ? left.id.localeCompare(right.id)
      : left.index.localeCompare(right.index),
  );
}

export function sortCanvasBindings(bindings: readonly CanvasBinding[]): CanvasBinding[] {
  return [...bindings].sort((left, right) => left.id.localeCompare(right.id));
}

export function canvasShapeName(shapeId: string): string {
  return shapeId.startsWith(CANVAS_SHAPE_ID_PREFIX)
    ? shapeId.slice(CANVAS_SHAPE_ID_PREFIX.length)
    : shapeId;
}

export function canvasShapeId(id: string): string {
  return id.startsWith(CANVAS_SHAPE_ID_PREFIX) ? id : `${CANVAS_SHAPE_ID_PREFIX}${id}`;
}

export function canvasBindingName(bindingId: string): string {
  return bindingId.startsWith(CANVAS_BINDING_ID_PREFIX)
    ? bindingId.slice(CANVAS_BINDING_ID_PREFIX.length)
    : bindingId;
}

export function canvasBindingId(fromId: string, terminal: CanvasBindingTerminal): string {
  return `${CANVAS_BINDING_ID_PREFIX}${canvasShapeName(fromId)}-${terminal}`;
}

function isShapeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(CANVAS_SHAPE_ID_PREFIX) &&
    CANVAS_ID_PATTERN.test(value.slice(CANVAS_SHAPE_ID_PREFIX.length))
  );
}

function terminalOf(props: Record<string, unknown>): CanvasBindingTerminal | null {
  const terminal = props.terminal;
  return CANVAS_BINDING_TERMINALS.find((known) => known === terminal) ?? null;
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
    isOneOf(value.type, CANVAS_BINDING_TYPES) &&
    isShapeId(value.fromId) &&
    isShapeId(value.toId) &&
    value.fromId !== value.toId &&
    isRecord(value.meta) &&
    isRecord(value.props) &&
    terminalOf(value.props) !== null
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
