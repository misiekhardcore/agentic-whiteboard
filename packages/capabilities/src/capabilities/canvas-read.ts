import {
  CANVAS_BINDING_TYPES,
  canvasBindings,
  isCanvasContent,
  sortCanvasBindings,
  sortCanvasShapes,
} from "@v2/contracts";
import type { CanvasBinding, CanvasShape, Snapshot } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor } from "./canvas-write";

/** A tldraw shape record as it travels back to a caller. */
export const canvasShapeSchema = z.object({
  id: z.string(),
  typeName: z.literal("shape"),
  type: z.string(),
  x: z.number(),
  y: z.number(),
  rotation: z.number(),
  index: z.string(),
  parentId: z.string(),
  isLocked: z.boolean(),
  opacity: z.number(),
  meta: z.record(z.string(), z.json()),
  props: z.record(z.string(), z.json()),
});

/** A tldraw binding record as it travels back to a caller. */
export const canvasBindingSchema = z.object({
  id: z.string(),
  typeName: z.literal("binding"),
  type: z.enum(CANVAS_BINDING_TYPES),
  fromId: z.string(),
  toId: z.string(),
  meta: z.record(z.string(), z.json()),
  props: z.record(z.string(), z.json()),
});

/**
 * The canvas read: the shapes the room holds, in the board's z-order, and the
 * bindings that attach them. Content comes from the room owner behind the port,
 * never from a second copy.
 */
export const canvasRead = defineCapability<
  { workspaceId: string },
  { revision: string; shapes: CanvasShape[]; bindings: CanvasBinding[] },
  WorkspaceRecord
>({
  name: "canvas.read",
  description:
    "Read a workspace canvas as its tldraw shapes, in board order, with the arrow bindings that attach them.",
  effect: "read",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({
    revision: z.string(),
    shapes: z.array(canvasShapeSchema),
    bindings: z.array(canvasBindingSchema),
  }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.read", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    let snapshot: Snapshot;
    try {
      snapshot = await context.rooms.snapshot(canvasRoomFor(workspace));
    } catch {
      return refusal("unavailable", "The canvas is unavailable right now.");
    }

    if (!isCanvasContent(snapshot.content)) {
      return refusal("unavailable", "The canvas service returned no readable shapes.");
    }

    return success({
      revision: snapshot.revision,
      shapes: sortCanvasShapes(snapshot.content.shapes),
      bindings: sortCanvasBindings(canvasBindings(snapshot.content)),
    });
  },
});
