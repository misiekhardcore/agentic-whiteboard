import {
  alignShapes,
  CANVAS_AGENT_ACTION_FIELD,
  CANVAS_ID_PATTERN,
  CANVAS_PAGE_ID,
  CANVAS_SHAPE_ID_PREFIX,
  CANVAS_SHAPE_INDEX,
  CANVAS_WRITTEN_BY_FIELD,
  canvasBindingId,
  canvasShapeId,
  canvasShapeName,
  distributeShapes,
  moveShapes,
  placeShapes,
  RoomOwnerError,
  stackShapes,
} from "@v2/contracts";
import type {
  CanvasAction,
  CanvasBinding,
  CanvasBindingTerminal,
  CanvasContent,
  CanvasShape,
  CanvasVerbPayload,
  FocusedArrowShape,
  FocusedShape,
  JsonValue,
} from "@v2/contracts";

/**
 * The room's record builder: a focused intent becomes the full tldraw records
 * one transaction puts. Defaults are hand-written beside the applier, so the
 * service is the only place that knows what a new shape's props are.
 */

const SHAPE_DEFAULTS: Record<string, Record<string, JsonValue>> = {
  geo: {
    w: 100,
    h: 100,
    geo: "rectangle",
    dash: "draw",
    growY: 0,
    url: "",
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
    richText: { type: "doc", content: [{ type: "paragraph" }] },
  },
  arrow: {
    kind: "arc",
    elbowMidPoint: 0.5,
    dash: "draw",
    size: "m",
    fill: "none",
    color: "black",
    labelColor: "black",
    bend: 0,
    start: { x: 0, y: 0 },
    end: { x: 200, y: 0 },
    arrowheadStart: "none",
    arrowheadEnd: "arrow",
    richText: { type: "doc", content: [{ type: "paragraph" }] },
    labelPosition: 0.5,
    font: "draw",
    scale: 1,
  },
  text: {
    color: "black",
    size: "m",
    w: 200,
    font: "draw",
    textAlign: "start",
    autoSize: true,
    scale: 1,
    richText: { type: "doc", content: [{ type: "paragraph" }] },
  },
  note: {
    color: "black",
    richText: { type: "doc", content: [{ type: "paragraph" }] },
    size: "m",
    font: "draw",
    align: "middle",
    verticalAlign: "middle",
    labelColor: "black",
    growY: 0,
    fontSizeAdjustment: 1,
    url: "",
    scale: 1,
    textLastEditedBy: null,
  },
  frame: { w: 320, h: 180, name: "", color: "black" },
  line: { color: "black", dash: "draw", size: "m", spline: "line", points: {}, scale: 1 },
  draw: {
    color: "black",
    fill: "none",
    dash: "draw",
    size: "m",
    segments: [],
    isComplete: true,
    isClosed: false,
    scale: 1,
    scaleX: 1,
    scaleY: 1,
  },
};

const BINDING_DEFAULTS: Record<string, JsonValue> = {
  isPrecise: false,
  isExact: false,
  normalizedAnchor: { x: 0.5, y: 0.5 },
  snap: "none",
};

type BuildMeta = { actionId: string; writtenBy: string };

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** tldraw's rich text: one paragraph holding the text, or an empty paragraph. */
function richTextOf(text: string | undefined): JsonValue {
  return {
    type: "doc",
    content: [
      text === undefined || text.length === 0
        ? { type: "paragraph" }
        : { type: "paragraph", content: [{ type: "text", text }] },
    ],
  };
}

function mintedId(meta: BuildMeta, index: number): string {
  const safe = meta.actionId.replace(/[^A-Za-z0-9_-]/g, "-");
  return `${CANVAS_SHAPE_ID_PREFIX}${safe}-${index}`;
}

function writerMeta(meta: BuildMeta, extra: Record<string, JsonValue>): Record<string, JsonValue> {
  return {
    ...extra,
    [CANVAS_WRITTEN_BY_FIELD]: meta.writtenBy,
    [CANVAS_AGENT_ACTION_FIELD]: meta.actionId,
  };
}

function shapeRecord(
  id: string,
  type: string,
  x: number,
  y: number,
  props: Record<string, JsonValue>,
  meta: Record<string, JsonValue>,
): CanvasShape {
  return {
    id,
    typeName: "shape",
    type,
    x,
    y,
    rotation: 0,
    index: CANVAS_SHAPE_INDEX,
    parentId: CANVAS_PAGE_ID,
    isLocked: false,
    opacity: 1,
    meta,
    props,
  };
}

function defaultOf(base: Record<string, JsonValue>, key: string, fallback: JsonValue): JsonValue {
  const value = base[key];
  return value === undefined ? fallback : value;
}

function propsOf(shape: FocusedShape): Record<string, JsonValue> {
  const base = SHAPE_DEFAULTS[shape.type] ?? SHAPE_DEFAULTS.geo ?? {};

  switch (shape.type) {
    case "geo":
      return {
        ...base,
        w: shape.w ?? defaultOf(base, "w", 100),
        h: shape.h ?? defaultOf(base, "h", 100),
        geo: shape.geo ?? defaultOf(base, "geo", "rectangle"),
        color: shape.color ?? defaultOf(base, "color", "black"),
        richText: richTextOf(shape.text),
      };
    case "text":
      return {
        ...base,
        w: shape.w ?? defaultOf(base, "w", 200),
        color: shape.color ?? defaultOf(base, "color", "black"),
        richText: richTextOf(shape.text),
      };
    case "note":
      return {
        ...base,
        color: shape.color ?? defaultOf(base, "color", "black"),
        richText: richTextOf(shape.text),
      };
    case "arrow": {
      const arrow = shape;
      // A bound arrow is repositioned by its binding; a zero-length body would
      // still be an invalid record, so it keeps a drawable default until then.
      return {
        ...base,
        color: arrow.color ?? defaultOf(base, "color", "black"),
        start: arrow.start ?? { x: 0, y: 0 },
        end: arrow.end ?? { x: 200, y: 0 },
        richText: richTextOf(arrow.text),
      };
    }
    case "line":
      return {
        ...base,
        color: shape.color ?? defaultOf(base, "color", "black"),
        points: Object.fromEntries(
          (shape.points ?? []).map((point, index) => [String(index), point]),
        ),
      };
    case "draw":
      return {
        ...base,
        color: shape.color ?? defaultOf(base, "color", "black"),
        segments: shape.segments ?? [],
      };
  }
}

function bindingRecord(
  arrowId: string,
  targetId: string,
  terminal: CanvasBindingTerminal,
  meta: BuildMeta,
): CanvasBinding {
  return {
    id: canvasBindingId(arrowId, terminal),
    typeName: "binding",
    type: "arrow",
    fromId: canvasShapeId(arrowId),
    toId: canvasShapeId(targetId),
    meta: writerMeta(meta, {}),
    props: { ...BINDING_DEFAULTS, terminal },
  };
}

function idName(id: string): string {
  return canvasShapeName(id);
}

function createRecords(
  content: CanvasContent,
  shapes: readonly FocusedShape[],
  meta: BuildMeta,
): Pick<CanvasAction, "shapes" | "bindings"> {
  const existing = new Set(content.shapes.map((shape) => shape.id));
  const named = new Set<string>();
  const written: CanvasShape[] = [];
  const bindings: CanvasBinding[] = [];
  const arrows: { record: CanvasShape; shape: FocusedArrowShape }[] = [];

  shapes.forEach((shape, index) => {
    // The model may name the record with tldraw's prefix or without it; the
    // name is what has to be usable, never the prefix itself.
    if (shape.id !== undefined && !CANVAS_ID_PATTERN.test(canvasShapeName(shape.id))) {
      throw new RoomOwnerError("invalid-ops", `Shape id ${shape.id} is not usable`);
    }
    const id = shape.id === undefined ? mintedId(meta, index) : canvasShapeId(shape.id);
    if (existing.has(id) || named.has(id)) {
      throw new RoomOwnerError("duplicate-id", `Shape ${id} already exists`);
    }
    named.add(id);

    const record = shapeRecord(
      id,
      shape.type,
      shape.x ?? 0,
      shape.y ?? 0,
      propsOf(shape),
      writerMeta(meta, shape.note === undefined ? {} : { note: shape.note }),
    );
    written.push(record);
    if (shape.type === "arrow") arrows.push({ record, shape });
  });

  for (const { record, shape } of arrows) {
    for (const [terminal, target] of [
      ["start", shape.fromId],
      ["end", shape.toId],
    ] as const) {
      if (target === undefined) continue;
      const targetId = canvasShapeId(target);
      if (!existing.has(targetId) && !named.has(targetId)) {
        throw new RoomOwnerError("invalid-ops", `Shape ${targetId} does not exist`);
      }
      bindings.push(bindingRecord(idName(record.id), idName(targetId), terminal, meta));
    }
  }

  return { shapes: written, bindings };
}

function selectShapes(content: CanvasContent, ids: readonly string[]): CanvasShape[] {
  const byId = new Map(content.shapes.map((shape) => [shape.id, shape]));
  const selected: CanvasShape[] = [];
  const seen = new Set<string>();

  for (const id of ids) {
    if (!CANVAS_ID_PATTERN.test(canvasShapeName(id))) {
      throw new RoomOwnerError("invalid-ops", `Shape id ${id} is not usable`);
    }
    const shape = byId.get(canvasShapeId(id));
    if (shape === undefined) {
      throw new RoomOwnerError("invalid-ops", `Shape ${canvasShapeId(id)} does not exist`);
    }
    if (seen.has(shape.id)) continue;
    seen.add(shape.id);
    selected.push(shape);
  }

  return selected;
}

function withPositions(
  shapes: readonly CanvasShape[],
  positions: readonly { id: string; x: number; y: number }[],
  meta: BuildMeta,
): CanvasShape[] {
  const byId = new Map(positions.map((position) => [position.id, position]));

  return shapes.map((shape) => {
    const position = byId.get(shape.id);
    if (position === undefined) return shape;
    return {
      ...shape,
      x: position.x,
      y: position.y,
      meta: writerMeta(meta, shape.meta),
    };
  });
}

function updatedRecord(
  shape: CanvasShape,
  update: {
    x?: number;
    y?: number;
    rotation?: number;
    isLocked?: boolean;
    opacity?: number;
    props?: Record<string, JsonValue>;
  },
  meta: BuildMeta,
): CanvasShape {
  return {
    ...shape,
    x: update.x ?? shape.x,
    y: update.y ?? shape.y,
    rotation: update.rotation ?? shape.rotation,
    isLocked: update.isLocked ?? shape.isLocked,
    opacity: update.opacity ?? shape.opacity,
    props: { ...shape.props, ...update.props },
    meta: writerMeta(meta, shape.meta),
  };
}

function layoutRecords(
  content: CanvasContent,
  payload: Extract<
    CanvasVerbPayload,
    { kind: "label" | "move" | "place" | "align" | "stack" | "distribute" }
  >,
  meta: BuildMeta,
): CanvasShape[] {
  const selected = selectShapes(content, payload.ids);

  if (payload.kind === "label") {
    return selected.map((shape) => ({
      ...shape,
      props: { ...shape.props, richText: richTextOf(payload.text) },
      meta: writerMeta(meta, shape.meta),
    }));
  }

  const positions =
    payload.kind === "move"
      ? moveShapes(selected, { dx: payload.dx, dy: payload.dy })
      : payload.kind === "place"
        ? placeShapes(selected, { x: payload.x, y: payload.y })
        : payload.kind === "align"
          ? alignShapes(selected, { edge: payload.edge })
          : payload.kind === "stack"
            ? stackShapes(selected, { direction: payload.direction, gap: payload.gap })
            : distributeShapes(selected, { axis: payload.axis });

  return withPositions(selected, positions, meta);
}

function deleteRecords(
  content: CanvasContent,
  ids: readonly string[],
): Pick<CanvasAction, "remove"> {
  const shapes = selectShapes(content, ids);
  const deleted = new Set(shapes.map((shape) => shape.id));
  const remove: string[] = [];

  for (const binding of content.bindings) {
    if (deleted.has(binding.fromId) || deleted.has(binding.toId)) remove.push(binding.id);
  }
  for (const shape of shapes) remove.push(shape.id);

  return { remove };
}

/** The records one verb writes, from the content the room holds right now. */
export function buildCanvasAction(
  content: CanvasContent,
  payload: CanvasVerbPayload,
  meta: BuildMeta,
): CanvasAction {
  if (!isRecord(payload)) {
    throw new RoomOwnerError("invalid-ops", "That canvas action is malformed.");
  }

  const base: CanvasAction = { actionId: meta.actionId, shapes: [], bindings: [], remove: [] };

  switch (payload.kind) {
    case "create":
      return { ...base, ...createRecords(content, payload.shapes, meta) };
    case "update":
      return {
        ...base,
        shapes: payload.shapes.map((update) => {
          const [shape] = selectShapes(content, [update.id]);
          return updatedRecord(shape!, update, meta);
        }),
      };
    case "delete":
      return { ...base, ...deleteRecords(content, payload.ids) };
    case "label":
    case "move":
    case "place":
    case "align":
    case "stack":
    case "distribute":
      return { ...base, shapes: layoutRecords(content, payload, meta) };
    default:
      throw new RoomOwnerError("invalid-ops", "That canvas verb is not supported.");
  }
}
