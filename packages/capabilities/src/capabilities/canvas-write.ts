import { RoomOwnerError } from "@v2/contracts";
import type {
  CanvasAction,
  CanvasBinding,
  CanvasShape,
  CanvasVerbPayload,
  ContentOp,
  InputSchema,
  Refusal,
  Result,
  RoomRef,
} from "@v2/contracts";
import { z } from "zod";

import { workspaceReadOnly } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** An id a model may name: tldraw's prefix is optional, the name is not. */
export const shapeIdSchema = z.string().regex(/^(shape:)?[A-Za-z0-9_-]{1,120}$/);

export const shapeIdsSchema = z.array(shapeIdSchema).min(1).max(200);
export const shapeJsonSchema = z.record(z.string(), z.json());

const pointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

/** The focused shape union the model sends; one intent per shape. */
export const focusedShapeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("geo"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().positive().max(100_000).optional(),
    h: z.number().positive().max(100_000).optional(),
    geo: z
      .enum(["rectangle", "ellipse", "triangle", "diamond", "cloud", "star", "oval"])
      .optional(),
    text: z.string().max(10_000).optional(),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
  z.object({
    type: z.literal("text"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().positive().max(100_000).optional(),
    text: z.string().min(1).max(10_000),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
  z.object({
    type: z.literal("note"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    text: z.string().max(10_000).optional(),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
  z.object({
    type: z.literal("arrow"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    fromId: shapeIdSchema.optional(),
    toId: shapeIdSchema.optional(),
    start: pointSchema.optional(),
    end: pointSchema.optional(),
    text: z.string().max(10_000).optional(),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
  z.object({
    type: z.literal("line"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    points: z.array(pointSchema).max(500).optional(),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
  z.object({
    type: z.literal("draw"),
    id: shapeIdSchema.optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    segments: z
      .array(z.object({ points: z.array(pointSchema).max(2_000) }))
      .max(200)
      .optional(),
    color: z.string().max(40).optional(),
    note: z.string().max(2_000).optional(),
  }),
]);

export const shapeUpdateSchema = z.object({
  id: shapeIdSchema,
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  rotation: z.number().finite().optional(),
  isLocked: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  props: shapeJsonSchema.optional(),
});

export const ALIGN_EDGES = [
  "left",
  "right",
  "top",
  "bottom",
  "center-horizontal",
  "center-vertical",
] as const;

export const STACK_DIRECTIONS = ["row", "column"] as const;
export const DISTRIBUTE_AXES = ["horizontal", "vertical"] as const;

/** The records an open board applies, as the tool result carries them. */
export type CanvasRecords = Pick<CanvasAction, "shapes" | "bindings" | "remove">;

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

function recordsOf(action: CanvasAction): CanvasRecords {
  return { shapes: action.shapes, bindings: action.bindings, remove: action.remove };
}

/**
 * The one canvas write path: the lifecycle refusal, the room reference, the
 * apply call and the refusal mapping live here, so a verb cannot forget one of
 * them.
 */
export async function applyCanvasVerb(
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
        revision: `rev-${result.expectedRevision ?? 0}`,
        applied: 0,
        mode: "client",
        appliedOnBoard: false,
        note: "Handed to the open board; it applies and acks the action.",
        actionId: result.action.actionId,
        ackRevision: (result.expectedRevision ?? 0) + 1,
        records: recordsOf(result.action),
      });
    }

    return success({
      revision: result.revision,
      applied: result.applied,
      mode: "server",
    });
  } catch (error) {
    return canvasRefusal(error);
  }
}

/** A write the canvas room refused is a value the caller can read and retry. */
export function canvasRefusal(error: unknown): Refusal {
  if (error instanceof RoomOwnerError) {
    switch (error.code) {
      case "invalid-ops":
      case "duplicate-id":
        return refusal("invalid-input", error.message);
      case "room-revoked":
        return refusal("read-only", "This workspace is archived and the canvas refuses writes.");
      case "room-not-found":
      case "stale-action":
      case "apply-refused":
        return refusal("unavailable", "The canvas is unavailable right now.");
    }
  }

  return refusal("unavailable", "The canvas could not be written right now.");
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
    "Create shapes on the workspace canvas. Each shape is one focused intent: a geo with optional text, a text, a note, an arrow, a line or a draw. Give an id to name it later; an arrow's fromId and toId attach its two ends to shapes. Do not create a shape whose id is already on the board.",
  fields: { shapes: z.array(focusedShapeSchema).min(1).max(50) },
  shapeIds: (input, result) =>
    result.records?.shapes.map((shape) => shape.id) ??
    input.shapes.flatMap((shape) => (shape.id === undefined ? [] : [shape.id])),
});

/** `canvas.update`: the fields an existing shape changes, one write. */
export const canvasUpdate = writeVerb({
  kind: "update",
  name: "canvas.update",
  description:
    "Change existing shapes on the workspace canvas: position, rotation, lock, opacity or tldraw props. Each shape is named by id and written at most once per call.",
  fields: { shapes: z.array(shapeUpdateSchema).min(1).max(50) },
  shapeIds: (input) => input.shapes.map((shape) => shape.id),
});

/** `canvas.delete`: remove shapes by id; the bindings that name them go first. */
export const canvasDelete = writeVerb({
  kind: "delete",
  name: "canvas.delete",
  description:
    "Delete shapes from the workspace canvas by id. A binding that attaches an arrow to a deleted shape is removed with it. Naming a shape that is not on the board refuses the call.",
  fields: { ids: shapeIdsSchema },
  shapeIds: (input) => input.ids,
});

/** `canvas.label`: set the same text on each named shape. */
export const canvasLabel = writeVerb({
  kind: "label",
  name: "canvas.label",
  description:
    "Set the text on existing shapes, one text for every shape named. Use it to title a card, caption a note or label an arrow.",
  fields: { ids: shapeIdsSchema, text: z.string().min(1).max(10_000) },
  shapeIds: (input) => input.ids,
});

/** `canvas.move`: shift a set by a delta; the room stores absolute positions. */
export const canvasMove = writeVerb({
  kind: "move",
  name: "canvas.move",
  description:
    "Move shapes by a delta: dx and dy are in board units. The room turns the delta into absolute positions, so a board that applies it twice lands in the same place.",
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
  description:
    "Move a set of shapes so the box around them starts at x and y, keeping their relative layout.",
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
  description:
    "Align two or more shapes on an edge of the box around them: left, right, top, bottom, center-horizontal or center-vertical.",
  fields: { ids: shapeIdsSchema.min(2), edge: z.enum(ALIGN_EDGES) },
  shapeIds: (input) => input.ids,
});

/** `canvas.stack`: lay a set out in a row or a column. */
export const canvasStack = writeVerb({
  kind: "stack",
  name: "canvas.stack",
  description:
    "Lay two or more shapes out in a row or a column, starting at the box around them, with a gap between neighbouring boxes.",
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
  description:
    "Spread two or more shapes along the horizontal or vertical axis so the gaps between neighbouring boxes are equal.",
  fields: { ids: shapeIdsSchema.min(2), axis: z.enum(DISTRIBUTE_AXES) },
  shapeIds: (input) => input.ids,
});
