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

export const shapeIdSchema = z.string().regex(/^(shape:)?[A-Za-z0-9_-]{1,120}$/);

const shapeIdsSchema = z.array(shapeIdSchema).min(1).max(200);

const shapeJsonSchema = z.record(z.string(), z.unknown());

const pointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

const SHAPE_TYPES = ["geo", "text", "note", "arrow", "line", "draw"] as const;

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
  appliedOnBoard?: boolean;
  note?: string;
  actionId?: string;
  ackRevision?: number;
  records?: CanvasRecords;
  shapeIds?: string[];
};

export function canvasRoomFor(workspace: WorkspaceRecord): RoomRef {
  return { kind: "canvas", id: workspace.id, accountId: workspace.accountId };
}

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

function payloadOf<Kind extends VerbKind>(kind: Kind, input: object): CanvasVerbPayload {
  const payload: Record<string, unknown> = { ...(input as Record<string, unknown>), kind };
  delete payload.workspaceId;
  delete payload.idempotencyKey;
  return payload as unknown as CanvasVerbPayload;
}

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

export const canvasCreate = writeVerb({
  kind: "create",
  name: "canvas.create",
  description:
    "Create shapes. An arrow names both ends in fromId/toId: ids on the board or ids it gives in this call. A line is the free stroke, and an id is never reused.",
  fields: { shapes: z.array(focusedShapeSchema).min(1).max(50) },
  shapeIds: (input, result) =>
    result.records?.shapes.map((shape) => shape.id) ??
    input.shapes.flatMap((shape) => (shape.id === undefined ? [] : [shape.id])),
});

export const canvasUpdate = writeVerb({
  kind: "update",
  name: "canvas.update",
  description: "Change shapes by id: position, rotation, lock, opacity or props, once each.",
  fields: { shapes: z.array(shapeUpdateSchema).min(1).max(50) },
  shapeIds: (input) => input.shapes.map((shape) => shape.id),
});

export const canvasDelete = writeVerb({
  kind: "delete",
  name: "canvas.delete",
  description: "Delete shapes by id; an arrow's binding goes with it.",
  fields: { ids: shapeIdsSchema },
  shapeIds: (input) => input.ids,
});

export const canvasLabel = writeVerb({
  kind: "label",
  name: "canvas.label",
  description: "Set one text on every shape named.",
  fields: { ids: shapeIdsSchema, text: z.string().min(1).max(10_000) },
  shapeIds: (input) => input.ids,
});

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

export const canvasAlign = writeVerb({
  kind: "align",
  name: "canvas.align",
  description: "Align shapes on their bounding box: left, right, top, bottom, center-h, center-v.",
  fields: { ids: shapeIdsSchema.min(2), edge: z.enum(ALIGN_EDGES) },
  shapeIds: (input) => input.ids,
});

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

export const canvasDistribute = writeVerb({
  kind: "distribute",
  name: "canvas.distribute",
  description: "Space shapes evenly on the horizontal or vertical axis.",
  fields: { ids: shapeIdsSchema.min(2), axis: z.enum(DISTRIBUTE_AXES) },
  shapeIds: (input) => input.ids,
});
