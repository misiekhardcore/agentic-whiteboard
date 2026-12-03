import { actorReference, createCanvasShape } from "@v2/contracts";
import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { createShapeSchema, writeCanvas } from "./canvas-write";
import type { CanvasWriteOutcome } from "./canvas-write";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * tldraw's `createShapes`: a batch of shape partials becomes shape records on
 * the board. The request key makes the batch a single write, so a retry applies
 * nothing rather than drawing the shapes twice.
 */
export const canvasCreateShapes = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    shapes: z.infer<typeof createShapeSchema>[];
  },
  CanvasWriteOutcome & { shapeIds: string[] },
  WorkspaceRecord
>({
  name: "canvas.create-shapes",
  description:
    "Create tldraw shapes on a workspace canvas. Each shape has an id, a type (geo, arrow, text, note or frame), a position and tldraw props; a retry with the same request key applies nothing. Use canvas.create-bindings to attach an arrow to a shape.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    shapes: z.array(createShapeSchema).min(1).max(50),
  }),
  output: z.object({
    revision: z.string(),
    applied: z.number().int(),
    shapeIds: z.array(z.string()),
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const writtenBy = actorReference(context.actor);
    const shapes = input.shapes.map((shape) => createCanvasShape(shape, writtenBy));

    const result = await writeCanvas(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      ops: [{ kind: "create-shapes", payload: { shapes } }],
    });

    if (!result.ok) return result;

    return success({
      revision: result.revision,
      applied: result.applied,
      shapeIds: shapes.map((shape) => shape.id),
    });
  },
});
