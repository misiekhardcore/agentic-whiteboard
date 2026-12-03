import { RoomOwnerError } from "@v2/contracts";
import type {
  CanvasAction,
  CanvasBinding,
  CanvasShape,
  CanvasVerbPayload,
  ContentOp,
  Refusal,
  Result,
  RoomRef,
} from "@v2/contracts";
import { z } from "zod";

import { workspaceReadOnly } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";
import { refusal, success } from "../result";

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
