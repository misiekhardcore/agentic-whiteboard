import { revisionString } from "@v2/contracts";
import type {
  CanvasAction,
  CanvasBinding,
  CanvasShape,
  CanvasVerbPayload,
  ContentOp,
  InputSchema,
  Result,
  RoomRef,
} from "@v2/contracts";
import { z } from "zod";

import { workspaceReadOnly } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, roomRefusal, success } from "../result";

import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** An id a model may name: tldraw's prefix is optional, the name is not. */
export const shapeIdSchema = z.string().regex(/^(shape:)?[A-Za-z0-9_-]{1,120}$/);

const shapeIdsSchema = z.array(shapeIdSchema).min(1).max(200);

/**
 * An opaque bag of tldraw props: `props` is a raw patch whose meaning depends on
 * the shape's `type`, so it is deliberately not typed field by field here.
 *
 * `z.unknown()` is coarser than `z.json()` — it also admits `undefined`,
 * functions and symbols — and that is the price of the cheap projection. A
 * concrete `z.json()` schema is recursive, so `z.toJSONSchema` emits a
 * `$defs`/`$ref` union that is re-sent with every tool definition on every
 * model call; `z.unknown()` projects to `additionalProperties: {}` instead.
 *
 * What is guaranteed: tool arguments arrive as parsed JSON, so the coarser
 * validator cannot admit a non-JSON value on that path, and the room
 * normalises the record when it applies it — that normalisation, not this
 * schema, is the real check of a tldraw prop.
 */
const shapeJsonSchema = z.record(z.string(), z.unknown());

const pointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

const SHAPE_TYPES = ["geo", "text", "note", "arrow", "line", "draw"] as const;

/**
 * tldraw's palette. A shape's `color` prop is one of these names, never a CSS
 * colour: the store refuses anything else, and one refused prop rejects every
 * record in the action. A live run sent `#ADD8E6` and lost its diagram, so the
 * model is offered the list it can actually use.
 */
const SHAPE_COLORS = [
  "black",
  "grey",
  "light-violet",
  "violet",
  "blue",
  "light-blue",
  "yellow",
  "orange",
  "green",
  "light-green",
  "light-red",
  "red",
  "white",
] as const;

/**
 * One shape object for every kind: the six kinds share nearly all their fields,
 * so `type` names the kind and each variant field is optional. A discriminated
 * union would inline every shared field six times in the model's tool schema,
 * which is re-sent on every call; the room reads only the fields the kind uses.
 *
 * Strict, because a model that guesses `width` must be told the field it meant
 * does not exist. Stripping it drew three 100x100 boxes at the origin while the
 * model reported a finished diagram; the refusal is the correction.
 */
export const focusedShapeSchema = z.strictObject({
  type: z.enum(SHAPE_TYPES),
  id: shapeIdSchema.optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  w: z.number().positive().max(100_000).optional(),
  h: z.number().positive().max(100_000).optional(),
  geo: z.enum(["rectangle", "ellipse", "triangle", "diamond", "cloud", "star", "oval"]).optional(),
  text: z.string().max(10_000).optional().describe("the text drawn on the shape"),
  color: z.enum(SHAPE_COLORS).optional(),
  note: z.string().max(2_000).optional().describe("a hidden annotation, never drawn"),
  fromId: shapeIdSchema.optional(),
  toId: shapeIdSchema.optional(),
  start: pointSchema.optional(),
  end: pointSchema.optional(),
  points: z.array(pointSchema).max(500).optional(),
  segments: z
    .array(z.object({ points: z.array(pointSchema).max(2_000) }))
    .max(200)
    .optional(),
});

const shapeUpdateSchema = z.object({
  id: shapeIdSchema,
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  rotation: z.number().finite().optional(),
  isLocked: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  props: shapeJsonSchema.optional(),
});

const ALIGN_EDGES = [
  "left",
  "right",
  "top",
  "bottom",
  "center-horizontal",
  "center-vertical",
] as const;

const STACK_DIRECTIONS = ["row", "column"] as const;
const DISTRIBUTE_AXES = ["horizontal", "vertical"] as const;

/** The records an open board applies, as the tool result carries them. */
type CanvasRecords = Pick<CanvasAction, "shapes" | "bindings" | "remove">;

export const canvasVerbOutputSchema = z.object({
  revision: z.string(),
  applied: z.number().int(),
  mode: z.enum(["server", "client"]),
  appliedOnBoard: z.boolean().optional(),
  note: z.string().optional(),
  actionId: z.string().optional(),
  ackRevision: z.number().int().optional(),
  shapeIds: z.array(z.string()).optional(),
  records: z
    .object({
      shapes: z.custom<CanvasShape[]>(),
      bindings: z.custom<CanvasBinding[]>(),
      remove: z.array(z.string()),
    })
    .optional(),
});

export type CanvasVerbOutcome = {
  revision: string;
  applied: number;
  mode: "server" | "client";
  /** Whether the open board confirmed it applied the records. */
  appliedOnBoard?: boolean;
  note?: string;
  actionId?: string;
  /** The revision the board's ack must name. */
  ackRevision?: number;
  records?: CanvasRecords;
  shapeIds?: string[];
};

/** The canvas room is named for its workspace, the same room the browser signs. */
export function canvasRoomFor(workspace: WorkspaceRecord): RoomRef {
  return { kind: "canvas", id: workspace.id, accountId: workspace.accountId };
}

/**
 * The one canvas write path: the lifecycle refusal, the room reference, the
 * apply call and the refusal mapping live here, so a verb cannot forget one of
 * them.
 */
async function applyCanvasVerb(
  context: CapabilityContext,
  workspace: WorkspaceRecord,
  input: { idempotencyKey: string; payload: CanvasVerbPayload },
): Promise<Result<CanvasVerbOutcome>> {
  if (workspaceReadOnly(workspace)) {
    return refusal("read-only", "This workspace is archived and the canvas refuses writes.");
  }

  const room = canvasRoomFor(workspace);
  const op: ContentOp = { kind: input.payload.kind, payload: input.payload };

  try {
    const result = await context.rooms.apply({
      room,
      actor: context.actor,
      idempotencyKey: input.idempotencyKey,
      ops: [op],
      mode: "auto",
    });

    if (result.mode === "client" && result.action !== undefined) {
      // The records only reach the panel with this result, so the board cannot
      // have acked yet. Hand them over and report the truth: not applied yet.
      return success({
        revision: revisionString(result.expectedRevision ?? 0),
        applied: 0,
        mode: "client",
        appliedOnBoard: false,
        note: "Handed to the open board; it applies and acks the action.",
        actionId: result.action.actionId,
        ackRevision: (result.expectedRevision ?? 0) + 1,
        records: {
          shapes: result.action.shapes,
          bindings: result.action.bindings,
          remove: result.action.remove,
        },
      });
    }

    return success({
      revision: result.revision,
      applied: result.applied,
      mode: "server",
    });
  } catch (error) {
    return roomRefusal(error, "canvas");
  }
}

type VerbKind = CanvasVerbPayload["kind"];

type VerbInput<Shape extends z.ZodRawShape> = {
  workspaceId: string;
  idempotencyKey: string;
} & z.infer<z.ZodObject<Shape>>;

/**
 * The payload is the verb's own fields plus its kind; the workspace and the
 * idempotency key belong to the run, not to the intent the room applies.
 */
function payloadOf<Kind extends VerbKind>(kind: Kind, input: object): CanvasVerbPayload {
  const payload: Record<string, unknown> = { ...(input as Record<string, unknown>), kind };
  delete payload.workspaceId;
  delete payload.idempotencyKey;
  return payload as unknown as CanvasVerbPayload;
}

/**
 * Every write verb is the same capability around a different body: the tool
 * projection, the room reference, the archived check and the output are shared,
 * and a verb supplies only its name, its fields and the shape ids it reports.
 */
function writeVerb<Kind extends VerbKind, Shape extends z.ZodRawShape>(spec: {
  kind: Kind;
  name: string;
  description: string;
  fields: Shape;
  shapeIds: (input: VerbInput<Shape>, result: CanvasVerbOutcome) => string[];
}) {
  return defineCapability<VerbInput<Shape>, CanvasVerbOutcome, WorkspaceRecord>({
    name: spec.name,
    description: spec.description,
    effect: "write",
    callers: ["human", "agent"],
    tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
    // The schema is the verb's fields plus the two the run supplies; the cast
    // only tells TypeScript what zod already infers at runtime.
    input: z.object({
      workspaceId: z.string().min(1),
      idempotencyKey: idempotencyKeySchema,
      ...spec.fields,
    }) as unknown as InputSchema<VerbInput<Shape>>,
    output: canvasVerbOutputSchema,
    authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
    run: async (context, input, workspace) => {
      const result = await applyCanvasVerb(context, workspace, {
        idempotencyKey: input.idempotencyKey,
        payload: payloadOf(spec.kind, input),
      });

      if (!result.ok) return result;

      return success({ ...result, shapeIds: spec.shapeIds(input, result) });
    },
  });
}

/**
 * `canvas.create`: focused shapes in, full tldraw records out. An arrow names
 * the shapes its ends attach to, so the binding travels with the arrow instead
 * of needing a verb of its own.
 */
export const canvasCreate = writeVerb({
  kind: "create",
  name: "canvas.create",
  description:
    "Create shapes: geo, text, note, arrow, line, draw. Position and size are `x`, `y`, `w`, `h` (not width/height); `text` is what the shape shows (not label); fromId/toId attach an arrow's ends; never reuse an id.",
  fields: { shapes: z.array(focusedShapeSchema).min(1).max(50) },
  shapeIds: (input, result) =>
    result.records?.shapes.map((shape) => shape.id) ??
    input.shapes.flatMap((shape) => (shape.id === undefined ? [] : [shape.id])),
});

/** `canvas.update`: the fields an existing shape changes, one write. */
export const canvasUpdate = writeVerb({
  kind: "update",
  name: "canvas.update",
  description: "Change shapes by id: position, rotation, lock, opacity or props, once each.",
  fields: { shapes: z.array(shapeUpdateSchema).min(1).max(50) },
  shapeIds: (input) => input.shapes.map((shape) => shape.id),
});

/** `canvas.delete`: remove shapes by id; the bindings that name them go first. */
export const canvasDelete = writeVerb({
  kind: "delete",
  name: "canvas.delete",
  description: "Delete shapes by id; an arrow's binding goes with it.",
  fields: { ids: shapeIdsSchema },
  shapeIds: (input) => input.ids,
});

/** `canvas.label`: set the same text on each named shape. */
export const canvasLabel = writeVerb({
  kind: "label",
  name: "canvas.label",
  description: "Set one text on every shape named.",
  fields: { ids: shapeIdsSchema, text: z.string().min(1).max(10_000) },
  shapeIds: (input) => input.ids,
});

/** `canvas.move`: shift a set by a delta; the room stores absolute positions. */
export const canvasMove = writeVerb({
  kind: "move",
  name: "canvas.move",
  description: "Shift shapes by dx, dy; positions are absolute, so a replay is safe.",
  fields: {
    ids: shapeIdsSchema,
    dx: z.number().finite().min(-100_000).max(100_000),
    dy: z.number().finite().min(-100_000).max(100_000),
  },
  shapeIds: (input) => input.ids,
});

/** `canvas.place`: move a set so its bounding box sits at a point. */
export const canvasPlace = writeVerb({
  kind: "place",
  name: "canvas.place",
  description: "Move a set so its bounding box starts at x, y.",
  fields: {
    ids: shapeIdsSchema,
    x: z.number().finite().min(-100_000).max(100_000),
    y: z.number().finite().min(-100_000).max(100_000),
  },
  shapeIds: (input) => input.ids,
});

/** `canvas.align`: align a set against its own bounding box. */
export const canvasAlign = writeVerb({
  kind: "align",
  name: "canvas.align",
  description: "Align shapes on their bounding box: left, right, top, bottom, center-h, center-v.",
  fields: { ids: shapeIdsSchema.min(2), edge: z.enum(ALIGN_EDGES) },
  shapeIds: (input) => input.ids,
});

/** `canvas.stack`: lay a set out in a row or a column. */
export const canvasStack = writeVerb({
  kind: "stack",
  name: "canvas.stack",
  description: "Lay shapes in a row or column with a gap between them.",
  fields: {
    ids: shapeIdsSchema.min(2),
    direction: z.enum(STACK_DIRECTIONS),
    gap: z.number().finite().min(0).max(10_000),
  },
  shapeIds: (input) => input.ids,
});

/** `canvas.distribute`: equal gaps between a set's shapes. */
export const canvasDistribute = writeVerb({
  kind: "distribute",
  name: "canvas.distribute",
  description: "Space shapes evenly on the horizontal or vertical axis.",
  fields: { ids: shapeIdsSchema.min(2), axis: z.enum(DISTRIBUTE_AXES) },
  shapeIds: (input) => input.ids,
});
