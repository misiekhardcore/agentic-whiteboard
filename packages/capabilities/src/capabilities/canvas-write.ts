import { CANVAS_GEO_TYPES, revisionString } from "@v2/contracts";
import type { CanvasAction, CanvasVerbPayload, ContentOp, Result, RoomRef } from "@v2/contracts";
import { z } from "zod";

import type { ReadyContext } from "../absent-ports";
import { workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCanvasCapability } from "../define";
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
  geo: z.enum(CANVAS_GEO_TYPES).optional(),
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
  return {
    kind: "canvas",
    id: workspace.canvasRoomId ?? workspace.id,
    organizationId: workspace.organizationId,
  };
}

async function applyCanvasVerb(
  context: ReadyContext,
  workspace: WorkspaceRecord,
  input: { idempotencyKey: string; payload: CanvasVerbPayload },
): Promise<Result<CanvasVerbOutcome>> {
  if (workspaceReadOnly(workspace)) {
    return refusal("read-only", "This workspace is archived and the canvas refuses writes.", {
      hint: "The workspace is archived; restore it before you change its canvas.",
    });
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
      return success<CanvasVerbOutcome>({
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

    return success<CanvasVerbOutcome>({
      revision: result.revision,
      applied: result.applied,
      mode: "server",
    });
  } catch (error) {
    return {
      ...roomRefusal(error, "canvas"),
      hint: "Tell the person the canvas is unavailable; do not claim the drawing was made.",
    };
  }
}

type VerbKind = CanvasVerbPayload["kind"];

const verbBaseSchema = z.object({
  workspaceId: z.string().min(1),
  idempotencyKey: idempotencyKeySchema,
});

type VerbBaseShape = typeof verbBaseSchema.shape;

type VerbKeys = z.infer<typeof verbBaseSchema>;

type VerbShape<Shape extends z.ZodRawShape> = VerbBaseShape & Shape;

function verbInput<Shape extends z.ZodRawShape>(fields: Shape): z.ZodObject<VerbShape<Shape>> {
  return z.object<VerbShape<Shape>>({ ...verbBaseSchema.shape, ...fields });
}

function payloadOf<Kind extends VerbKind>(kind: Kind, input: VerbKeys): CanvasVerbPayload {
  const payload: Record<string, unknown> = { ...(input as Record<string, unknown>), kind };
  delete payload.workspaceId;
  delete payload.idempotencyKey;
  return payload as unknown as CanvasVerbPayload;
}

function writeVerb<Input extends VerbKeys, Shape extends z.ZodRawShape>(spec: {
  kind: VerbKind;
  name: string;
  description: string;
  input: z.ZodObject<VerbShape<Shape>> & z.ZodType<Input>;
  shapeIds: (input: Input, result: CanvasVerbOutcome) => string[];
}) {
  return defineCanvasCapability<Input, CanvasVerbOutcome, WorkspaceRecord>({
    name: spec.name,
    description: spec.description,
    input: spec.input,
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
  name: "canvas_create",
  description: "Create shapes; an arrow binds fromId to toId; ids are never reused.",
  input: verbInput({ shapes: z.array(focusedShapeSchema).min(1).max(50) }),
  shapeIds: (input, result) =>
    result.records?.shapes.map((shape) => shape.id) ??
    input.shapes.flatMap((shape) => (shape.id === undefined ? [] : [shape.id])),
});

export const canvasUpdate = writeVerb({
  kind: "update",
  name: "canvas_update",
  description: "Change shapes by id: position, rotation, lock, opacity or props, once each.",
  input: verbInput({ shapes: z.array(shapeUpdateSchema).min(1).max(50) }),
  shapeIds: (input) => input.shapes.map((shape) => shape.id),
});

export const canvasDelete = writeVerb({
  kind: "delete",
  name: "canvas_delete",
  description: "Delete shapes by id; an arrow's binding goes with it.",
  input: verbInput({ ids: shapeIdsSchema }),
  shapeIds: (input) => input.ids,
});

export const canvasLabel = writeVerb({
  kind: "label",
  name: "canvas_label",
  description: "Set one text on every shape named.",
  input: verbInput({ ids: shapeIdsSchema, text: z.string().min(1).max(10_000) }),
  shapeIds: (input) => input.ids,
});

export const canvasMove = writeVerb({
  kind: "move",
  name: "canvas_move",
  description: "Shift shapes by dx, dy; positions are absolute, so a replay is safe.",
  input: verbInput({
    ids: shapeIdsSchema,
    dx: z.number().finite().min(-100_000).max(100_000),
    dy: z.number().finite().min(-100_000).max(100_000),
  }),
  shapeIds: (input) => input.ids,
});

export const canvasPlace = writeVerb({
  kind: "place",
  name: "canvas_place",
  description: "Move a set so its bounding box starts at x, y.",
  input: verbInput({
    ids: shapeIdsSchema,
    x: z.number().finite().min(-100_000).max(100_000),
    y: z.number().finite().min(-100_000).max(100_000),
  }),
  shapeIds: (input) => input.ids,
});

export const canvasAlign = writeVerb({
  kind: "align",
  name: "canvas_align",
  description: "Align shapes on their bounding box edge.",
  input: verbInput({ ids: shapeIdsSchema.min(2), edge: z.enum(ALIGN_EDGES) }),
  shapeIds: (input) => input.ids,
});

export const canvasStack = writeVerb({
  kind: "stack",
  name: "canvas_stack",
  description: "Lay shapes in a row or column with a gap between them.",
  input: verbInput({
    ids: shapeIdsSchema.min(2),
    direction: z.enum(STACK_DIRECTIONS),
    gap: z.number().finite().min(0).max(10_000),
  }),
  shapeIds: (input) => input.ids,
});

export const canvasDistribute = writeVerb({
  kind: "distribute",
  name: "canvas_distribute",
  description: "Space shapes evenly on the horizontal or vertical axis.",
  input: verbInput({ ids: shapeIdsSchema.min(2), axis: z.enum(DISTRIBUTE_AXES) }),
  shapeIds: (input) => input.ids,
});
