import { canvasShapeId } from "@v2/contracts";
import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";

import { updateShapeSchema, writeCanvas } from "./canvas-write";
import type { CanvasWriteOutcome } from "./canvas-write";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * tldraw's `updateShapes`: the batch names an existing shape and the fields it
 * changes. A batch that names a shape twice writes nothing.
 */
export const canvasUpdateShapes = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    shapes: z.infer<typeof updateShapeSchema>[];
  },
  CanvasWriteOutcome,
  WorkspaceRecord
>({
  name: "canvas.update-shapes",
  description:
    "Change existing shapes on a workspace canvas: position, rotation, lock, opacity, tldraw props or meta. Shapes are named by id and each is written at most once per batch.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    shapes: z.array(updateShapeSchema).min(1).max(50),
  }),
  output: z.object({
    revision: z.string(),
    applied: z.number().int(),
    shapeIds: z.array(z.string()),
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: (context, input, workspace) => {
    const shapes = input.shapes.map((shape) => ({ ...shape, id: canvasShapeId(shape.id) }));

    return writeCanvas(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      ops: [{ kind: "update-shapes", payload: { shapes } }],
      recordIds: shapes.map((shape) => shape.id),
    });
  },
});
