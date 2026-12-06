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

const SHAPE_DEFAULTS = {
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
  },
  note: {
    color: "black",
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
  line: { color: "black", dash: "draw", size: "m", spline: "line", scale: 1 },
  draw: {
    color: "black",
    fill: "none",
    dash: "draw",
    size: "m",
    isComplete: true,
    isClosed: false,
    scale: 1,
    scaleX: 1,
    scaleY: 1,
  },
} satisfies Record<string, Record<string, JsonValue>>;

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

/** The intent's own props over the type's defaults; a field it omits keeps its default. */
function propsWith(
  base: Record<string, JsonValue>,
  named: Record<string, JsonValue | undefined>,
): Record<string, JsonValue> {
  const props = { ...base };
  for (const [key, value] of Object.entries(named)) {
    if (value !== undefined) props[key] = value;
  }
  return props;
}

function propsOf(shape: FocusedShape): Record<string, JsonValue> {
  switch (shape.type) {
    case "geo":
      return propsWith(
        { ...SHAPE_DEFAULTS.geo, richText: richTextOf(shape.text) },
        {
          w: shape.w,
          h: shape.h,
          geo: shape.geo,
          color: shape.color,
        },
      );
    case "text":
      return propsWith(
        { ...SHAPE_DEFAULTS.text, richText: richTextOf(shape.text) },
        {
          w: shape.w,
          color: shape.color,
        },
      );
    case "note":
      return propsWith(
        { ...SHAPE_DEFAULTS.note, richText: richTextOf(shape.text) },
        {
          color: shape.color,
        },
      );
    case "arrow":
      // A bound arrow is repositioned by its binding; a zero-length body would
      // still be an invalid record, so it keeps a drawable default until then.
      return propsWith(
        { ...SHAPE_DEFAULTS.arrow, richText: richTextOf(shape.text) },
        {
          color: shape.color,
          start: shape.start,
          end: shape.end,
        },
      );
    case "line":
      return propsWith(SHAPE_DEFAULTS.line, {
        color: shape.color,
        points: Object.fromEntries(
          (shape.points ?? []).map((point, index) => [String(index), point]),
        ),
      });
    case "draw":
      return propsWith(SHAPE_DEFAULTS.draw, {
        color: shape.color,
        segments: shape.segments ?? [],
      });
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
      throw new RoomOwnerError("invalid-input", `Shape id ${shape.id} is not usable`);
    }
    const id = shape.id === undefined ? mintedId(meta, index) : canvasShapeId(shape.id);
    if (existing.has(id) || named.has(id)) {
      throw new RoomOwnerError("invalid-input", `Shape ${id} already exists`);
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
    // The ends are the binding. An arrow that names neither is a line with a
    // head: it keeps tldraw's default body and follows no shape. One that names
    // only one keeps that default body on the free end, so it still hangs off
    // the block it named. Both ends, or the model is told what it left out.
    if (shape.fromId === undefined || shape.toId === undefined) {
      throw new RoomOwnerError(
        "invalid-input",
        `Arrow ${canvasShapeName(record.id)} must name both ends: give fromId and toId, or use a line for a free stroke`,
      );
    }

    for (const [terminal, target] of [
      ["start", shape.fromId],
      ["end", shape.toId],
    ] as const) {
      const targetId = canvasShapeId(target);
      // `named` holds the arrow itself, so naming it would pass the existence
      // check and write a binding whose ends are one record: the content
      // validator rejects that, and the arrow would read as unbound.
      if (targetId === record.id) {
        throw new RoomOwnerError(
          "invalid-input",
          `Arrow ${canvasShapeName(record.id)} cannot name itself as an end`,
        );
      }
      if (!existing.has(targetId) && !named.has(targetId)) {
        throw new RoomOwnerError("invalid-input", `Shape ${targetId} does not exist`);
      }
      bindings.push(
        bindingRecord(canvasShapeName(record.id), canvasShapeName(targetId), terminal, meta),
      );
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
      throw new RoomOwnerError("invalid-input", `Shape id ${id} is not usable`);
    }
    const shape = byId.get(canvasShapeId(id));
    if (shape === undefined) {
      throw new RoomOwnerError("invalid-input", `Shape ${canvasShapeId(id)} does not exist`);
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

  switch (payload.kind) {
    case "move":
      return withPositions(
        selected,
        moveShapes(selected, { dx: payload.dx, dy: payload.dy }),
        meta,
      );
    case "place":
      return withPositions(selected, placeShapes(selected, { x: payload.x, y: payload.y }), meta);
    case "align":
      return withPositions(selected, alignShapes(selected, { edge: payload.edge }), meta);
    case "stack":
      return withPositions(
        selected,
        stackShapes(selected, { direction: payload.direction, gap: payload.gap }),
        meta,
      );
    case "distribute":
      return withPositions(selected, distributeShapes(selected, { axis: payload.axis }), meta);
  }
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
    throw new RoomOwnerError("invalid-input", "That canvas action is malformed.");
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
      throw new RoomOwnerError("invalid-input", "That canvas verb is not supported.");
  }
}
