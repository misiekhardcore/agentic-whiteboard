import { CANVAS_BINDING_DEFAULT_PROPS, CANVAS_SHAPE_DEFAULT_PROPS } from "./canvas-shape-defaults";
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

/** A tldraw binding id is its name with this prefix. */
export const CANVAS_BINDING_ID_PREFIX = "binding:";

/** tldraw's default page, which is the only page a canvas room holds. */
export const CANVAS_PAGE_ID = "page:page";

/** Any valid fractional index; the server never reorders a board. */
export const CANVAS_SHAPE_INDEX = "a1";

/** The shape types a server batch may create, because tldraw's defaults are complete. */
export const CANVAS_SHAPE_TYPES = ["geo", "arrow", "text", "note", "frame"] as const;
export type CanvasShapeType = (typeof CANVAS_SHAPE_TYPES)[number];

/** The shape type an arrow binding's `fromId` names. */
export const CANVAS_ARROW_SHAPE_TYPE = "arrow";

/** The binding types a server batch may create, because tldraw's defaults are complete. */
export const CANVAS_BINDING_TYPES = [CANVAS_ARROW_SHAPE_TYPE] as const;
export type CanvasBindingType = (typeof CANVAS_BINDING_TYPES)[number];

/** An arrow has two ends, and each end attaches to at most one shape. */
export const CANVAS_BINDING_TERMINALS = ["start", "end"] as const;
export type CanvasBindingTerminal = (typeof CANVAS_BINDING_TERMINALS)[number];

/** An identity a URL, a shape id or an operation may carry. */
export const CANVAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

const MIN_COORD = -100000;
const MAX_COORD = 100000;

/** A tldraw shape record, as it travels over JSON. */
export type CanvasShape = {
  /** `shape:<id>`, tldraw's shape identity. */
  id: string;
  typeName: "shape";
  /**
   * A tldraw shape type. The server creates `geo`, `arrow`, `text`, `note` and
   * `frame`; a person may draw any type the editor registers.
   */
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

/**
 * A tldraw binding record, as it travels over JSON: one end of one arrow
 * attached to one shape. The binding is the fact that keeps the arrow on the
 * shape when the shape moves, so it is a record of its own, not a shape prop.
 */
export type CanvasBinding = {
  /** `binding:<id>`, tldraw's binding identity. */
  id: string;
  typeName: "binding";
  /** A tldraw binding type; the server creates `arrow` bindings. */
  type: CanvasBindingType;
  /** The arrow shape. */
  fromId: string;
  /** The shape the arrow terminal attaches to. */
  toId: string;
  meta: Record<string, JsonValue>;
  props: Record<string, JsonValue>;
};

/**
 * The room's content: every shape on its one page, and the bindings that attach
 * shapes to each other. A board with no bindings carries an empty list.
 */
export type CanvasContent = { shapes: CanvasShape[]; bindings: CanvasBinding[] };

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

/** Bindings have no z-order, so their id is the order a snapshot lists them in. */
export function sortCanvasBindings(bindings: readonly CanvasBinding[]): CanvasBinding[] {
  return [...bindings].sort((left, right) => left.id.localeCompare(right.id));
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

/** What a caller decides when it binds an arrow: which end, to which shape. */
export type CanvasArrowBindingWrite = {
  /** The arrow's name, with or without tldraw's `shape:` prefix. */
  fromId: string;
  /** The target shape's name, with or without tldraw's `shape:` prefix. */
  toId: string;
  /** The arrow end that attaches; tldraw's own default is the arrow's end. */
  terminal?: CanvasBindingTerminal;
  /** The point on the target, as 0–1 fractions of its box; tldraw's default is its centre. */
  normalizedAnchor?: { x: number; y: number };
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

export type CreateBindingsOp = {
  kind: "create-bindings";
  payload: { bindings: CanvasBinding[] };
};

export type DeleteShapesOp = {
  kind: "delete-shapes";
  payload: { shapeIds: string[] };
};

export type CanvasContentOp = CreateShapesOp | CreateBindingsOp | UpdateShapesOp | DeleteShapesOp;

/** One record write a batch commits, in the order the batch names it. */
export type CanvasPlanStep =
  | { kind: "create-shape"; shape: CanvasShape }
  | { kind: "create-binding"; binding: CanvasBinding }
  | { kind: "update-shape"; update: CanvasShapeUpdate }
  | { kind: "delete-shape"; shapeId: string }
  | { kind: "delete-binding"; bindingId: string };

/**
 * tldraw's own defaults for the shapes a server creates, generated from its
 * shape utils by `apps/collab/scripts/generate-canvas-shape-defaults.ts`. A
 * shape a person draws arrives from the client complete, so these are only the
 * starting props of a record the server mints; the caller's props win over them.
 */
const DEFAULT_PROPS = CANVAS_SHAPE_DEFAULT_PROPS as Record<
  CanvasShapeType,
  Record<string, JsonValue>
>;

const DEFAULT_BINDING_PROPS = CANVAS_BINDING_DEFAULT_PROPS as Record<
  CanvasBindingType,
  Record<string, JsonValue>
>;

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

function isBindingId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(CANVAS_BINDING_ID_PREFIX) &&
    CANVAS_ID_PATTERN.test(value.slice(CANVAS_BINDING_ID_PREFIX.length))
  );
}

/** The binding's tldraw id: the arrow's name and the end it attaches. */
export function canvasBindingId(fromId: string, terminal: CanvasBindingTerminal): string {
  return `${CANVAS_BINDING_ID_PREFIX}${canvasShapeName(fromId)}-${terminal}`;
}

/** The name of a binding, without tldraw's prefix. */
export function canvasBindingName(bindingId: string): string {
  return bindingId.startsWith(CANVAS_BINDING_ID_PREFIX)
    ? bindingId.slice(CANVAS_BINDING_ID_PREFIX.length)
    : bindingId;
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
    value.shapes.every((s) => isCanvasShape(s)) &&
    Array.isArray(value.bindings) &&
    value.bindings.every((b) => isCanvasBinding(b))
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

/**
 * The full tldraw record a bind writes: tldraw's binding defaults, the arrow end
 * the caller chose and the point on the target. The binding is what makes the
 * arrow follow the shape; without it the arrow is just two floating points.
 */
export function createCanvasArrowBinding(write: CanvasArrowBindingWrite): CanvasBinding {
  const terminal = write.terminal ?? "end";

  return {
    id: canvasBindingId(write.fromId, terminal),
    typeName: "binding",
    type: CANVAS_ARROW_SHAPE_TYPE,
    fromId: canvasShapeId(write.fromId),
    toId: canvasShapeId(write.toId),
    meta: write.meta ?? {},
    props: {
      ...DEFAULT_BINDING_PROPS[CANVAS_ARROW_SHAPE_TYPE],
      terminal,
      ...(write.normalizedAnchor === undefined ? {} : { normalizedAnchor: write.normalizedAnchor }),
    },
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

  if (value.kind === "create-bindings") {
    const { bindings } = value.payload;
    if (!Array.isArray(bindings) || !bindings.every((binding) => isCanvasBinding(binding))) {
      return null;
    }
    return { kind: "create-bindings", payload: { bindings } };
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

/** The arrow end a binding names, or null when the record does not name one. */
function bindingTerminalOf(binding: CanvasBinding): CanvasBindingTerminal | null {
  const terminal = binding.props.terminal;
  return CANVAS_BINDING_TERMINALS.includes(terminal as CanvasBindingTerminal)
    ? (terminal as CanvasBindingTerminal)
    : null;
}

/** An arrow's end, as the key that says whether it is already attached. */
function bindingTerminalKey(binding: CanvasBinding): string {
  return `${binding.fromId}|${bindingTerminalOf(binding) ?? "none"}`;
}

/**
 * Checks the whole batch against the shapes the room holds before any record is
 * written, so a second invalid operation leaves the first unapplied. A shape is
 * created, updated or deleted at most once per batch, and only a shape that
 * already exists can be updated or deleted. A binding names an arrow that is on
 * the board (or created earlier in the batch) and a shape to attach it to, and
 * an arrow end is attached once.
 */
export function planCanvasBatch(
  content: CanvasContent,
  ops: readonly ContentOp[],
  writtenBy: string,
): CanvasPlanStep[] {
  const steps: CanvasPlanStep[] = [];
  const existing = new Set(content.shapes.map((shape) => shape.id));
  const shapeTypes = new Map(content.shapes.map((shape) => [shape.id, shape.type]));
  const created = new Set<string>();
  const updated = new Set<string>();
  const deleted = new Set<string>();

  const bindingById = new Map(content.bindings.map((binding) => [binding.id, binding]));
  const deletedBindings = new Set<string>();
  const boundTerminals = new Set(content.bindings.map((binding) => bindingTerminalKey(binding)));

  function requireShape(shapeId: string, role: "arrow" | "target"): void {
    if (deleted.has(shapeId)) {
      throw new RoomOwnerError("invalid-ops", `Shape ${shapeId} is deleted in this batch`);
    }
    if (!existing.has(shapeId) && !created.has(shapeId)) {
      throw new RoomOwnerError("invalid-ops", `Shape ${shapeId} does not exist`);
    }
    if (role === "arrow" && shapeTypes.get(shapeId) !== CANVAS_ARROW_SHAPE_TYPE) {
      throw new RoomOwnerError("invalid-ops", `Shape ${shapeId} is not an arrow`);
    }
  }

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
        shapeTypes.set(shape.id, shape.type);
        steps.push({
          kind: "create-shape",
          shape: { ...shape, meta: withWriter(shape.meta, writtenBy) },
        });
      }
      continue;
    }

    if (parsed.kind === "create-bindings") {
      for (const binding of parsed.payload.bindings) {
        requireShape(binding.fromId, "arrow");
        requireShape(binding.toId, "target");
        const terminal = bindingTerminalKey(binding);
        // A binding the batch deleted frees its record id as well as its end,
        // so the same batch may spend that id on the arrow's new target.
        const released = deletedBindings.has(binding.id);
        if (boundTerminals.has(terminal) || (bindingById.has(binding.id) && !released)) {
          throw new RoomOwnerError(
            "invalid-ops",
            `Arrow ${binding.fromId} is already bound at its ${bindingTerminalOf(binding) ?? "end"}`,
          );
        }
        boundTerminals.add(terminal);
        bindingById.set(binding.id, binding);
        steps.push({
          kind: "create-binding",
          binding: { ...binding, meta: withWriter(binding.meta, writtenBy) },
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
      // A binding cannot outlive the shape it attaches to, so it goes first.
      for (const binding of bindingById.values()) {
        if (deletedBindings.has(binding.id)) continue;
        if (binding.fromId !== shapeId && binding.toId !== shapeId) continue;
        deletedBindings.add(binding.id);
        // The end this binding held is free again once the cascade removes it,
        // so the same batch may bind that end to a shape it created.
        boundTerminals.delete(bindingTerminalKey(binding));
        steps.push({ kind: "delete-binding", bindingId: binding.id });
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
  const bindings = content.bindings.map((binding) => ({ ...binding }));

  for (const step of steps) {
    if (step.kind === "create-shape") {
      shapes.push({ ...step.shape });
      continue;
    }

    if (step.kind === "create-binding") {
      bindings.push({ ...step.binding });
      continue;
    }

    if (step.kind === "delete-binding") {
      const index = bindings.findIndex((binding) => binding.id === step.bindingId);
      if (index === -1) {
        throw new RoomOwnerError("invalid-ops", `Binding ${step.bindingId} does not exist`);
      }
      bindings.splice(index, 1);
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

  return { shapes, bindings };
}
