import {
  CANVAS_BINDING_TERMINALS,
  CANVAS_ID_PATTERN,
  CANVAS_SHAPE_TYPES,
  RoomOwnerError,
} from "@v2/contracts";
import type { ContentOp, Refusal, Result } from "@v2/contracts";
import { z } from "zod";

import { workspaceReadOnly } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";
import { refusal, success } from "../result";

/** tldraw props and meta are JSON bags; the owner validates them against its schema. */
export const shapeJsonSchema = z.record(z.string(), z.json());

/** The fields a caller decides when it creates a shape; the owner fills the rest. */
export const createShapeSchema = z.object({
  id: z.string().regex(CANVAS_ID_PATTERN),
  type: z.enum(CANVAS_SHAPE_TYPES),
  x: z.number().optional(),
  y: z.number().optional(),
  props: shapeJsonSchema.optional(),
  meta: shapeJsonSchema.optional(),
});

/** An arrow end attaching to a shape; the owner derives the binding's identity. */
export const createBindingSchema = z.object({
  fromId: z.string().regex(CANVAS_ID_PATTERN),
  toId: z.string().regex(CANVAS_ID_PATTERN),
  terminal: z.enum(CANVAS_BINDING_TERMINALS).optional(),
  normalizedAnchor: z.object({ x: z.number(), y: z.number() }).optional(),
  meta: shapeJsonSchema.optional(),
});

/** tldraw's shape partial: which fields of an existing shape to change. */
export const updateShapeSchema = z.object({
  id: z.string().regex(CANVAS_ID_PATTERN),
  x: z.number().optional(),
  y: z.number().optional(),
  rotation: z.number().optional(),
  isLocked: z.boolean().optional(),
  opacity: z.number().optional(),
  props: shapeJsonSchema.optional(),
  meta: shapeJsonSchema.optional(),
});

export type CanvasWriteOutcome = { revision: string; applied: number };

/**
 * The canvas room is named for its workspace, which is the room the browser's
 * token route signs, so the agent and the person write to the same board.
 */
export function canvasRoomFor(workspace: WorkspaceRecord) {
  return { kind: "canvas" as const, id: workspace.id, accountId: workspace.accountId };
}

/**
 * The one canvas write path: the lifecycle refusal, the room reference, the
 * apply call and the refusal mapping live here, so a new canvas operation cannot
 * forget one of them. It reports the revision and how many records landed; the
 * caller knows the ids it named.
 */
export async function writeCanvas(
  context: CapabilityContext,
  workspace: WorkspaceRecord,
  input: { idempotencyKey: string; ops: ContentOp[] },
): Promise<Result<CanvasWriteOutcome>> {
  if (workspaceReadOnly(workspace)) {
    return refusal("read-only", "This workspace is archived and the canvas refuses writes.");
  }

  try {
    const result = await context.rooms.apply({
      room: canvasRoomFor(workspace),
      actor: context.actor,
      idempotencyKey: input.idempotencyKey,
      ops: input.ops,
    });

    return success({ revision: result.revision, applied: result.applied });
  } catch (error) {
    return canvasRefusal(error);
  }
}

/** A write the canvas owner refused is a value the caller can read and retry. */
export function canvasRefusal(error: unknown): Refusal {
  if (error instanceof RoomOwnerError) {
    switch (error.code) {
      case "invalid-ops":
        return refusal("invalid-input", error.message);
      case "room-revoked":
        return refusal("read-only", "This workspace is archived and the canvas refuses writes.");
      case "room-not-found":
        return refusal("unavailable", "The canvas is unavailable right now.");
      case "apply-refused":
        return refusal("unavailable", "The canvas service refused the write.");
    }
  }

  return refusal("unavailable", "The canvas could not be written right now.");
}
